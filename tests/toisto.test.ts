import { afterEach, describe, expect, it } from 'vitest';
import * as v from 'valibot';
import ICAL from 'ical.js';
import { avaaKanta } from '../src/kanta.ts';
import { asetaKanta } from '../src/konteksti.ts';
import { kylvaPerhe } from '../src/perhe.ts';
import { luoTapahtumaPortista } from '../src/putki.ts';
import { vieIcs } from '../src/ics.ts';
import { haeLahitapahtumat, tapahtumatTekstina } from '../src/tapahtumat.ts';
import { helsingistaUtc, rrule, saannoksi, tallennettavaLoppu, viikonpaiva } from '../src/toisto.ts';
import { luoToistuvaTapahtuma } from '../src/tools/tapahtuma.ts';

afterEach(() => asetaKanta(null));

const VIITE = new Date('2026-02-12T12:00:00');
const loki = { info: () => {}, warn: () => {}, error: () => {} };

function kanta() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	asetaKanta(db);
	return db;
}

async function aja(argumentit: unknown) {
	const data = v.parse(luoToistuvaTapahtuma.input!, argumentit);
	return await luoToistuvaTapahtuma.run({ data, signal: new AbortController().signal, log: loki, toolCallId: 't' } as never);
}

describe('toistosääntö', () => {
	it('viikonpäivä johdetaan alusta kun sitä ei anneta', () => {
		expect(viikonpaiva('2026-03-14')).toBe('SA');
		expect(saannoksi({ taajuus: 'WEEKLY' }, '2026-03-14T10:00')).toBe('FREQ=WEEKLY;BYDAY=SA');
	});

	it('väli ja monta viikonpäivää menevät sääntöön', () => {
		expect(saannoksi({ taajuus: 'WEEKLY', viikonpaivat: ['MO', 'WE'], vali: 2 }, '2026-03-14')).toBe(
			'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE',
		);
	});

	it('kuukausimäärä muuntuu päiväksi, kuukauden lopun ylivuoto mukaan lukien', () => {
		expect(tallennettavaLoppu({ laji: 'kuukausia', kuukausia: 6 }, '2026-03-14T10:00')).toEqual({
			loppuPvm: '2026-09-14',
			kerrat: null,
		});
		// 31.1. + 1 kk ei saa valua maaliskuulle.
		expect(tallennettavaLoppu({ laji: 'kuukausia', kuukausia: 1 }, '2026-01-31')).toEqual({
			loppuPvm: '2026-02-28',
			kerrat: null,
		});
	});

	it('kertoja säilyy kertoina eikä muutu päiväksi', () => {
		expect(tallennettavaLoppu({ laji: 'kertoja', kertoja: 10 }, '2026-03-14')).toEqual({ loppuPvm: null, kerrat: 10 });
	});

	it('menneisyyteen osuva loppupäivä ja nolla kertaa hylätään', () => {
		expect(() => tallennettavaLoppu({ laji: 'pvm', pvm: '2026-01-01' }, '2026-03-14')).toThrow(/ennen alkua/);
		expect(() => tallennettavaLoppu({ laji: 'kertoja', kertoja: 0 }, '2026-03-14')).toThrow();
	});

	it('UNTIL on UTC kellonaikaiselle ja päivä koko päivän tapahtumalle', () => {
		// 31.5. on kesäaikaa (EEST, +03) → 23:59:59 paikallista = 20:59:59Z.
		expect(rrule('FREQ=WEEKLY;BYDAY=SA', { loppuPvm: '2026-05-31', kerrat: null })).toBe(
			'FREQ=WEEKLY;BYDAY=SA;UNTIL=20260531T205959Z',
		);
		expect(rrule('FREQ=WEEKLY', { loppuPvm: '2026-05-31', kerrat: null }, { kokopaiva: true })).toBe(
			'FREQ=WEEKLY;UNTIL=20260531',
		);
		expect(rrule('FREQ=WEEKLY', { loppuPvm: null, kerrat: 10 })).toBe('FREQ=WEEKLY;COUNT=10');
	});

	it('talvi- ja kesäaika muuntuvat eri siirtymällä', () => {
		expect(helsingistaUtc('2026-01-15T12:00:00')).toBe('20260115T100000Z'); // EET +02
		expect(helsingistaUtc('2026-07-15T12:00:00')).toBe('20260715T090000Z'); // EEST +03
	});

	it('loppuehdoton toisto ei voi tuottaa RRULEa', () => {
		expect(() => rrule('FREQ=WEEKLY', { loppuPvm: null, kerrat: null } as never)).toThrow(/loppuehto/);
	});
});

