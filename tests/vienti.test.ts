// T25: vientiadapteri kanta → kalenteri.
//
// Kaikki ajurin testit ajetaan `muistiBackend`illa (§C7): mikään testi ei avaa yhteyttä perheen
// oikeaan kalenteriin. Google-osuudesta testataan se mikä on puhdasta — runkomuunnos.
import { beforeEach, describe, expect, it } from 'vitest';
import { avaaKanta } from '../src/kanta.ts';
import { kylvaPerhe, haePerhe } from '../src/perhe.ts';
import { luoTapahtumaPortista } from '../src/putki.ts';
import { poistaTapahtuma, siirraTapahtuma } from '../src/tapahtumat.ts';
import { haeVientiin } from '../src/ics.ts';
import { gcalBackend, kohdeKalenteriId, vientiRungoksi } from '../src/gcal.ts';
import {
	BACKEND,
	jonossa,
	laukaiseVienti,
	merkitseJonoon,
	muistiBackend,
	poistaVienti,
	poistoJonossa,
	vieKalenteriin,
} from '../src/vienti.ts';

const VIITE = new Date('2026-02-12T12:00:00');

function kanta() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	return db;
}

function lapsi(db: ReturnType<typeof avaaKanta>) {
	return haePerhe(db).henkilot.find((h) => h.rooli === 'lapsi')!.nimi;
}

function luo(db: ReturnType<typeof avaaKanta>, pyynto: Parameters<typeof luoTapahtumaPortista>[1]) {
	const tulos = luoTapahtumaPortista(db, pyynto, VIITE);
	if (!tulos.ok) throw new Error(`portti hylkäsi: ${tulos.syy}`);
	return tulos.tapahtuma;
}

