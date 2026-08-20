// T19: toistuvan sarjan yhden kerran poikkeus — kanta, portti ja ICS.
//
// Mitä nämä testit vartioivat: **poikkeus ei ole oma tapahtumansa.** Kalenteriasiakas näkee
// sarjan ja sen yhden poikkeavan kerran, ei kahta päällekkäistä merkintää — se on sama
// duplikaattivika joka kaatoi vanhan botin (§R15), uudessa muodossa.
import { afterEach, describe, expect, it } from 'vitest';
import ICAL from 'ical.js';
import * as v from 'valibot';
import { avaaKanta } from '../src/kanta.ts';
import { asetaKanta } from '../src/konteksti.ts';
import { kylvaPerhe } from '../src/perhe.ts';
import { luoTapahtumaPortista, poikkeaSarjastaPortista, siirraTapahtumaPortista } from '../src/putki.ts';
import { vieIcs } from '../src/ics.ts';
import { poikkeuksenSyy } from '../src/toisto.ts';
import { peruYksiKerta, siirraYksiKerta } from '../src/tools/tapahtuma.ts';

afterEach(() => asetaKanta(null));

const VIITE = new Date('2026-03-01T12:00:00');
const loki = { info: () => {}, warn: () => {}, error: () => {} };

function kanta() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	asetaKanta(db);
	return db;
}

/** Lauantaisarja 14.3. alkaen, 31.5. asti. */
function sarja(db: ReturnType<typeof kanta>) {
	const t = luoTapahtumaPortista(
		db,
		{
			otsikko: 'Tanssi',
			alku: '2026-03-14T10:00',
			loppu: '2026-03-14T11:00',
			henkilot: [],
			toisto: { saanto: { taajuus: 'WEEKLY' }, loppuehto: { laji: 'pvm', pvm: '2026-05-31' } },
		},
		VIITE,
	);
	if (!t.ok) throw new Error(t.syy);
	return t.tapahtuma.id;
}

async function ajaTool(tool: typeof siirraYksiKerta | typeof peruYksiKerta, argumentit: unknown): Promise<unknown> {
	const data = v.parse(tool.input!, argumentit);
	return await (tool.run as (a: unknown) => Promise<unknown>)({
		data,
		signal: new AbortController().signal,
		log: loki,
		toolCallId: 't',
	});
}

function veventit(db: ReturnType<typeof kanta>) {
	return new ICAL.Component(ICAL.parse(vieIcs(db, { nyt: VIITE }))).getAllSubcomponents('vevent');
}

describe('poikkeuksen kelvollisuus (kevyt portti)', () => {
	const loppu = { loppuPvm: '2026-05-31', kerrat: null } as const;

	it('päästää läpi sarjan viikonpäivälle osuvan kerran', () => {
		expect(poikkeuksenSyy('FREQ=WEEKLY;BYDAY=SA', '2026-03-14T10:00', loppu, '2026-03-21')).toBeNull();
	});

	it('estää mahdottoman: lauantaisarjasta ei voi poiketa tiistaina', () => {
		expect(poikkeuksenSyy('FREQ=WEEKLY;BYDAY=SA', '2026-03-14T10:00', loppu, '2026-03-24')).toMatch(/vain päivinä SA/);
	});

	it('estää sarjan ulkopuolisen kerran molemmista päistä', () => {
		expect(poikkeuksenSyy('FREQ=WEEKLY;BYDAY=SA', '2026-03-14T10:00', loppu, '2026-03-07')).toMatch(/alkaa vasta/);
		expect(poikkeuksenSyy('FREQ=WEEKLY;BYDAY=SA', '2026-03-14T10:00', loppu, '2026-06-06')).toMatch(/päättyy/);
	});

	/**
	 * §C3: portti estää mahdottoman, ei arvostele tulkintaa. "Joka toinen lauantai" -sarjassa
	 * väärä lauantai on tulkintavirhe jonka ihminen näkee kalenterista — ei mahdottomuus, eikä
	 * portin tehtävä. Tämä testi on tässä jotta INTERVAL-tarkistus ei hiivi porttiin myöhemmin.
	 */
	it('EI tarkista INTERVALia — se olisi tulkinnan arvostelua', () => {
		expect(poikkeuksenSyy('FREQ=WEEKLY;INTERVAL=2;BYDAY=SA', '2026-03-14T10:00', loppu, '2026-03-21')).toBeNull();
	});
});