describe('kanta ja ICS', () => {
	it('toistuva tapahtuma kirjoittuu ja renderöityy RRULE:ksi', () => {
		const db = kanta();
		const tulos = luoTapahtumaPortista(
			db,
			{
				otsikko: 'Tanssi',
				alku: '2026-03-14T10:00',
				loppu: '2026-03-14T11:00',
				toisto: { saanto: { taajuus: 'WEEKLY' }, loppuehto: { laji: 'pvm', pvm: '2026-05-31' } },
			},
			VIITE,
		);
		expect(tulos.ok).toBe(true);

		const vevent = new ICAL.Component(ICAL.parse(vieIcs(db))).getFirstSubcomponent('vevent')!;
		const sääntö = String(vevent.getFirstPropertyValue('rrule'));
		expect(sääntö).toContain('FREQ=WEEKLY');
		expect(sääntö).toContain('BYDAY=SA');
		expect(sääntö.toUpperCase()).toContain('UNTIL');

		// Jäsennin osaa laskea esiintymät → sääntö on aidosti kelvollinen, ei vain oikean näköinen.
		const tapahtuma = new ICAL.Event(vevent);
		const iter = tapahtuma.iterator();
		const paivat: string[] = [];
		for (let seuraava = iter.next(); seuraava && paivat.length < 20; seuraava = iter.next()) {
			paivat.push(seuraava.toJSDate().toISOString().slice(0, 10));
		}
		expect(paivat[0]).toBe('2026-03-14');
		expect(paivat[1]).toBe('2026-03-21');
		expect(paivat.at(-1)).toBe('2026-05-30'); // viimeinen lauantai ennen 31.5.
	});

	it('COUNT-loppuehto tuottaa tasan pyydetyn määrän esiintymiä', () => {
		const db = kanta();
		luoTapahtumaPortista(
			db,
			{
				otsikko: 'Tanssi',
				alku: '2026-03-14T10:00',
				toisto: { saanto: { taajuus: 'WEEKLY' }, loppuehto: { laji: 'kertoja', kertoja: 4 } },
			},
			VIITE,
		);
		const vevent = new ICAL.Component(ICAL.parse(vieIcs(db))).getFirstSubcomponent('vevent')!;
		const iter = new ICAL.Event(vevent).iterator();
		let n = 0;
		for (let s = iter.next(); s && n < 50; s = iter.next()) n++;
		expect(n).toBe(4);
	});

	it('kanta estää ikuisen toistuvan tapahtuman jokaisella kirjoituspolulla (§V10)', () => {
		const db = kanta();
		expect(() =>
			db
				.prepare('INSERT INTO tapahtumat (otsikko, laji, alku, toisto_saanto) VALUES (?, ?, ?, ?)')
				.run('Ikuinen', 'ajallinen', '2026-03-14T10:00', 'FREQ=WEEKLY'),
		).toThrow(/tasan yksi loppuehto/);
	});

	it('kertaluontoinen tapahtuma ei saa RRULEa', () => {
		const db = kanta();
		luoTapahtumaPortista(db, { otsikko: 'Neuvola', alku: '2026-03-14T10:00' }, VIITE);
		// VTIMEZONE sisältää omat RRULE-rivinsä (kesäajan vaihdot), joten koko tekstin greppaus
		// olisi väärä mittari — kysytään VEVENTiltä.
		const vevent = new ICAL.Component(ICAL.parse(vieIcs(db))).getFirstSubcomponent('vevent')!;
		expect(vevent.getFirstPropertyValue('rrule')).toBeNull();
	});

	it('malli näkee toistuvuuden tapahtumamuistissa', () => {
		const db = kanta();
		luoTapahtumaPortista(
			db,
			{
				otsikko: 'Tanssi',
				alku: '2026-03-14T10:00',
				toisto: { saanto: { taajuus: 'WEEKLY' }, loppuehto: { laji: 'pvm', pvm: '2026-05-31' } },
			},
			VIITE,
		);
		const teksti = tapahtumatTekstina(haeLahitapahtumat(db, { viite: VIITE }));
		expect(teksti).toContain('toistuu viikoittain sa 2026-05-31 asti');
	});
});

describe('luo_toistuva_tapahtuma -tooli', () => {
	it('kirjoittaa toistuvan tapahtuman päivämäärä-loppuehdolla', async () => {
		kanta();
		const tulos = await aja({ otsikko: 'Tanssi', alku: '2026-03-14T10:00', taajuus: 'WEEKLY', loppuu_pvm: '2026-05-31' });
		expect(tulos.output.ok).toBe(true);
	});

	it('hyväksyy kertojen määrän ja kuukausimäärän', async () => {
		kanta();
		expect((await aja({ otsikko: 'A', alku: '2026-03-14T10:00', taajuus: 'WEEKLY', loppuu_kertoja: 10 })).output.ok).toBe(true);
		expect((await aja({ otsikko: 'B', alku: '2026-03-14T10:00', taajuus: 'WEEKLY', loppuu_kuukausia: 6 })).output.ok).toBe(true);
	});

	it('ILMAN loppuehtoa ei synny tapahtumaa, ja syy kehottaa kysymään (§V10)', async () => {
		const db = kanta();
		const tulos = await aja({ otsikko: 'Tanssi', alku: '2026-03-14T10:00', taajuus: 'WEEKLY' });
		expect(tulos.output.ok).toBe(false);
		expect(tulos.output.syy).toContain('kysy ihmiseltä');
		expect(db.prepare('SELECT count(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
	});

	it('kaksi loppuehtoa yhtä aikaa hylätään', async () => {
		const db = kanta();
		const tulos = await aja({
			otsikko: 'Tanssi',
			alku: '2026-03-14T10:00',
			taajuus: 'WEEKLY',
			loppuu_pvm: '2026-05-31',
			loppuu_kertoja: 10,
		});
		expect(tulos.output.ok).toBe(false);
		expect(db.prepare('SELECT count(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
	});

	it('input-skeema hylkää tuntemattoman taajuuden ja viikonpäivän', () => {
		expect(() => v.parse(luoToistuvaTapahtuma.input!, { otsikko: 'X', alku: '2026-03-14T10:00', taajuus: 'JOSKUS' })).toThrow();
		expect(() =>
			v.parse(luoToistuvaTapahtuma.input!, { otsikko: 'X', alku: '2026-03-14T10:00', taajuus: 'WEEKLY', viikonpaivat: ['LA'] }),
		).toThrow();
	});
});