describe('vientiajuri', () => {
	let db: ReturnType<typeof avaaKanta>;

	beforeEach(() => {
		db = kanta();
	});

	it('vie uudet tapahtumat ja on idempotentti — toinen ajo ei luo mitään', async () => {
		luo(db, { otsikko: 'Hiihto', alku: '2026-03-14T10:00', loppu: '2026-03-14T12:00', henkilot: [lapsi(db)] });
		luo(db, { otsikko: 'Koulun loma', alku: '2026-03-16', loppu: '2026-03-20', henkilot: [lapsi(db)] });
		const backend = muistiBackend();

		const eka = await vieKalenteriin(db, backend);
		expect(eka).toMatchObject({ luotu: 2, paivitetty: 0, ohitettu: 0, virheet: [] });
		expect(backend.rivit.size).toBe(2);

		// Idempotenssi on nimenomaan tämä: toinen ajo ei luo mitään eikä kalenteriin tule
		// toista riviä. (Päivittyykö rivi turhaan riippuu sekunnin tarkkuudesta — se on
		// tarkoituksellinen kauppa, ks. `muuttunutViennnistaJalkeen`.)
		const toka = await vieKalenteriin(db, backend);
		expect(toka.luotu).toBe(0);
		expect(backend.rivit.size).toBe(2);
		expect(backend.kutsut.filter((k) => k.op === 'luo')).toHaveLength(2);
	});

	it('muuttunut tapahtuma päivittyy samalle ulkoiselle id:lle eikä luo toista riviä', async () => {
		const t = luo(db, { otsikko: 'Neuvola', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		const backend = muistiBackend();
		await vieKalenteriin(db, backend);
		const ulkoinenId = [...backend.rivit.keys()][0];

		// `muokattu_at` on sekunnin tarkkuudella sama kuin `viety_at`; siirto on silti muutos.
		expect(siirraTapahtuma(db, t.id, { alku: '2026-03-21T09:00', loppu: null })).toBe(true);

		const tulos = await vieKalenteriin(db, backend);
		expect(tulos).toMatchObject({ luotu: 0, paivitetty: 1 });
		expect(backend.rivit.size).toBe(1);
		expect(backend.rivit.get(ulkoinenId)!.alku).toBe('2026-03-21T09:00');
	});

	it('muuttumaton tapahtuma ohitetaan kun vienti on muokkausta uudempi', async () => {
		luo(db, { otsikko: 'Rauhassa', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		const backend = muistiBackend();
		await vieKalenteriin(db, backend);
		// Kello siirretään käsin eikä odoteta sekuntia: testi ei saa mitata seinäkelloa.
		db.prepare("UPDATE kalenteri_synkka SET viety_at = '2099-01-01 00:00:00' WHERE backend = ?").run(BACKEND);

		const tulos = await vieKalenteriin(db, backend);
		expect(tulos).toMatchObject({ luotu: 0, paivitetty: 0, ohitettu: 1 });
		expect(backend.kutsut).toHaveLength(1);
	});

	it('backendin virhe ei kaada ajoa eikä katoa: rivi jää jonoon virheineen (§V16)', async () => {
		luo(db, { otsikko: 'Ekaksi', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		luo(db, { otsikko: 'Tokaksi', alku: '2026-03-15T09:00', henkilot: [lapsi(db)] });
		const backend = muistiBackend();
		backend.kaadaSeuraava('403 quota');

		const tulos = await vieKalenteriin(db, backend);
		expect(tulos.luotu).toBe(1);
		expect(tulos.virheet).toHaveLength(1);

		const jono = jonossa(db);
		expect(jono).toHaveLength(1);
		expect(jono[0]).toMatchObject({ otsikko: 'Ekaksi', vietyAt: null });
		expect(jono[0].virhe).toContain('403 quota');

		// Seuraava ajo yrittää uudestaan ja tyhjentää jonon.
		const uusi = await vieKalenteriin(db, backend);
		expect(uusi.luotu).toBe(1);
		expect(jonossa(db)).toHaveLength(0);
	});

	it('§V16: jokainen tapahtuma on joko viety tai näkyy jonossa — hiljaista hävikkiä ei ole', async () => {
		luo(db, { otsikko: 'Viety', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		luo(db, { otsikko: 'Kaatuva', alku: '2026-03-15T09:00', henkilot: [lapsi(db)] });
		const backend = muistiBackend();
		backend.kaadaSeuraava('verkko alhaalla');
		await vieKalenteriin(db, backend);

		const viedyt = db
			.prepare(
				`SELECT t.id FROM tapahtumat t JOIN kalenteri_synkka s
				   ON s.tapahtuma_id = t.id AND s.backend = ? AND s.viety_at IS NOT NULL AND s.virhe IS NULL`,
			)
			.all(BACKEND)
			.map((r) => Number(r.id));
		const jonossaOlevat = jonossa(db).map((r) => r.tapahtumaId);
		const kaikki = haeVientiin(db).map((t) => t.id);

		expect([...viedyt, ...jonossaOlevat].sort()).toEqual([...kaikki].sort());
	});

	it('sarjan poikkeusrivi ei mene läpi hiljaa vaan jää jonoon syyn kanssa', async () => {
		const sarja = luo(db, {
			otsikko: 'Treenit',
			alku: '2026-03-14T17:00',
			loppu: '2026-03-14T18:00',
			henkilot: [lapsi(db)],
			toisto: { saanto: { taajuus: 'WEEKLY', viikonpaivat: ['SA'] }, loppuehto: { laji: 'kertoja', kertoja: 5 } },
		});
		db.prepare(
			`INSERT INTO tapahtumat (otsikko, laji, alku, loppu, sarja_id, poikkeus_pvm, lahde)
			 VALUES ('Treenit', 'ajallinen', '2026-03-21T18:00', '2026-03-21T19:00', ?, '2026-03-21T17:00', 'kasin')`,
		).run(sarja.id);

		const backend = muistiBackend();
		const tulos = await vieKalenteriin(db, backend);

		expect(tulos.luotu).toBe(1); // vain sarja itse
		expect(tulos.virheet).toHaveLength(1);
		expect(jonossa(db)[0].virhe).toContain('sarjapoikkeus');
	});

	it('poistaVienti poistaa backendistä ja synkkariviltä', async () => {
		const t = luo(db, { otsikko: 'Peruttu', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		const backend = muistiBackend();
		await vieKalenteriin(db, backend);

		expect(await poistaVienti(db, backend, t.id)).toBe(true);
		expect(backend.rivit.size).toBe(0);
		expect(db.prepare('SELECT COUNT(*) c FROM kalenteri_synkka WHERE backend = ?').get(BACKEND)!.c).toBe(0);
		// Toinen poisto on no-op eikä heitä: poisto on lopputila, ei tapahtuma.
		expect(await poistaVienti(db, backend, t.id)).toBe(false);
	});

	it('merkitseJonoon nollaa vietyn rivin uudelleenvientiä varten (T26:n koukku)', async () => {
		const t = luo(db, { otsikko: 'Jonoon', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		const backend = muistiBackend();
		await vieKalenteriin(db, backend);

		merkitseJonoon(db, t.id);
		expect(jonossa(db).map((r) => r.tapahtumaId)).toEqual([t.id]);
		expect((await vieKalenteriin(db, backend)).paivitetty).toBe(1);
	});

	it('tuonnin synkkarivit eivät sekoitu vientiin — eri backend', async () => {
		const t = luo(db, { otsikko: 'Tuotu', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		db.prepare(
			"INSERT INTO kalenteri_synkka (tapahtuma_id, backend, ulkoinen_id, viety_at) VALUES (?, 'gcal-vanha', 'vanha-1', '2026-01-01 00:00:00')",
		).run(t.id);

		const backend = muistiBackend();
		expect((await vieKalenteriin(db, backend)).luotu).toBe(1);
		expect(
			db.prepare('SELECT ulkoinen_id FROM kalenteri_synkka WHERE backend = ?').get(BACKEND)!.ulkoinen_id,
		).toMatch(/^stub-/);
	});
});

describe('Google-runko', () => {
	let db: ReturnType<typeof avaaKanta>;

	beforeEach(() => {
		db = kanta();
	});

	function runko(pyynto: Parameters<typeof luoTapahtumaPortista>[1]) {
		luo(db, pyynto);
		return vientiRungoksi(haeVientiin(db).at(-1)!);
	}

	it('ajallinen menee paikallisena aikana + timeZone, ei UTC:nä', () => {
		const r = runko({ otsikko: 'Hiihto', alku: '2026-03-14T10:00', loppu: '2026-03-14T12:00' });
		expect(r.start).toEqual({ dateTime: '2026-03-14T10:00:00', timeZone: 'Europe/Helsinki' });
		expect(r.end).toEqual({ dateTime: '2026-03-14T12:00:00', timeZone: 'Europe/Helsinki' });
	});

	it('koko päivän end.date on eksklusiivinen (sama sääntö kuin ICS:ssä)', () => {
		const yksi = runko({ otsikko: 'Vapaapäivä', alku: '2026-03-14' });
		expect(yksi.start).toEqual({ date: '2026-03-14' });
		expect(yksi.end).toEqual({ date: '2026-03-15' });

		const moni = runko({ otsikko: 'Loma', alku: '2026-03-16', loppu: '2026-03-20' });
		expect(moni.end).toEqual({ date: '2026-03-21' });
	});

	it('loputon kellonaika ei veny vuorokauden yli', () => {
		const r = runko({ otsikko: 'Muistutus', alku: '2026-03-14T08:15' });
		expect(r.end).toEqual({ dateTime: '2026-03-14T08:15:00', timeZone: 'Europe/Helsinki' });
	});

	it('toistosääntö menee RRULE-rivinä ja peruttu kerta EXDATEna', () => {
		const sarja = luo(db, {
			otsikko: 'Treenit',
			alku: '2026-03-14T17:00',
			loppu: '2026-03-14T18:00',
			toisto: { saanto: { taajuus: 'WEEKLY', viikonpaivat: ['SA'] }, loppuehto: { laji: 'kertoja', kertoja: 5 } },
		});
		db.prepare(
			`INSERT INTO tapahtumat (otsikko, laji, alku, loppu, sarja_id, poikkeus_pvm, peruttu, lahde)
			 VALUES ('Treenit', 'ajallinen', '2026-03-21T17:00', NULL, ?, '2026-03-21T17:00', 1, 'kasin')`,
		).run(sarja.id);

		const r = vientiRungoksi(haeVientiin(db).find((t) => t.id === sarja.id)!);
		expect(r.recurrence![0]).toMatch(/^RRULE:FREQ=WEEKLY/);
		expect(r.recurrence![1]).toBe('EXDATE;TZID=Europe/Helsinki:20260321T170000');
	});

	it('henkilöt ja kuvaus menevät samaan description-tekstiin kuin ICS:ssä', () => {
		const nimi = lapsi(db);
		const r = runko({ otsikko: 'Hiihto', alku: '2026-03-14T10:00', henkilot: [nimi], kuvaus: 'Sukset mukaan' });
		expect(r.description).toBe(`Keitä: ${nimi}\nSukset mukaan`);
	});
});

describe('vientibackendin suojat', () => {
	it('GOOGLE_STUB=true estää oikean backendin rakentamisen (§C7)', () => {
		process.env.GOOGLE_TARGET_CALENDAR_ID = 'testi@group.calendar.google.com';
		expect(() => gcalBackend()).toThrow(/GOOGLE_STUB/);
		delete process.env.GOOGLE_TARGET_CALENDAR_ID;
	});

	it('kohdekalenteri ei saa olla sama kuin tuonnin lähde', () => {
		process.env.GOOGLE_CALENDAR_ID = 'vanha@group.calendar.google.com';
		process.env.GOOGLE_TARGET_CALENDAR_ID = 'vanha@group.calendar.google.com';
		expect(() => kohdeKalenteriId()).toThrow(/sama kuin tuonnin lähde/);
		delete process.env.GOOGLE_CALENDAR_ID;
		delete process.env.GOOGLE_TARGET_CALENDAR_ID;
	});

	it('puuttuva kohdekalenteri kertoo miten se luodaan', () => {
		delete process.env.GOOGLE_TARGET_CALENDAR_ID;
		expect(() => kohdeKalenteriId()).toThrow(/luo-kohdekalenteri/);
	});
});

// ── T26: vienti laukeaa kirjoituksesta eikä kaada kirjoitusta ────────────────

describe('kirjoitus laukaisee viennin', () => {
	let db: ReturnType<typeof avaaKanta>;

	beforeEach(() => {
		db = kanta();
	});

	it('luonti merkitsee tapahtuman jonoon heti (ei odota kalenteria)', () => {
		const t = luo(db, { otsikko: 'Uusi', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		expect(jonossa(db).map((r) => r.tapahtumaId)).toEqual([t.id]);
	});

	it('siirto merkitsee viedyn tapahtuman uudestaan jonoon', async () => {
		const t = luo(db, { otsikko: 'Neuvola', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		const backend = muistiBackend();
		await vieKalenteriin(db, backend);
		expect(jonossa(db)).toHaveLength(0);

		siirraTapahtuma(db, t.id, { alku: '2026-03-21T09:00', loppu: null });
		expect(jonossa(db).map((r) => r.tapahtumaId)).toEqual([t.id]);
	});

	it('poisto jonouttaa kalenterikopion ennen kannan riviä ja ajo vie sen läpi', async () => {
		const t = luo(db, { otsikko: 'Roska', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		const backend = muistiBackend();
		await vieKalenteriin(db, backend);
		const ulkoinenId = [...backend.rivit.keys()][0];

		expect(poistaTapahtuma(db, t.id)).toBe(true);
		// Kannan rivi on poissa mutta kalenterikopio tiedetään yhä — juuri tämä katoaisi
		// cascadessa ilman omaa jonoa.
		expect(db.prepare('SELECT id FROM tapahtumat WHERE id = ?').get(t.id)).toBeUndefined();
		expect(poistoJonossa(db).map((r) => r.ulkoinenId)).toEqual([ulkoinenId]);

		const tulos = await vieKalenteriin(db, backend);
		expect(tulos.poistettu).toBe(1);
		expect(backend.rivit.size).toBe(0);
		expect(poistoJonossa(db)).toHaveLength(0);
	});

	it('kalenteri alhaalla: kirjoitus onnistuu, poisto jää jonoon virheineen (§V16)', async () => {
		const t = luo(db, { otsikko: 'Menossa pois', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		const backend = muistiBackend();
		await vieKalenteriin(db, backend);

		expect(poistaTapahtuma(db, t.id)).toBe(true);
		backend.kaadaSeuraava('ECONNREFUSED');
		const tulos = await vieKalenteriin(db, backend);

		expect(tulos.poistettu).toBe(0);
		expect(poistoJonossa(db)[0].virhe).toContain('ECONNREFUSED');
		// Kalenterissa on yhä rivi — mutta se näkyy jonossa eikä katoa hiljaa.
		expect(backend.rivit.size).toBe(1);

		// Seuraava ajo hoitaa sen loppuun.
		expect((await vieKalenteriin(db, backend)).poistettu).toBe(1);
		expect(poistoJonossa(db)).toHaveLength(0);
	});

	it('viemättömän tapahtuman poisto ei jätä roskaa poistojonoon', () => {
		const t = luo(db, { otsikko: 'Ei koskaan viety', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		expect(poistaTapahtuma(db, t.id)).toBe(true);
		expect(poistoJonossa(db)).toHaveLength(0);
		expect(poistaTapahtuma(db, t.id)).toBe(false);
	});

	it('laukaiseVienti ei kaadu eikä kirjoita kun backendia ei ole (GOOGLE_STUB)', async () => {
		luo(db, { otsikko: 'Jonossa vain', alku: '2026-03-14T09:00', henkilot: [lapsi(db)] });
		// §C7: testiympäristössä stub on päällä ⇒ ei backendia, ei verkkoa, ei poikkeusta.
		await expect(laukaiseVienti(db)).resolves.toBeNull();
		expect(jonossa(db)).toHaveLength(1);
	});
});