describe('poikkeusrivi kannassa', () => {
	it('siirto muuttaa yhtä kertaa eikä koske sarjariviin', () => {
		const db = kanta();
		const id = sarja(db);
		const tulos = poikkeaSarjastaPortista(db, { sarjaId: id, kerta: '2026-03-21', alku: '2026-03-22T10:00' }, VIITE);
		expect(tulos.ok).toBe(true);

		const sarjarivi = db.prepare('SELECT alku, toisto_saanto FROM tapahtumat WHERE id = ?').get(id) as {
			alku: string;
			toisto_saanto: string;
		};
		expect(sarjarivi.alku).toBe('2026-03-14T10:00');
		expect(sarjarivi.toisto_saanto).toBe('FREQ=WEEKLY;BYDAY=SA');
	});

	it('poikkeus perii otsikon ja henkilöt sarjalta — mallin ei tarvitse toistaa niitä', () => {
		const db = kanta();
		const id = sarja(db);
		const tulos = poikkeaSarjastaPortista(db, { sarjaId: id, kerta: '2026-03-21', alku: '2026-03-22T10:00' }, VIITE);
		expect(tulos.ok && tulos.tapahtuma.otsikko).toBe('Tanssi');
	});

	it('sama kerta ei voi olla poikkeus kahdesti', () => {
		const db = kanta();
		const id = sarja(db);
		expect(poikkeaSarjastaPortista(db, { sarjaId: id, kerta: '2026-03-21', alku: '2026-03-22T10:00' }, VIITE).ok).toBe(
			true,
		);
		const toinen = poikkeaSarjastaPortista(db, { sarjaId: id, kerta: '2026-03-21', alku: '2026-03-23T10:00' }, VIITE);
		expect(toinen.ok).toBe(false);
	});

	/**
	 * T19-mittaus 2026-08-18: malli antaa saman esiintymän milloin päivänä, milloin kellonajan
	 * kanssa. Ilman normalisointia kannan uniikkirajoite ei osunut, ja sama kerta päätyi yhtä
	 * aikaa siirretyksi JA perutuksi — tila jota ei ole olemassa.
	 */
	it('sama kerta päivänä ja kellonajalla on sama esiintymä', () => {
		const db = kanta();
		const id = sarja(db);
		expect(poikkeaSarjastaPortista(db, { sarjaId: id, kerta: '2026-03-21', alku: '2026-03-22T10:00' }, VIITE).ok).toBe(
			true,
		);
		const toinen = poikkeaSarjastaPortista(db, { sarjaId: id, kerta: '2026-03-21T10:00', alku: null }, VIITE);
		expect(toinen.ok).toBe(false);
	});

	/** Malli tuottaa nollasiirron kun se tarkoittaa perumista — hylkäys kertoo oikean työkalun. */
	it('siirto omaan aikaansa hylätään ja ohjaa perumiseen', () => {
		const db = kanta();
		const id = sarja(db);
		const tulos = poikkeaSarjastaPortista(db, { sarjaId: id, kerta: '2026-03-21', alku: '2026-03-21T10:00' }, VIITE);
		expect(tulos.ok).toBe(false);
		expect(!tulos.ok && tulos.syy).toMatch(/peru_yksi_kerta/);
	});

	it('kertatapahtumaan ei voi tehdä poikkeusta — siihen on tavallinen siirto', () => {
		const db = kanta();
		const t = luoTapahtumaPortista(db, { otsikko: 'Neuvola', alku: '2026-03-20T08:15' }, VIITE);
		const tulos = poikkeaSarjastaPortista(
			db,
			{ sarjaId: (t as { tapahtuma: { id: number } }).tapahtuma.id, kerta: '2026-03-20', alku: '2026-03-21' },
			VIITE,
		);
		expect(tulos.ok).toBe(false);
		expect(!tulos.ok && tulos.syy).toMatch(/ei ole toistuva/);
	});

	it('tuntematon sarja hylätään syynä eikä heittona', () => {
		const db = kanta();
		const tulos = poikkeaSarjastaPortista(db, { sarjaId: 999, kerta: '2026-03-21', alku: '2026-03-22' }, VIITE);
		expect(tulos.ok).toBe(false);
	});

	/** §B18:n alkuperäinen tila: koko sarjan siirto on yhä mahdollinen ja tarkoitettu. */
	it('koko sarjan siirto on eri operaatio ja siirtää sarjarivin alkua', () => {
		const db = kanta();
		const id = sarja(db);
		const tulos = siirraTapahtumaPortista(db, { id, alku: '2026-03-15T10:00', loppu: null }, VIITE);
		expect(tulos.ok).toBe(true);
		const rivi = db.prepare('SELECT alku FROM tapahtumat WHERE id = ?').get(id) as { alku: string };
		expect(rivi.alku).toBe('2026-03-15T10:00');
	});
});

