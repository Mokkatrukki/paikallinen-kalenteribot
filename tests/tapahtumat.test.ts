import { describe, expect, it } from 'vitest';
import { avaaKanta } from '../src/kanta.ts';
import { kylvaPerhe, haePerhe } from '../src/perhe.ts';
import {
	haeLahitapahtumat,
	haeTapahtuma,
	siirraTapahtuma,
	tapahtumatTekstina,
} from '../src/tapahtumat.ts';

function kanta() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	return db;
}

function lisaa(
	db: ReturnType<typeof kanta>,
	otsikko: string,
	alku: string,
	henkiloIndeksi?: number,
): number {
	const id = Number(
		db
			.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES (?, 'ajallinen', ?)")
			.run(otsikko, alku).lastInsertRowid,
	);
	if (henkiloIndeksi !== undefined) {
		const h = haePerhe(db).henkilot[henkiloIndeksi];
		db.prepare('INSERT INTO tapahtuma_henkilot (tapahtuma_id, henkilo_id) VALUES (?, ?)').run(id, h.id);
	}
	return id;
}

describe('tapahtumamuisti tarjoillaan raakana (§C3, §R33)', () => {
	it('kaksi samannimistä tapahtumaa palautuvat MOLEMMAT — ei parasta osumaa', () => {
		const db = kanta();
		lisaa(db, 'Pyöräilyseikkailu', '2026-10-09T10:00', 0);
		lisaa(db, 'Pyöräilyseikkailu', '2026-10-10T10:00', 1);

		const muisti = haeLahitapahtumat(db, { viite: '2026-10-01' });

		expect(muisti).toHaveLength(2);
		expect(muisti.map((t) => t.otsikko)).toEqual(['Pyöräilyseikkailu', 'Pyöräilyseikkailu']);
		// Karsinta veisi mallilta kyvyn huomata olevansa epävarma, eikä kysymystä syntyisi.
		expect(new Set(muisti.map((t) => t.henkilot[0])).size).toBe(2);
	});

	it('palauttaa henkilöt ja ajat, aikajärjestyksessä', () => {
		const db = kanta();
		lisaa(db, 'Myöhempi', '2026-10-20T10:00', 1);
		lisaa(db, 'Aiempi', '2026-10-05T10:00', 0);

		const muisti = haeLahitapahtumat(db, { viite: '2026-10-10' });
		expect(muisti.map((t) => t.otsikko)).toEqual(['Aiempi', 'Myöhempi']);
		expect(muisti[0].henkilot).toHaveLength(1);
	});

	it('ikkunan ulkopuolinen jää pois — malli ei voi valita mitä se ei näe', () => {
		const db = kanta();
		lisaa(db, 'Kaukainen', '2027-10-09T10:00');
		lisaa(db, 'Lähellä', '2026-10-09T10:00');

		const muisti = haeLahitapahtumat(db, { viite: '2026-10-01', ikkunaVrk: 60 });
		expect(muisti.map((t) => t.otsikko)).toEqual(['Lähellä']);
	});

	it('tyhjä kalenteri on kelvollinen tila, ei virhe', () => {
		expect(haeLahitapahtumat(kanta(), { viite: '2026-10-01' })).toEqual([]);
		expect(tapahtumatTekstina([])).toBe('(kalenteri on tyhjä)');
	});

	it('tekstimuodossa id on ensimmäisenä — malli palauttaa juuri sen', () => {
		const db = kanta();
		const id = lisaa(db, 'Neuvola', '2026-10-09T08:15', 0);
		const teksti = tapahtumatTekstina(haeLahitapahtumat(db, { viite: '2026-10-01' }));
		expect(teksti).toMatch(new RegExp(`^- id ${id}: Neuvola`));
	});
});

describe('siirto päivittää rivin eikä luo uutta (§R15)', () => {
	it('sama id, uusi aika, muokattu_at asetettu', () => {
		const db = kanta();
		const id = lisaa(db, 'Pyöräilyseikkailu', '2026-10-09T10:00', 0);

		expect(siirraTapahtuma(db, id, { alku: '2026-10-15T10:00' })).toBe(true);

		const rivit = db.prepare('SELECT * FROM tapahtumat').all() as Record<string, unknown>[];
		expect(rivit).toHaveLength(1);
		expect(rivit[0].id).toBe(id);
		expect(rivit[0].alku).toBe('2026-10-15T10:00');
		expect(rivit[0].muokattu_at).toBeTruthy();
		// Henkilölinkki säilyy — siirto ei ole uudelleentunnistus.
		expect(haeTapahtuma(db, id)?.henkilot).toHaveLength(1);
	});

	it('tuntematon id ei kirjoita mitään', () => {
		const db = kanta();
		expect(siirraTapahtuma(db, 999, { alku: '2026-10-15T10:00' })).toBe(false);
		expect(db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
	});
});
