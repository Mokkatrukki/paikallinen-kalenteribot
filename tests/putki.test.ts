import { describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { avaaKanta } from '../src/kanta.ts';
import { kylvaPerhe, haePerhe } from '../src/perhe.ts';
import { portti, siirraTapahtumaPortista } from '../src/putki.ts';
import { haeTapahtuma } from '../src/tapahtumat.ts';

function kanta() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	return db;
}

/** Siemenperheen ensimmäinen lapsi — testit eivät saa kovakoodata nimiä (VISION §C7). */
function lapsi(db: ReturnType<typeof kanta>): string {
	const h = haePerhe(db).henkilot.find((x) => x.rooli === 'lapsi');
	if (!h) throw new Error('siemenperheessä ei ole lasta');
	return h.nimi;
}

describe('siirto päivittää olemassa olevan rivin (T15/A5, §R33)', () => {
	const VIITE = new Date('2026-10-01');

	function lisaaTapahtuma(db: ReturnType<typeof kanta>, otsikko: string, alku: string, nimi: string) {
		const id = Number(
			db
				.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES (?, 'ajallinen', ?)")
				.run(otsikko, alku).lastInsertRowid,
		);
		const h = haePerhe(db).henkilot.find((x) => x.nimi === nimi)!;
		db.prepare('INSERT INTO tapahtuma_henkilot (tapahtuma_id, henkilo_id) VALUES (?, ?)').run(id, h.id);
		return id;
	}

	it('aika muuttuu, id ei, uutta riviä ei synny', () => {
		const db = kanta();
		const nimi = lapsi(db);
		const id = lisaaTapahtuma(db, 'Pyöräilyseikkailu', '2026-10-09T10:00', nimi);

		const tulos = siirraTapahtumaPortista(db, { id, alku: '2026-10-15T10:00' }, VIITE);

		expect(tulos.ok).toBe(true);
		if (!tulos.ok) return;
		expect(tulos.tapahtuma.id).toBe(id);
		expect(tulos.tapahtuma.alku).toBe('2026-10-15T10:00');
		expect(tulos.edellinenAlku).toBe('2026-10-09T10:00');
		// Otsikko ja henkilöt periytyvät riviltä — siirto ei ole uudelleentunnistus.
		expect(tulos.tapahtuma.otsikko).toBe('Pyöräilyseikkailu');
		expect(tulos.tapahtuma.henkilot).toEqual([nimi]);

		expect(db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get()).toEqual({ n: 1 });
		expect(haeTapahtuma(db, id)?.alku).toBe('2026-10-15T10:00');
	});

	it('päivätön uusi aika tekee siitä koko päivän tapahtuman', () => {
		const db = kanta();
		const id = lisaaTapahtuma(db, 'Pyöräilyseikkailu', '2026-10-09T10:00', lapsi(db));

		const tulos = siirraTapahtumaPortista(db, { id, alku: '2026-10-15' }, VIITE);

		expect(tulos.ok && tulos.tapahtuma.laji).toBe('koko_paiva');
		expect(haeTapahtuma(db, id)?.laji).toBe('koko_paiva');
	});

	it('keksitty id ei kirjoita mitään — hylkäys on syy, ei heitto', () => {
		const db = kanta();
		const tulos = siirraTapahtumaPortista(db, { id: 999, alku: '2026-10-15T10:00' }, VIITE);
		expect(tulos).toEqual({ ok: false, syy: 'tuntematon tapahtuma: 999' });
	});

	it('mahdoton uusi aika hylätään portissa eikä rivi liiku', () => {
		const db = kanta();
		const id = lisaaTapahtuma(db, 'Pyöräilyseikkailu', '2026-10-09T10:00', lapsi(db));

		const tulos = siirraTapahtumaPortista(
			db,
			{ id, alku: '2026-10-15T10:00', loppu: '2026-10-15T09:00' },
			VIITE,
		);

		expect(tulos).toEqual({ ok: false, syy: 'loppu ei ole alun jälkeen' });
		expect(haeTapahtuma(db, id)?.alku).toBe('2026-10-09T10:00');
	});

	it('kirjoita:false kertoo mitä tekisi siirtämättä', () => {
		const db = kanta();
		const id = lisaaTapahtuma(db, 'Pyöräilyseikkailu', '2026-10-09T10:00', lapsi(db));

		const tulos = siirraTapahtumaPortista(db, { id, alku: '2026-10-15T10:00' }, VIITE, { kirjoita: false });

		expect(tulos.ok && tulos.tapahtuma.alku).toBe('2026-10-15T10:00');
		expect(haeTapahtuma(db, id)?.alku).toBe('2026-10-09T10:00');
	});
});

