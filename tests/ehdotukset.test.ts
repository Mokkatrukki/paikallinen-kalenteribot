import { describe, expect, it } from 'vitest';
import { ajaMigraatiot, avaaKanta } from '../src/kanta.ts';
import { luoAjo } from '../src/ajot.ts';
import {
	haeAjonEhdotukset,
	haeAvoimet,
	haeEhdotus,
	luoEhdotukset,
	merkitseHylatyksi,
	merkitseKuitatuksi,
	type JulisteRivi,
} from '../src/ehdotukset.ts';

function kanta() {
	return avaaKanta(':memory:');
}

const KUVA = { polku: 'kuvat/abc123.jpg', sha256: 'abc123', tavuja: 4096 };

/** Mallin lukema rivi sellaisena kuin `JulisteTapahtumaSkeema` sen tuottaa. */
function rivi(yli: Partial<JulisteRivi> = {}): JulisteRivi {
	return {
		otsikko: 'Kesäteatteri',
		alku: '2026-06-12T19:00',
		loppu: null,
		paikka: 'Kesäpuisto',
		kokopaiva: false,
		toistuu: null,
		viikonpaiva: null,
		ensimmainen_kerta: null,
		toisto_loppu: null,
		henkilo: null,
		...yli,
	} as JulisteRivi;
}

function tapahtuma(db: ReturnType<typeof kanta>): number {
	const { lastInsertRowid } = db
		.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES ('Kesäteatteri', 'ajallinen', '2026-06-12T19:00')")
		.run();
	return Number(lastInsertRowid);
}

describe('migraatio 012', () => {
	it('luo ehdotukset-taulun', () => {
		const db = kanta();
		const taulut = db
			.prepare("SELECT name FROM sqlite_master WHERE type='table'")
			.all()
			.map((r) => String(r.name));
		expect(taulut).toContain('ehdotukset');
		db.close();
	});

	it('on idempotentti: toinen ajo ei muuta skeemaa eikä heitä', () => {
		const db = kanta();
		const ennen = db.prepare('SELECT name, sql FROM sqlite_master ORDER BY name').all();
		expect(ajaMigraatiot(db)).toEqual([]);
		expect(db.prepare('SELECT versio FROM schema_migrations WHERE versio = 12').all().length).toBe(1);
		expect(db.prepare('SELECT name, sql FROM sqlite_master ORDER BY name').all()).toEqual(ennen);
		db.close();
	});

	it('ajaa 011:n päälle: olemassa oleva kanta saa taulun ilman että ajot katoavat', () => {
		const db = avaaKanta(':memory:');
		// Simuloidaan kantaa joka on migroitu vain 011:een asti: poistetaan uusin taulu ja
		// merkintä, ja ajetaan migraatiot uudelleen.
		db.exec('DROP TABLE ehdotukset');
		db.prepare('DELETE FROM schema_migrations WHERE versio = 12').run();
		const ajo = luoAjo(db, 'kuva', KUVA);

		expect(ajaMigraatiot(db)).toEqual([12]);

		const taulut = db
			.prepare("SELECT name FROM sqlite_master WHERE type='table'")
			.all()
			.map((r) => String(r.name));
		expect(taulut).toContain('ehdotukset');
		expect(db.prepare('SELECT id FROM ajot WHERE id = ?').get(ajo.id)).toBeTruthy();
		db.close();
	});
});

