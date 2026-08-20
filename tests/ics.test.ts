import { describe, expect, it } from 'vitest';
import ICAL from 'ical.js';
import { avaaKanta } from '../src/kanta.ts';
import { kylvaPerhe, haePerhe } from '../src/perhe.ts';
import { luoTapahtumaPortista } from '../src/putki.ts';
import {
	escapeTeksti,
	haeVientiin,
	paikallinenAika,
	seuraavaPaiva,
	taita,
	teeIcs,
	TZID,
	uid,
	vieIcs,
} from '../src/ics.ts';
import { kaynnistaIcsPalvelin, POLKU } from '../src/ics-palvelin.ts';

const VIITE = new Date('2026-02-12T12:00:00');

function kanta() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	return db;
}

function lapsi(db: ReturnType<typeof avaaKanta>) {
	return haePerhe(db).henkilot.find((h) => h.rooli === 'lapsi')!.nimi;
}

/** Jäsentää tuotetun tekstin oikealla RFC 5545 -jäsentimellä, ei omalla regexillä. */
function jasenna(teksti: string) {
	return new ICAL.Component(ICAL.parse(teksti));
}

describe('ICS-muotoilu', () => {
	it('escapeTeksti pakenee RFC 5545:n erikoismerkit, ei kaksoispistettä', () => {
		expect(escapeTeksti('a;b,c\\d\ne')).toBe('a\;b\\,c\\\\d\\ne');
		expect(escapeTeksti('klo 8:15')).toBe('klo 8:15');
	});

	it('taita katkoo 75 oktettiin eikä halkaise ääkköstä', () => {
		const rivi = `SUMMARY:${'ä'.repeat(80)}`;
		const taitettu = taita(rivi);
		for (const osa of taitettu.split('\r\n')) {
			expect(Buffer.from(osa, 'utf8').length).toBeLessThanOrEqual(75);
		}
		// Purku = poista CRLF + yksi välilyönti; tuloksen pitää olla identtinen alkuperäisen kanssa.
		expect(taitettu.replace(/\r\n /g, '')).toBe(rivi);
	});

	it('koko päivän DTEND on eksklusiivinen (seuraava päivä)', () => {
		expect(seuraavaPaiva('2026-03-14')).toBe('2026-03-15');
		// Kesäajan vaihtopäivä ei saa hypätä eikä jäädä paikalleen.
		expect(seuraavaPaiva('2026-03-29')).toBe('2026-03-30');
		expect(seuraavaPaiva('2026-12-31')).toBe('2027-01-01');
	});

	it('paikallinen aika ei muunna vyöhykettä — TZID kertoo sen', () => {
		expect(paikallinenAika('2026-03-14T11:30')).toBe('20260314T113000');
	});
});

