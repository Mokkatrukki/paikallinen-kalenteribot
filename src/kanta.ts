// Kannan ainoa avauspiste. HUOM: EI `src/db.ts` — se on Fluen varattu entry-moduuli
// (PersistenceAdapter, ks. `flue docs read guide/database`). Nimitörmäys kaatoi `flue run`in
// 2026-08-18. Mikään muu moduuli ei kutsu `DatabaseSync`ia — se on invariantti,
// ei tyylivalinta: yksi avauspiste on koko syy siihen että backend on vaihdettavissa.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MIGRAATIOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export const OLETUS_DB_POLKU = 'data/kalenteri.db';

export function dbPolku(): string {
	return process.env.KALENTERI_DB_PATH ?? OLETUS_DB_POLKU;
}

/**
 * Avaa kannan ja ajaa puuttuvat migraatiot. Sovellus ei koskaan käynnisty vanhaa skeemaa vasten.
 */
export function avaaKanta(polku: string = dbPolku()): DatabaseSync {
	const muistissa = polku === ':memory:' || polku.startsWith('file:');
	if (!muistissa) mkdirSync(dirname(resolve(polku)), { recursive: true });

	const db = new DatabaseSync(polku);
	// Vieraat avaimet ovat SQLitessä oletuksena POIS: ilman tätä viittaukset näyttävät
	// toimivan ja rikkoutuvat hiljaa.
	db.exec('PRAGMA foreign_keys = ON');
	db.exec('PRAGMA busy_timeout = 5000');
	if (!muistissa) db.exec('PRAGMA journal_mode = WAL');

	ajaMigraatiot(db);
	return db;
}

type Migraatio = { versio: number; nimi: string; sql: string };

function lueMigraatiot(): Migraatio[] {
	return readdirSync(MIGRAATIOT)
		.filter((n) => n.endsWith('.sql'))
		.map((nimi) => {
			const versio = Number.parseInt(nimi.slice(0, nimi.indexOf('-')), 10);
			if (!Number.isFinite(versio)) throw new Error(`Migraation nimi ei ala numerolla: ${nimi}`);
			return { versio, nimi, sql: readFileSync(join(MIGRAATIOT, nimi), 'utf8') };
		})
		.sort((a, b) => a.versio - b.versio);
}

/**
 * Ajaa puuttuvat migraatiot nousevassa järjestyksessä, kukin omassa transaktiossaan.
 * Idempotentti: toinen ajo ei muuta mitään eikä heitä.
 */
export function ajaMigraatiot(db: DatabaseSync): number[] {
	db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
		versio INTEGER PRIMARY KEY,
		nimi TEXT NOT NULL,
		ajettu_at TEXT NOT NULL DEFAULT (datetime('now'))
	)`);

	const ajetut = new Set(
		db.prepare('SELECT versio FROM schema_migrations').all().map((r) => Number(r.versio)),
	);
	const uudet: number[] = [];

	for (const m of lueMigraatiot()) {
		if (ajetut.has(m.versio)) continue;
		// `BEGIN IMMEDIATE` eikä `BEGIN`: kirjoituslukko otetaan heti, jolloin toinen samaan
		// aikaan käynnistyvä prosessi odottaa (`busy_timeout`) sen sijaan että ajaisi saman
		// migraation rinnakkain. Mitattu tuotannossa 2026-08-19: sivu ja ICS-feed käynnistyivät
		// samalla sekunnilla, molemmat lukivat "ei vielä ajettu", ja jälkimmäinen kaatui
		// virheeseen `UNIQUE constraint failed: schema_migrations.versio`.
		db.exec('BEGIN IMMEDIATE');
		try {
			// Lukon takana tilanne voi olla toinen kuin sitä odotettaessa: toinen prosessi ehti
			// ajaa tämän migraation. Silloin ei ole mitään tehtävää — ei virhettä.
			const jo = db.prepare('SELECT 1 FROM schema_migrations WHERE versio = ?').get(m.versio);
			if (jo) {
				db.exec('COMMIT');
				ajetut.add(m.versio);
				continue;
			}
			db.exec(m.sql);
			db.prepare('INSERT INTO schema_migrations (versio, nimi) VALUES (?, ?)').run(m.versio, m.nimi);
			db.exec('COMMIT');
		} catch (e) {
			db.exec('ROLLBACK');
			throw new Error(`Migraatio ${m.nimi} epäonnistui: ${(e as Error).message}`, { cause: e });
		}
		uudet.push(m.versio);
	}
	return uudet;
}