describe('ICS-vienti (RECURRENCE-ID ja EXDATE)', () => {
	it('siirretty kerta saa sarjan UID:n ja RECURRENCE-ID:n, ei omaa tapahtumaa', () => {
		const db = kanta();
		const id = sarja(db);
		poikkeaSarjastaPortista(db, { sarjaId: id, kerta: '2026-03-21T10:00', alku: '2026-03-22T10:00' }, VIITE);

		const vs = veventit(db);
		expect(vs).toHaveLength(2);
		// Sama UID = sama tapahtuma asiakkaalle. Eri UID näyttäisi sekä alkuperäisen että siirretyn.
		const uidit = new Set(vs.map((x) => x.getFirstPropertyValue('uid')));
		expect(uidit.size).toBe(1);

		const poikkeus = vs.find((x) => x.getFirstProperty('recurrence-id'))!;
		expect(poikkeus).toBeDefined();
		expect(poikkeus.getFirstPropertyValue('recurrence-id')!.toString()).toContain('2026-03-21T10:00');
		expect(poikkeus.getFirstPropertyValue('dtstart')!.toString()).toContain('2026-03-22T10:00');
		// Poikkeus ei itse toistu.
		expect(poikkeus.getFirstProperty('rrule')).toBeNull();
	});

	it('peruttu kerta on sarjan EXDATE eikä oma VEVENT', () => {
		const db = kanta();
		const id = sarja(db);
		poikkeaSarjastaPortista(db, { sarjaId: id, kerta: '2026-03-21T10:00', alku: null }, VIITE);

		const vs = veventit(db);
		expect(vs).toHaveLength(1);
		const exdate = vs[0].getFirstPropertyValue('exdate');
		expect(exdate).not.toBeNull();
		expect(exdate!.toString()).toContain('2026-03-21T10:00');
		// Rivi säilyy kannassa: kanta muistaa perumisen, ICS näyttää lopputuloksen.
		const n = db.prepare('SELECT count(*) AS n FROM tapahtumat WHERE peruttu = 1').get() as { n: number };
		expect(n.n).toBe(1);
	});

	it('peruttu kerta EI saa myös RECURRENCE-ID:tä samalle ajalle', () => {
		const db = kanta();
		const id = sarja(db);
		poikkeaSarjastaPortista(db, { sarjaId: id, kerta: '2026-03-21T10:00', alku: null }, VIITE);
		expect(vieIcs(db, { nyt: VIITE })).not.toContain('RECURRENCE-ID');
	});
});

describe('toolit', () => {
	it('siirra_yksi_kerta siirtää yhden kerran ja palauttaa uuden id:n', async () => {
		const db = kanta();
		const id = sarja(db);
		const tulos = (await ajaTool(siirraYksiKerta, {
			sarja_id: id,
			kerta: '2026-03-21',
			alku: '2026-03-22T10:00',
		})) as { output: { ok: boolean; alku: string | null } };
		expect(tulos.output.ok).toBe(true);
		expect(tulos.output.alku).toBe('2026-03-22T10:00');
	});

	it('peru_yksi_kerta merkitsee kerran perutuksi', async () => {
		const db = kanta();
		const id = sarja(db);
		const tulos = (await ajaTool(peruYksiKerta, { sarja_id: id, kerta: '2026-03-21' })) as {
			output: { ok: boolean };
		};
		expect(tulos.output.ok).toBe(true);
	});

	/** Portin hylkäys palautuu mallille syynä, ei heittona — siitä oikea reaktio on kysyä (§C4). */
	it('mahdoton kerta palautuu syynä eikä kaada toolia', async () => {
		const db = kanta();
		const id = sarja(db);
		const tulos = (await ajaTool(siirraYksiKerta, {
			sarja_id: id,
			kerta: '2026-03-24',
			alku: '2026-03-25T10:00',
		})) as { output: { ok: boolean; syy: string | null } };
		expect(tulos.output.ok).toBe(false);
		expect(tulos.output.syy).toMatch(/SA/);
	});
});
