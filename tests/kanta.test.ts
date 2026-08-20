import { afterEach, describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { avaaKanta, ajaMigraatiot, dbPolku, OLETUS_DB_POLKU } from '../src/kanta.ts';

const roskat: string[] = [];
function tmpKanta(): string {
	const dir = mkdtempSync(join(tmpdir(), 'kalenteri-test-'));
	roskat.push(dir);
	return join(dir, 'testi.db');
}

afterEach(() => {
	while (roskat.length) rmSync(roskat.pop()!, { recursive: true, force: true });
});

const ODOTETUT_TAULUT = [
	'henkilot',
	'henkilo_aliakset',
	'henkilo_piirteet',
	'paikat',
	'paikka_aliakset',
	'syotteet',
	'gemma_kutsut',
	'tapahtumat',
	'tapahtuma_henkilot',
	'korjaukset',
	'ajot',
	'keskustelu',
	'loki',
	'schema_migrations',
];

function skeema(db: ReturnType<typeof avaaKanta>) {
	return db
		.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name")
		.all();
}

describe('skeema syntyy tyhjästä', () => {
	it('luo kaikki V1:n taulut', () => {
		const db = avaaKanta(':memory:');
		const taulut = db
			.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
			.all()
			.map((r) => String(r.name));
		for (const t of ODOTETUT_TAULUT) expect(taulut).toContain(t);
		db.close();
	});

	it('kirjaa ajetun migraation schema_migrationsiin', () => {
		const db = avaaKanta(':memory:');
		const rivit = db.prepare('SELECT versio, nimi FROM schema_migrations ORDER BY versio').all();
		expect(rivit.length).toBeGreaterThan(0);
		expect(Number(rivit[0]!.versio)).toBe(1);
		db.close();
	});
});

describe('migraatio on idempotentti', () => {
	it('toinen ajo ei muuta skeemaa eikä heitä', () => {
		const db = avaaKanta(':memory:');
		const ennen = skeema(db);
		const uudet = ajaMigraatiot(db);
		expect(uudet).toEqual([]); // ei mitään ajettavaa toisella kierroksella
		expect(skeema(db)).toEqual(ennen);
		db.close();
	});

	it('tiedostokanta kestää uudelleenavauksen datan kanssa', () => {
		const polku = tmpKanta();
		const a = avaaKanta(polku);
		a.prepare("INSERT INTO henkilot (nimi, rooli) VALUES ('Nelli', 'lapsi')").run();
		a.close();

		const migraatioita = Number(
			(avaaKanta(polku) as ReturnType<typeof avaaKanta>).prepare('SELECT COUNT(*) c FROM schema_migrations').get()!.c,
		);

		const b = avaaKanta(polku); // ajaa migraatiot uudestaan
		expect(b.prepare('SELECT COUNT(*) c FROM henkilot').get()!.c).toBe(1);
		// Määrä ei muutu — luku ei ole vakio, koska migraatioita tulee lisää (esim. 002-toistuvat).
		expect(b.prepare('SELECT COUNT(*) c FROM schema_migrations').get()!.c).toBe(migraatioita);
		b.close();
	});
});

describe('isolaatio', () => {
	it('vitest ohjaa oletuspolun pois prod-kannasta', () => {
		expect(process.env.KALENTERI_DB_PATH).toBe(':memory:');
		expect(dbPolku()).toBe(':memory:');
		expect(dbPolku()).not.toBe(OLETUS_DB_POLKU);
	});

	it('testiajo ei luo eikä koske prod-kantaan', () => {
		// Kanta on olemassa heti kun sovellusta on kerran ajettu (esim. T23:n tuonti), joten
		// pelkkä `existsSync === false` mittasi vain sitä ettei kukaan ole vielä käyttänyt appia.
		// Oikea invariantti on että testiajo ei **muuta** prod-kantaa: ei luo eikä kirjoita.
		const ennen = existsSync(OLETUS_DB_POLKU) ? statSync(OLETUS_DB_POLKU).mtimeMs : null;
		avaaKanta().close();
		const jalkeen = existsSync(OLETUS_DB_POLKU) ? statSync(OLETUS_DB_POLKU).mtimeMs : null;
		expect(jalkeen).toBe(ennen);
	});
});

describe('vieraat avaimet purevat', () => {
	it('alias olemattomalle henkilölle heittää', () => {
		const db = avaaKanta(':memory:');
		expect(() =>
			db
				.prepare('INSERT INTO henkilo_aliakset (henkilo_id, alias, alias_norm) VALUES (?, ?, ?)')
				.run(9999, 'Nellillä', 'nellillä'),
		).toThrow();
		db.close();
	});

	it('henkilön poisto siivoaa aliakset (CASCADE)', () => {
		const db = avaaKanta(':memory:');
		const { lastInsertRowid: id } = db
			.prepare('INSERT INTO henkilot (nimi, rooli) VALUES (?, ?)')
			.run('Eero', 'lapsi');
		db.prepare('INSERT INTO henkilo_aliakset (henkilo_id, alias, alias_norm) VALUES (?, ?, ?)').run(
			id,
			'Eerolle',
			'eerolle',
		);
		db.prepare('DELETE FROM henkilot WHERE id = ?').run(id);
		expect(db.prepare('SELECT COUNT(*) c FROM henkilo_aliakset').get()!.c).toBe(0);
		db.close();
	});
});

// Vanhan botin rakenteellinen bugi: aliakset ja kontekstisanat samassa taulussa
// UNIQUE(alias)-rajoitteella → "päiväkoti" saattoi kuulua vain yhdelle henkilölle,
// ja Nelli jäi tunnistumatta (0 tapahtumaa 54:stä). Ks. SPEC §R13.
describe('piirre rajaa, ei tunnista', () => {
	it('sama piirrearvo voi kuulua usealle henkilölle', () => {
		const db = avaaKanta(':memory:');
		const lisaa = db.prepare('INSERT INTO henkilot (nimi, rooli) VALUES (?, ?)');
		const aatos = lisaa.run('Aatos', 'lapsi').lastInsertRowid;
		const nelli = lisaa.run('Nelli', 'lapsi').lastInsertRowid;
		const piirre = db.prepare(
			'INSERT INTO henkilo_piirteet (henkilo_id, laji, arvo, arvo_norm) VALUES (?, ?, ?, ?)',
		);
		piirre.run(aatos, 'paivakoti', 'Päiväkoti', 'paivakoti');
		piirre.run(nelli, 'paivakoti', 'Päiväkoti', 'paivakoti');
		piirre.run(aatos, 'ryhma', 'kuuset', 'kuuset');
		piirre.run(nelli, 'ryhma', 'vaahterat', 'vaahterat');

		const ehdokkaat = db
			.prepare(
				'SELECT h.nimi FROM henkilo_piirteet p JOIN henkilot h ON h.id = p.henkilo_id WHERE p.arvo_norm = ? ORDER BY h.nimi',
			)
			.all('paivakoti')
			.map((r) => String(r.nimi));
		expect(ehdokkaat).toEqual(['Aatos', 'Nelli']); // rajaus kahteen, ei arvausta yhdestä

		const ryhma = db
			.prepare(
				'SELECT h.nimi FROM henkilo_piirteet p JOIN henkilot h ON h.id = p.henkilo_id WHERE p.arvo_norm = ?',
			)
			.all('vaahterat')
			.map((r) => String(r.nimi));
		expect(ryhma).toEqual(['Nelli']);
		db.close();
	});

	it('henkilölle ei synny samaa piirrettä kahdesti', () => {
		const db = avaaKanta(':memory:');
		const id = db.prepare('INSERT INTO henkilot (nimi, rooli) VALUES (?, ?)').run('Eero', 'lapsi')
			.lastInsertRowid;
		const piirre = db.prepare(
			'INSERT INTO henkilo_piirteet (henkilo_id, laji, arvo, arvo_norm) VALUES (?, ?, ?, ?)',
		);
		piirre.run(id, 'koulu', 'Havukallion koulu', 'kuivasjarven koulu');
		expect(() => piirre.run(id, 'koulu', 'Havukallion koulu', 'kuivasjarven koulu')).toThrow();
		// mutta kaksi harrastusta samalle henkilölle on sallittua (vanhassa ei ollut sarakkeita)
		piirre.run(id, 'harrastus', 'Niittypuisto', 'niittypuisto');
		piirre.run(id, 'harrastus', 'Lehtomäen koulun kenttä', 'lehtomäen koulun kentta');
		expect(db.prepare("SELECT COUNT(*) c FROM henkilo_piirteet WHERE laji='harrastus'").get()!.c).toBe(2);
		db.close();
	});
});

describe('invariantti: yksi avauspiste', () => {
	it('DatabaseSync esiintyy vain src/kanta.ts:ssä', () => {
		const osumat = execSync('grep -rl "DatabaseSync" src/ || true', { encoding: 'utf8' })
			.split('\n')
			.filter(Boolean);
		expect(osumat).toEqual(["src/kanta.ts"]);
	});
});

describe('kalenteri_synkka (T22)', () => {
	/** Tapahtuma + synkkarivi yhdelle backendille. Palauttaa tapahtuman id:n. */
	function tapahtumaJaSynkka(db: ReturnType<typeof avaaKanta>, otsikko: string, ulkoinen: string | null) {
		const id = Number(
			db
				.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES (?, 'ajallinen', ?)")
				.run(otsikko, '2026-09-09T08:15').lastInsertRowid,
		);
		db.prepare(
			'INSERT INTO kalenteri_synkka (tapahtuma_id, backend, ulkoinen_id) VALUES (?, ?, ?)',
		).run(id, 'gcal', ulkoinen);
		return id;
	}

	it('synkkarivi katoaa tapahtuman mukana', () => {
		const db = avaaKanta(':memory:');
		const id = tapahtumaJaSynkka(db, 'Neuvola', 'abc123');
		db.prepare('DELETE FROM tapahtumat WHERE id = ?').run(id);
		expect(db.prepare('SELECT COUNT(*) c FROM kalenteri_synkka').get()!.c).toBe(0);
		db.close();
	});

	it('sama ulkoinen id ei voi osoittaa kahteen tapahtumaan', () => {
		// Tämä on tuonnin idempotenssiavain (T23): ilman sitä toinen tuontiajo tekisi kaksoiskappaleet.
		const db = avaaKanta(':memory:');
		tapahtumaJaSynkka(db, 'Neuvola', 'abc123');
		expect(() => tapahtumaJaSynkka(db, 'Neuvola', 'abc123')).toThrow();
		db.close();
	});

	it('viemättömiä (ulkoinen_id NULL) saa olla monta — vain jono, ei törmäys', () => {
		const db = avaaKanta(':memory:');
		tapahtumaJaSynkka(db, 'Hiihto', null);
		tapahtumaJaSynkka(db, 'Uinti', null);
		expect(
			db.prepare('SELECT COUNT(*) c FROM kalenteri_synkka WHERE viety_at IS NULL').get()!.c,
		).toBe(2);
		db.close();
	});

	it('sama tapahtuma saa rivin per backend, mutta ei kahta samalle backendille', () => {
		const db = avaaKanta(':memory:');
		const id = tapahtumaJaSynkka(db, 'Tanssi', 'g1');
		const lisaa = db.prepare(
			'INSERT INTO kalenteri_synkka (tapahtuma_id, backend, ulkoinen_id) VALUES (?, ?, ?)',
		);
		lisaa.run(id, 'apple', 'a1'); // rinnakkainen backend on koko taulun olemassaolon syy
		expect(() => lisaa.run(id, 'gcal', 'g2')).toThrow();
		db.close();
	});

	it('tapahtuman lahde erottaa tuodun mallin tuottamasta', () => {
		const db = avaaKanta(':memory:');
		db.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES ('Neuvola', 'ajallinen', ?)").run(
			'2026-09-09T08:15',
		);
		db.prepare(
			"INSERT INTO tapahtumat (otsikko, laji, alku, lahde) VALUES ('Hiihto', 'koko_paiva', ?, 'tuonti-gcal')",
		).run('2026-02-27');
		expect(db.prepare('SELECT lahde FROM tapahtumat ORDER BY id').all().map((r) => r.lahde)).toEqual([
			'agentti',
			'tuonti-gcal',
		]);
		expect(() =>
			db
				.prepare("INSERT INTO tapahtumat (otsikko, laji, alku, lahde) VALUES ('X','ajallinen',?,'pilvestä')")
				.run('2026-02-27'),
		).toThrow();
		db.close();
	});
});