describe('portti estää mahdottoman, ei epätodennäköistä', () => {
	const viite = new Date('2026-09-01');
	const perhe = [{ id: 1, nimi: 'Testihenkilö', rooli: 'lapsi' as const, aliakset: [], piirteet: [] }];
	const ok = { otsikko: 'Neuvola', henkilot: ['Testihenkilö'], status: 'ok' as const };
	const aika = { alku: '2026-09-09T08:15', loppu: '2026-09-09T09:15' };

	it('päästää kelvollisen läpi', () => {
		expect(portti(ok, aika, perhe, viite)).toBeNull();
	});

	it('hylkää nimen jota kannassa ei ole', () => {
		expect(portti({ ...ok, henkilot: ['Keksitty'] }, aika, perhe, viite)).toMatch(/tuntematon/);
	});

	it('hyväksyy nimen kirjainkoosta riippumatta — se ei ole tulkintakysymys', () => {
		expect(portti({ ...ok, henkilot: ['testihenkilö'] }, aika, perhe, viite)).toBeNull();
	});

	it('hylkää puuttuvan ajan ja puuttuvan otsikon', () => {
		expect(portti(ok, null, perhe, viite)).toBe('aikaa ei tunnistettu');
		expect(portti({ ...ok, otsikko: '  ' }, aika, perhe, viite)).toBe('otsikko puuttuu');
	});

	it('hylkää mahdottoman keston', () => {
		expect(
			portti(ok, { alku: '2026-09-09T10:00', loppu: '2026-09-09T09:00' }, perhe, viite),
		).toBe('loppu ei ole alun jälkeen');
		expect(portti(ok, { alku: '2026-09-09T10:00', loppu: '2026-09-12T10:00' }, perhe, viite)).toMatch(
			/kesto yli vuorokauden/,
		);
	});

	it('sallii monipäiväisen pitkän keston', () => {
		expect(
			portti(
				ok,
				{ alku: '2026-02-16', loppu: '2026-02-20', kokopaiva: true, monipaivainen: true },
				perhe,
				viite,
			),
		).toBeNull();
	});

	it('hylkää vuosiluvun kirjoitusvirheen mutta sallii epätavallisen suunnittelun', () => {
		expect(portti(ok, { alku: '2062-09-09' }, perhe, viite)).toMatch(/2 vuotta/);
		// Puolitoista vuotta eteenpäin on epätavallista mutta mahdollista — portti ei arvostele.
		expect(portti(ok, { alku: '2028-01-09' }, perhe, viite)).toBeNull();
		expect(portti(ok, { alku: '2027-06-09' }, perhe, viite)).toBeNull();
		// Yli vuoden menneisyydessä on kirjoitusvirhe, ei suunnitelma.
		expect(portti(ok, { alku: '2024-09-09' }, perhe, viite)).toMatch(/menneisyydessä/);
	});

	it('unclear ei koskaan mene portista läpi', () => {
		expect(portti({ ...ok, status: 'unclear' }, aika, perhe, viite)).toBe('malli ei ollut varma');
	});
});

describe('invariantit', () => {
	it('§V1: vain nimetyt moduulit kirjoittavat tapahtumat-tauluun', () => {
		// Invariantti koskee **mallin tulkinnan** kirjoittamista: sitä ei saa päätyä kantaan
		// ilman porttia. `src/tuonti.ts` (T23) kirjoittaa vanhan järjestelmän dataa raakana eikä
		// tulkitse mitään, ja se on merkitty erikseen — siksi se on sallittu toinen kirjoittaja.
		// Lista on tarkka: uusi kirjoittaja kaataa tämän testin ja vaatii saman perustelun.
		const osumat = execSync('grep -rli "insert into tapahtumat" src/ || true', { encoding: 'utf8' })
			.trim()
			.split('\n')
			.filter(Boolean)
			.sort();
		expect(osumat).toEqual(['src/putki.ts', 'src/tuonti.ts']);
	});

	it('§V1: tuontipolku ei voi kirjoittaa muuta lähdettä kuin tuonti-gcal', () => {
		// Ilman tätä `src/tuonti.ts` olisi takaovi jonka kautta mallin tuotos pääsisi kantaan
		// portin ohi — sallittu poikkeus pysyy poikkeuksena vain jos se on rajattu.
		const tuonti = readFileSync('src/tuonti.ts', 'utf8');
		expect(tuonti).toContain("'tuonti-gcal'"); // lähde on kirjoitettu kiinni SQL:ään
		expect(tuonti).not.toContain("'agentti'"); // ei mallin tuotokseksi naamioitumista
		expect(tuonti).not.toContain("'kasin'");
	});

	it('§V2: putki ei kutsu mallia ohi kutsukerroksen', () => {
		const osumat = execSync('grep -c "init(" src/putki.ts || true', { encoding: 'utf8' }).trim();
		expect(Number(osumat)).toBe(0);
	});
});