describe('vieIcs', () => {
	it('tuotettu ICS läpäisee jäsentimen', () => {
		const db = kanta();
		luoTapahtumaPortista(db, { otsikko: 'Talviliiga', alku: '2026-03-14T11:30', loppu: '2026-03-14T18:30', henkilot: [lapsi(db)] }, VIITE);
		const kalenteri = jasenna(vieIcs(db));

		expect(kalenteri.name).toBe('vcalendar');
		expect(kalenteri.getFirstPropertyValue('version')).toBe('2.0');
		expect(kalenteri.getAllSubcomponents('vevent')).toHaveLength(1);
	});

	it('aikavyöhyke on Europe/Helsinki ja VTIMEZONE on mukana', () => {
		const db = kanta();
		luoTapahtumaPortista(db, { otsikko: 'Talviliiga', alku: '2026-03-14T11:30', loppu: '2026-03-14T18:30' }, VIITE);
		const kalenteri = jasenna(vieIcs(db));

		const vtz = kalenteri.getFirstSubcomponent('vtimezone')!;
		expect(vtz.getFirstPropertyValue('tzid')).toBe(TZID);

		const vevent = kalenteri.getFirstSubcomponent('vevent')!;
		expect(vevent.getFirstProperty('dtstart')!.getParameter('tzid')).toBe(TZID);
	});

	it('talviaika ja kesäaika muuntuvat UTC:hen eri siirtymällä', () => {
		const db = kanta();
		// 14.3. on EET (+02), 11.4. on EEST (+03) — sama kellonaika, eri UTC-hetki.
		luoTapahtumaPortista(db, { otsikko: 'Talvi', alku: '2026-03-14T11:30', loppu: '2026-03-14T12:30' }, VIITE);
		luoTapahtumaPortista(db, { otsikko: 'Kesa', alku: '2026-04-11T11:30', loppu: '2026-04-11T12:30' }, VIITE);

		const teksti = vieIcs(db);
		const kalenteri = jasenna(teksti);
		const tapahtumat = kalenteri.getAllSubcomponents('vevent').map((v) => new ICAL.Event(v));
		const utc = Object.fromEntries(
			tapahtumat.map((t) => [t.summary, t.startDate.convertToZone(ICAL.Timezone.utcTimezone).toString()]),
		);
		expect(utc.Talvi).toBe('2026-03-14T09:30:00Z');
		expect(utc.Kesa).toBe('2026-04-11T08:30:00Z');
	});

	it('koko päivän tapahtuma on VALUE=DATE ja päättyy seuraavana päivänä', () => {
		const db = kanta();
		luoTapahtumaPortista(db, { otsikko: 'Teemapäivä', alku: '2026-03-14' }, VIITE);
		const vevent = jasenna(vieIcs(db)).getFirstSubcomponent('vevent')!;

		// ical.js esittää VALUE=DATE:n tyyppinä (`isDate`), ei parametrina — kysytään tyyppiä.
		expect((vevent.getFirstPropertyValue('dtstart') as ICAL.Time).isDate).toBe(true);
		expect(vevent.getFirstPropertyValue('dtstart')!.toString()).toBe('2026-03-14');
		expect(vevent.getFirstPropertyValue('dtend')!.toString()).toBe('2026-03-15');
	});

	it('monipäiväinen kattaa viimeisen päivän kokonaan', () => {
		const db = kanta();
		luoTapahtumaPortista(db, { otsikko: 'Leiri', alku: '2026-06-01', loppu: '2026-06-05' }, VIITE);
		const vevent = jasenna(vieIcs(db)).getFirstSubcomponent('vevent')!;
		expect(vevent.getFirstPropertyValue('dtend')!.toString()).toBe('2026-06-06');
	});

	it('UID on vakaa kannan id:stä — sama tapahtuma ei monistu synkassa', () => {
		const db = kanta();
		luoTapahtumaPortista(db, { otsikko: 'Talviliiga', alku: '2026-03-14T11:30' }, VIITE);
		const eka = jasenna(vieIcs(db)).getFirstSubcomponent('vevent')!.getFirstPropertyValue('uid');
		const toka = jasenna(vieIcs(db)).getFirstSubcomponent('vevent')!.getFirstPropertyValue('uid');
		expect(eka).toBe(toka);
		expect(eka).toBe(uid(1));
	});

	it('henkilöt ja erikoismerkit selviävät jäsentimen läpi ennallaan', () => {
		const db = kanta();
		const nimi = lapsi(db);
		luoTapahtumaPortista(
			db,
			{ otsikko: 'Neuvola; mittaus, klo 8:15', alku: '2026-03-14T08:15', loppu: '2026-03-14T09:15', henkilot: [nimi] },
			VIITE,
		);
		const vevent = jasenna(vieIcs(db)).getFirstSubcomponent('vevent')!;
		expect(vevent.getFirstPropertyValue('summary')).toBe('Neuvola; mittaus, klo 8:15');
		expect(String(vevent.getFirstPropertyValue('description'))).toContain(nimi);
	});

	it('pitkä ääkkösotsikko säilyy taiton läpi', () => {
		const db = kanta();
		const otsikko = 'Päiväkodin yhteinen pihatapahtuma jossa hyppelemme villasukissa läpi älyttömän pitkän radan';
		luoTapahtumaPortista(db, { otsikko, alku: '2026-03-14T08:30', loppu: '2026-03-14T09:30' }, VIITE);
		const teksti = vieIcs(db);
		expect(teksti).toContain('\r\n '); // taitto tapahtui
		expect(jasenna(teksti).getFirstSubcomponent('vevent')!.getFirstPropertyValue('summary')).toBe(otsikko);
	});

	it('tyhjä kalenteri on kelvollinen ICS ilman tapahtumia', () => {
		const kalenteri = jasenna(vieIcs(kanta()));
		expect(kalenteri.getAllSubcomponents('vevent')).toHaveLength(0);
	});

	it('rivinvaihto on CRLF ja tiedosto päättyy rivinvaihtoon', () => {
		const teksti = vieIcs(kanta());
		expect(teksti.endsWith('\r\n')).toBe(true);
		expect(teksti.split('\n').every((r) => r === '' || r.endsWith('\r'))).toBe(true);
	});

	it('toisto-kenttä on olemassa T17:ää varten ja on toistaiseksi null', () => {
		const db = kanta();
		luoTapahtumaPortista(db, { otsikko: 'Tanssi', alku: '2026-03-14T10:00' }, VIITE);
		expect(haeVientiin(db)[0].toisto).toBeNull();
		expect(vieIcs(db)).not.toContain('RRULE:FREQ=WEEKLY');
	});

	it('toisto renderöityy RRULE:ksi kun se on asetettu', () => {
		const teksti = teeIcs([
			{
				id: 1,
				otsikko: 'Tanssi',
				laji: 'ajallinen',
				alku: '2026-03-14T10:00',
				loppu: '2026-03-14T11:00',
				paikka: null,
				kuvaus: null,
				henkilot: [],
				luotuAt: '2026-03-01 10:00:00',
				muokattuAt: null,
				toisto: 'FREQ=WEEKLY;BYDAY=SA',
				sarjaId: null,
				poikkeusPvm: null,
				perututKerrat: [],
			},
		]);
		const vevent = jasenna(teksti).getFirstSubcomponent('vevent')!;
		expect(vevent.getFirstPropertyValue('rrule')!.toString()).toContain('FREQ=WEEKLY');
	});
});

describe('ICS-palvelin', () => {
	it('tarjoilee feedin, vastaa ETagiin ja pysyy vain luettavana', async () => {
		const db = kanta();
		luoTapahtumaPortista(db, { otsikko: 'Talviliiga', alku: '2026-03-14T11:30' }, VIITE);
		// Portti 0: käyttöjärjestelmä valitsee vapaan, testi ei varaa kiinteää (§V3).
		const p = await kaynnistaIcsPalvelin({ portti: 0, osoite: '127.0.0.1', db });
		try {
			const vastaus = await fetch(p.url);
			expect(vastaus.status).toBe(200);
			expect(vastaus.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
			const teksti = await vastaus.text();
			expect(jasenna(teksti).getAllSubcomponents('vevent')).toHaveLength(1);

			const etag = vastaus.headers.get('etag')!;
			const uudestaan = await fetch(p.url, { headers: { 'if-none-match': etag } });
			expect(uudestaan.status).toBe(304);

			expect((await fetch(p.url, { method: 'POST' })).status).toBe(405);
			expect((await fetch(`http://127.0.0.1:${p.portti}/muu`)).status).toBe(404);
			expect((await fetch(`http://127.0.0.1:${p.portti}${POLKU}?x=1`)).status).toBe(200);
		} finally {
			await p.sulje();
		}
	});
});