describe('rinnakkainen käynnistys', () => {
	it('kaksi prosessia samaan kantaan yhtä aikaa ei kaada kumpaakaan', () => {
		// Mitattu tuotannossa 2026-08-19: sivu ja ICS-feed käynnistyivät samalla sekunnilla,
		// molemmat lukivat "migraatiota ei ole ajettu", ja jälkimmäinen kaatui virheeseen
		// `UNIQUE constraint failed: schema_migrations.versio`. Restart=always toipui, mutta
		// kaatuminen käynnistyksessä ei ole hyväksyttävä lopputila.
		const polku = tmpKanta();
		const a = avaaKanta(polku);
		// Toinen prosessi avaa saman tiedostokannan: sen migraatiot on jo ajettu, mutta koodin
		// pitää kestää myös se että sama versio yritetään kirjata kahdesti.
		const b = avaaKanta(polku);
		expect(() => ajaMigraatiot(b)).not.toThrow();
		expect(ajaMigraatiot(b)).toEqual([]);

		// Sama tilanne käsin: rivi kirjattiin lukon takana toisen prosessin toimesta.
		const versiot = b.prepare('SELECT COUNT(*) c FROM schema_migrations').get()!.c;
		expect(ajaMigraatiot(a)).toEqual([]);
		expect(b.prepare('SELECT COUNT(*) c FROM schema_migrations').get()!.c).toBe(versiot);
		a.close();
		b.close();
	});

	it('tyhjä kanta kestää kaksi rinnakkaista avausta ilman virhettä', () => {
		const polku = tmpKanta();
		// Molemmat avaukset ajavat migraatiot; jälkimmäinen ei saa heittää eikä tuplata rivejä.
		const a = avaaKanta(polku);
		const b = avaaKanta(polku);
		const rivit = b.prepare('SELECT versio, COUNT(*) c FROM schema_migrations GROUP BY versio HAVING c > 1').all();
		expect(rivit).toEqual([]);
		a.close();
		b.close();
	});
});