describe('luoEhdotukset', () => {
	it('tallettaa mallin kentät sellaisenaan eikä tulkitse niitä kalenterin muotoon', () => {
		const db = kanta();
		const [e] = luoEhdotukset(
			db,
			[rivi({ toistuu: 'viikoittain', viikonpaiva: 'maanantai', toisto_loppu: null, kokopaiva: true })],
			{ kuva: KUVA },
		);
		expect(e.otsikko).toBe('Kesäteatteri');
		expect(e.toistuu).toBe('viikoittain');
		expect(e.viikonpaiva).toBe('maanantai');
		// §V44: aidosti puuttuva kenttä on `null`, ei arvattu eikä pudotettu.
		expect(e.toistoLoppu).toBeNull();
		expect(e.kokopaiva).toBe(true);
		// Taulussa ei ole `laji`-saraketta: kalenterin muotoon tulkitseminen on kuittauksen
		// työtä (T55), ei talletuksen.
		const sarakkeet = db
			.prepare('PRAGMA table_info(ehdotukset)')
			.all()
			.map((r) => String(r.name));
		expect(sarakkeet).not.toContain('laji');
		db.close();
	});

	it('syntyy tilassa avoin ilman tapahtumaa', () => {
		const db = kanta();
		const [e] = luoEhdotukset(db, [rivi()]);
		expect(e.tila).toBe('avoin');
		expect(e.tapahtumaId).toBeNull();
		expect(e.ratkaistu_at).toBeNull();
		db.close();
	});

	it('kantaa alkuperän: ajo, kuvaviite ja auditrivi', () => {
		const db = kanta();
		const ajo = luoAjo(db, 'kuva ilmoitustaululta', KUVA);
		const { lastInsertRowid } = db
			.prepare("INSERT INTO gemma_kutsut (rooli, prompt, ok) VALUES ('poimi-juliste', 'p', 1)")
			.run();
		const kutsuId = Number(lastInsertRowid);

		const [e] = luoEhdotukset(db, [rivi()], { ajoId: ajo.id, kuva: KUVA, gemmaKutsuId: kutsuId });

		expect(e.ajoId).toBe(ajo.id);
		expect(e.kuva).toEqual(KUVA);
		expect(e.gemmaKutsuId).toBe(kutsuId);
		db.close();
	});

	it('ei kirjoita tavuja kantaan (§V46/§V48): kuvasta vain polku, tiiviste ja koko', () => {
		const db = kanta();
		luoEhdotukset(db, [rivi()], { kuva: KUVA });
		const sarakkeet = db
			.prepare('PRAGMA table_info(ehdotukset)')
			.all()
			.map((r) => String(r.name));
		expect(sarakkeet.filter((s) => s.startsWith('kuva_')).sort()).toEqual([
			'kuva_polku',
			'kuva_sha256',
			'kuva_tavuja',
		]);
		db.close();
	});

	it('säilyttää mallin tuntemattomat kentät raakana (looseObject ei saa kadota kannassa)', () => {
		const db = kanta();
		const [e] = luoEhdotukset(db, [rivi({ hinta: '12 €' } as Partial<JulisteRivi>)]);
		expect(e.raaka?.hinta).toBe('12 €');
		db.close();
	});

	it('tallettaa ajon avoimet kysymykset riville', () => {
		const db = kanta();
		const [e] = luoEhdotukset(db, [rivi({ toisto_loppu: null })], {
			kysymykset: ['Mihin asti tanssit jatkuvat?'],
		});
		expect(e.kysymykset).toEqual(['Mihin asti tanssit jatkuvat?']);
		db.close();
	});

	it('yhden kuvan jakso purkautuu erillisiksi ehdotuksiksi (§B52)', () => {
		const db = kanta();
		const naytokset = ['2026-06-12T19:00', '2026-06-13T19:00', '2026-06-14T15:00'].map((alku) =>
			rivi({ alku }),
		);
		const luodut = luoEhdotukset(db, naytokset, { kuva: KUVA });
		expect(luodut).toHaveLength(3);
		expect(luodut.map((e) => e.alku)).toEqual(naytokset.map((r) => r.alku));
		// Jokainen kuitataan erikseen: ihminen menee yhteen näytökseen, ei kymmeneen.
		expect(new Set(luodut.map((e) => e.id)).size).toBe(3);
		db.close();
	});

	it('erä on yksi transaktio: otsikoton rivi ei jätä puolikasta erää kantaan', () => {
		const db = kanta();
		expect(() => luoEhdotukset(db, [rivi(), rivi({ otsikko: '  ' })])).toThrow(/otsikon/);
		expect(haeAvoimet(db)).toHaveLength(0);
		db.close();
	});

	it('hylkää puolikkaan kuvaviitteen', () => {
		const db = kanta();
		expect(() => luoEhdotukset(db, [rivi()], { kuva: { polku: 'kuvat/x.jpg', sha256: '', tavuja: 1 } })).toThrow(
			/sha256/,
		);
		db.close();
	});

	it('tyhjä lista ei kirjoita mitään', () => {
		const db = kanta();
		expect(luoEhdotukset(db, [])).toEqual([]);
		expect(haeAvoimet(db)).toHaveLength(0);
		db.close();
	});
});

