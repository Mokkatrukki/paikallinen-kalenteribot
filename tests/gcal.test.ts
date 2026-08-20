// T23: Googlen tapahtuma → kannan rivi. Ei verkkoa, ei oikeaa kalenteria — muunnos on puhdas
// funktio ja tuonti testataan fixturella (§C7, §V3).
import { describe, expect, it } from 'vitest';
import { avaaKanta } from '../src/kanta.ts';
import { edellinenPaiva, lisaaKuukausia, paikallinenLeima, tuotavaksi } from '../src/gcal.ts';
import { tuoRivi, BACKEND } from '../src/tuonti.ts';

const TANAAN = '2026-08-19';

/** Näytteet ovat oikeasta vanhasta kalenterista (T21:n probe), eivät keksittyjä. */
const KOKO_PAIVA = {
	id: 'i0notqsookn3kbfi1263io5dhs',
	summary: 'Matikan murtolukujakson koe - Eero',
	start: { date: '2026-02-26' },
	end: { date: '2026-02-27' },
};
const AJALLINEN = {
	id: '92cr5p9bpjbabqet5gtl7l7fq4',
	summary: 'Hiihtoretki Kuusimajalle - Eero',
	start: { dateTime: '2026-02-27T09:00:00+02:00', timeZone: 'Europe/Helsinki' },
	end: { dateTime: '2026-02-27T12:00:00+02:00', timeZone: 'Europe/Helsinki' },
};
const IKUINEN_SARJA = {
	id: 'sarja1',
	summary: 'Niittypuisto - Eero',
	start: { dateTime: '2026-03-07T10:00:00+02:00' },
	end: { dateTime: '2026-03-07T11:30:00+02:00' },
	recurrence: ['RRULE:FREQ=WEEKLY'],
};

describe('aikamuunnokset', () => {
	it('koko päivän loppu on Googlessa eksklusiivinen, kannassa inklusiivinen', () => {
		expect(edellinenPaiva('2026-02-27')).toBe('2026-02-26');
		expect(edellinenPaiva('2026-03-01')).toBe('2026-02-28'); // kuukauden raja
	});

	it('paikallinen kellonaika luetaan merkkijonosta, ei ajavan koneen vyöhykkeestä', () => {
		expect(paikallinenLeima('2026-02-27T09:00:00+02:00')).toBe('2026-02-27T09:00');
		// Kesäaika: sama kellonaika, eri UTC-siirtymä — silti sama paikallinen leima.
		expect(paikallinenLeima('2026-04-11T11:30:00+03:00')).toBe('2026-04-11T11:30');
	});

	it('kuukausien lisäys ei valu seuraavaan kuuhun', () => {
		expect(lisaaKuukausia('2026-08-19', 12)).toBe('2027-08-19');
		expect(lisaaKuukausia('2026-08-31', 6)).toBe('2027-02-28');
	});
});

describe('tuotavaksi', () => {
	it('yksipäiväinen koko päivän tapahtuma ei saa loppua', () => {
		const t = tuotavaksi(KOKO_PAIVA, TANAAN);
		expect(t).toMatchObject({ laji: 'koko_paiva', alku: '2026-02-26', loppu: null });
	});

	it('monipäiväisen loppu on viimeinen päivä mukaan lukien', () => {
		const t = tuotavaksi({ ...KOKO_PAIVA, end: { date: '2026-03-02' } }, TANAAN);
		expect(t).toMatchObject({ laji: 'monipaivainen', alku: '2026-02-26', loppu: '2026-03-01' });
	});

	it('ajallinen säilyttää paikallisen kellonajan', () => {
		expect(tuotavaksi(AJALLINEN, TANAAN)).toMatchObject({
			laji: 'ajallinen',
			alku: '2026-02-27T09:00',
			loppu: '2026-02-27T12:00',
		});
	});

	it('otsikko tulee raakana — henkilöä ei kaiveta otsikosta (§R67, T24 päättää)', () => {
		expect(tuotavaksi(AJALLINEN, TANAAN).otsikko).toBe('Hiihtoretki Kuusimajalle - Eero');
	});

	it('ikuinen sarja saa arvatun loppuehdon ja arvaus on merkitty (§B26)', () => {
		const t = tuotavaksi(IKUINEN_SARJA, TANAAN);
		expect(t.toistoSaanto).toBe('FREQ=WEEKLY');
		expect(t.toistoLoppuPvm).toBe('2027-08-19');
		expect(t.loppuArvattu).toBe(true);
	});

	it('UNTIL ja COUNT erotetaan säännöstä, eikä niitä arvata', () => {
		const until = tuotavaksi(
			{ ...IKUINEN_SARJA, recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=SA;UNTIL=20260531T205959Z'] },
			TANAAN,
		);
		expect(until).toMatchObject({
			toistoSaanto: 'FREQ=WEEKLY;BYDAY=SA',
			toistoLoppuPvm: '2026-05-31',
			toistoKerrat: null,
			loppuArvattu: false,
		});

		const count = tuotavaksi({ ...IKUINEN_SARJA, recurrence: ['RRULE:FREQ=WEEKLY;COUNT=10'] }, TANAAN);
		expect(count).toMatchObject({ toistoKerrat: 10, toistoLoppuPvm: null, loppuArvattu: false });
	});
});

describe('tuonti kantaan', () => {
	it('kirjoittaa rivin lähteellä tuonti-gcal ja synkkarivin', () => {
		const db = avaaKanta(':memory:');
		expect(tuoRivi(db, tuotavaksi(AJALLINEN, TANAAN))).toBe('uusi');

		const rivi = db.prepare('SELECT otsikko, laji, alku, loppu, lahde FROM tapahtumat').get()!;
		expect(rivi.lahde).toBe('tuonti-gcal');
		expect(rivi.alku).toBe('2026-02-27T09:00');

		const synkka = db.prepare('SELECT backend, ulkoinen_id, viety_at FROM kalenteri_synkka').get()!;
		expect(synkka.backend).toBe(BACKEND);
		expect(synkka.ulkoinen_id).toBe(AJALLINEN.id);
		expect(synkka.viety_at).not.toBeNull();
		db.close();
	});

	it('toinen ajo ei tuplaa mitään', () => {
		const db = avaaKanta(':memory:');
		const t = tuotavaksi(KOKO_PAIVA, TANAAN);
		expect(tuoRivi(db, t)).toBe('uusi');
		expect(tuoRivi(db, t)).toBe('ohitettu');
		expect(db.prepare('SELECT COUNT(*) c FROM tapahtumat').get()!.c).toBe(1);
		db.close();
	});

	it('arvattu loppuehto näkyy kuvauksessa eikä katoa dataan', () => {
		const db = avaaKanta(':memory:');
		tuoRivi(db, tuotavaksi(IKUINEN_SARJA, TANAAN));
		const rivi = db.prepare('SELECT kuvaus, toisto_loppu_pvm FROM tapahtumat').get()!;
		expect(String(rivi.kuvaus)).toContain('ARVATTU');
		expect(rivi.toisto_loppu_pvm).toBe('2027-08-19');
		db.close();
	});

	it('samannimiset rivit tuodaan molemmat — duplikaatti vs. aito toisto on tulkinta (§B30)', () => {
		const db = avaaKanta(':memory:');
		tuoRivi(db, tuotavaksi({ ...AJALLINEN, id: 'a' }, TANAAN));
		tuoRivi(db, tuotavaksi({ ...AJALLINEN, id: 'b' }, TANAAN));
		expect(db.prepare('SELECT COUNT(*) c FROM tapahtumat').get()!.c).toBe(2);
		db.close();
	});
});