describe('migraatio 008: perhetiedon kirjaaja (T35)', () => {
	/** Sarakkeen olemassaolo ja oletusarvo yhdessä taulussa. */
	function kirjaajaSarake(db: ReturnType<typeof avaaKanta>, taulu: string) {
		return (db.prepare(`PRAGMA table_info(${taulu})`).all() as { name: string }[]).find(
			(s) => s.name === 'kirjaaja',
		);
	}

	it('kirjaaja on kaikissa viidessä perhetaulussa ja oletus on siemen', () => {
		const db = avaaKanta(':memory:');
		for (const taulu of [
			'henkilot',
			'henkilo_piirteet',
			'henkilo_aliakset',
			'paikat',
			'paikka_aliakset',
		]) {
			expect(kirjaajaSarake(db, taulu), taulu).toBeDefined();
		}
		db.prepare("INSERT INTO henkilot (nimi, rooli) VALUES ('Nelli', 'lapsi')").run();
		expect(db.prepare('SELECT kirjaaja FROM henkilot').get()!.kirjaaja).toBe('siemen');
		db.close();
	});

	it('CHECK torjuu tuntemattoman kirjaajan', () => {
		const db = avaaKanta(':memory:');
		expect(() =>
			db.prepare("INSERT INTO henkilot (nimi, rooli, kirjaaja) VALUES ('X', 'lapsi', 'joku')").run(),
		).toThrow();
		for (const k of ['siemen', 'kasin', 'agentti']) {
			db.prepare('INSERT INTO henkilot (nimi, rooli, kirjaaja) VALUES (?, ?, ?)').run(k, 'lapsi', k);
		}
		expect(db.prepare('SELECT COUNT(*) c FROM henkilot').get()!.c).toBe(3);
		db.close();
	});

	it('paikalla on aktiivinen-lippu kuten henkilöllä (pehmeä poisto)', () => {
		const db = avaaKanta(':memory:');
		db.prepare("INSERT INTO paikat (nimi) VALUES ('Neuvola')").run();
		expect(db.prepare('SELECT aktiivinen FROM paikat').get()!.aktiivinen).toBe(1);
		db.close();
	});

	it('backfill merkitsee vanhat tarkennus/korjaus-rivit agentiksi, siemenen ei', () => {
		// Simuloi 008:aa edeltävä kanta: pudota sen lisäämät sarakkeet ja merkintä
		// schema_migrationsista, kirjoita vanhan muotoista dataa ja aja migraatio uudelleen.
		const db = avaaKanta(':memory:');
		for (const taulu of [
			'henkilot',
			'henkilo_piirteet',
			'henkilo_aliakset',
			'paikat',
			'paikka_aliakset',
		]) {
			db.exec(`ALTER TABLE ${taulu} DROP COLUMN kirjaaja`);
		}
		db.exec('ALTER TABLE paikat DROP COLUMN aktiivinen');
		db.prepare('DELETE FROM schema_migrations WHERE versio = 8').run();

		const id = Number(
			db.prepare("INSERT INTO henkilot (nimi, rooli) VALUES ('Nelli', 'lapsi')").run()
				.lastInsertRowid,
		);
		db.prepare(
			"INSERT INTO henkilo_piirteet (henkilo_id, laji, arvo, arvo_norm, lahde) VALUES (?, 'paivakoti', 'Talvikki', 'talvikki', 'siemen')",
		).run(id);
		db.prepare(
			"INSERT INTO henkilo_piirteet (henkilo_id, laji, arvo, arvo_norm, lahde) VALUES (?, 'harrastus', 'Jalkapallo', 'jalkapallo', 'tarkennus')",
		).run(id);
		db.prepare(
			"INSERT INTO henkilo_aliakset (henkilo_id, alias, alias_norm, lahde) VALUES (?, 'Nelli', 'nelli', 'korjaus')",
		).run(id);

		expect(ajaMigraatiot(db)).toEqual([8]);

		const rivit = db
			.prepare('SELECT lahde, kirjaaja FROM henkilo_piirteet ORDER BY id')
			.all() as { lahde: string; kirjaaja: string }[];
		expect(rivit).toEqual([
			{ lahde: 'siemen', kirjaaja: 'siemen' },
			{ lahde: 'tarkennus', kirjaaja: 'agentti' },
		]);
		expect(db.prepare('SELECT kirjaaja FROM henkilo_aliakset').get()!.kirjaaja).toBe('agentti');
		db.close();
	});
});