describe('§V37: ehdotus ei ole tapahtuma', () => {
	it('avoin ehdotus ei näy tapahtumataulussa millään suodattimella', () => {
		const db = kanta();
		luoEhdotukset(db, [rivi()], { kuva: KUVA });
		expect(db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
		db.close();
	});
});

describe('haku', () => {
	it('palauttaa avoimet aikajärjestyksessä ja päivättömän mukana', () => {
		const db = kanta();
		luoEhdotukset(db, [
			rivi({ otsikko: 'Myöhempi', alku: '2026-06-20T19:00' }),
			rivi({ otsikko: 'Päivätön', alku: null }),
			rivi({ otsikko: 'Aiempi', alku: '2026-06-01T19:00' }),
		]);
		expect(haeAvoimet(db).map((e) => e.otsikko)).toEqual(['Aiempi', 'Myöhempi', 'Päivätön']);
		db.close();
	});

	it('ratkaistu putoaa avoimista mutta säilyy ajon listalla', () => {
		const db = kanta();
		const ajo = luoAjo(db, 'kuva', KUVA);
		const [a, b] = luoEhdotukset(db, [rivi({ otsikko: 'A' }), rivi({ otsikko: 'B' })], { ajoId: ajo.id });
		merkitseHylatyksi(db, b.id);

		expect(haeAvoimet(db).map((e) => e.id)).toEqual([a.id]);
		expect(haeAjonEhdotukset(db, ajo.id).map((e) => e.id)).toEqual([a.id, b.id]);
		db.close();
	});
});

describe('elinkaari', () => {
	it('kuittaus sitoo ehdotuksen syntyneeseen tapahtumaan', () => {
		const db = kanta();
		const [e] = luoEhdotukset(db, [rivi()]);
		const tid = tapahtuma(db);

		const kuitattu = merkitseKuitatuksi(db, e.id, tid);
		expect(kuitattu.tila).toBe('kuitattu');
		expect(kuitattu.tapahtumaId).toBe(tid);
		expect(kuitattu.ratkaistu_at).not.toBeNull();
		db.close();
	});

	it('hylkäys säilyttää rivin ja sen mitä malli luki', () => {
		const db = kanta();
		const [e] = luoEhdotukset(db, [rivi({ otsikko: 'Väärin luettu', paikka: 'Kesäpuisto' })], {
			kysymykset: ['Minä vuonna?'],
		});

		const hylatty = merkitseHylatyksi(db, e.id);
		expect(hylatty.tila).toBe('hylatty');
		expect(hylatty.tapahtumaId).toBeNull();
		// Korjausmuisti: rivi on yhä luettavissa, ei poistettu.
		const yha = haeEhdotus(db, e.id)!;
		expect(yha.otsikko).toBe('Väärin luettu');
		expect(yha.paikka).toBe('Kesäpuisto');
		expect(yha.kysymykset).toEqual(['Minä vuonna?']);
		expect(db.prepare('SELECT COUNT(*) AS n FROM ehdotukset').get()).toEqual({ n: 1 });
		db.close();
	});

	it('kerran ratkaistua ei ratkaista uudelleen', () => {
		const db = kanta();
		const [e] = luoEhdotukset(db, [rivi()]);
		merkitseKuitatuksi(db, e.id, tapahtuma(db));
		expect(() => merkitseKuitatuksi(db, e.id, tapahtuma(db))).toThrow(/jo kuitattu/);
		expect(() => merkitseHylatyksi(db, e.id)).toThrow(/jo kuitattu/);
		db.close();
	});

	it('tuntematon id heittää eikä luo riviä hiljaa', () => {
		const db = kanta();
		expect(() => merkitseHylatyksi(db, 999)).toThrow(/ei ole/);
		db.close();
	});

	it('kelvoton tila ei mene kantaan (CHECK puree)', () => {
		const db = kanta();
		const [e] = luoEhdotukset(db, [rivi()]);
		expect(() => db.prepare("UPDATE ehdotukset SET tila = 'melkein' WHERE id = ?").run(e.id)).toThrow();
		db.close();
	});

	it('ehdotus säilyy vaikka ajo poistuisi (hylkäysmuisti ei roiku ajossa)', () => {
		const db = kanta();
		const ajo = luoAjo(db, 'kuva', KUVA);
		const [e] = luoEhdotukset(db, [rivi()], { ajoId: ajo.id, kuva: KUVA });
		db.prepare('DELETE FROM keskustelu WHERE ajo_id = ?').run(ajo.id);
		db.prepare('DELETE FROM ajot WHERE id = ?').run(ajo.id);

		const yha = haeEhdotus(db, e.id)!;
		expect(yha.ajoId).toBeNull();
		expect(yha.otsikko).toBe('Kesäteatteri');
		db.close();
	});
});
