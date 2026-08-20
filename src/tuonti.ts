// T23: tuonnin kirjoituspolku. Erillään adapterista (`src/gcal.ts` ei koske kantaan) ja
// skriptistä (`scripts/tuo-gcal.mjs` on vain ajuri), jotta tuonti on testattavissa ilman verkkoa.
import type { avaaKanta } from './kanta.ts';
import type { TuotuTapahtuma } from './gcal.ts';

type Kanta = ReturnType<typeof avaaKanta>;

/** Vanha kalenteri on tuonnin *lähde*; vienti (T25) menee eri kalenteriin ja eri backend-nimelle. */
export const BACKEND = 'gcal-vanha';

/**
 * Kirjoittaa yhden tuodun rivin. Palauttaa `'uusi'` tai `'ohitettu'` — ohitus tarkoittaa että
 * rivi on jo tuotu (idempotenssi), ei että se olisi virheellinen.
 *
 * Kirjoitus ei kulje putken koodiportin läpi, koska portti arvioi **mallin tulkintaa** (§V1) eikä
 * tässä ole tulkintaa: rivit ovat vanhan järjestelmän dataa sellaisenaan, ja siksi ne merkitään
 * `lahde='tuonti-gcal'`.
 */
export function tuoRivi(db: Kanta, t: TuotuTapahtuma, nyt: string = new Date().toISOString()): 'uusi' | 'ohitettu' {
	const jo = db
		.prepare('SELECT tapahtuma_id FROM kalenteri_synkka WHERE backend = ? AND ulkoinen_id = ?')
		.get(BACKEND, t.ulkoinenId);
	if (jo) return 'ohitettu';

	const kuvaus = t.loppuArvattu
		? `Toiston loppu ARVATTU tuonnissa (+12 kk, §B26) — Googlessa sarja oli ikuinen. Korjaa jos väärin.`
		: null;

	const id = Number(
		db
			.prepare(
				`INSERT INTO tapahtumat (otsikko, laji, alku, loppu, kuvaus, lahde,
				                          toisto_saanto, toisto_loppu_pvm, toisto_kerrat)
				 VALUES (?, ?, ?, ?, ?, 'tuonti-gcal', ?, ?, ?)`,
			)
			.run(t.otsikko, t.laji, t.alku, t.loppu, kuvaus, t.toistoSaanto, t.toistoLoppuPvm, t.toistoKerrat)
			.lastInsertRowid,
	);

	// `viety_at` on asetettu: rivi *on* vanhassa kalenterissa. Tämä ei tarkoita että se olisi
	// viety uuteen vientikalenteriin — se on eri backend (§V16 lukee vain omaa backendiään).
	db.prepare(
		'INSERT INTO kalenteri_synkka (tapahtuma_id, backend, ulkoinen_id, viety_at) VALUES (?, ?, ?, ?)',
	).run(id, BACKEND, t.ulkoinenId, nyt);

	return 'uusi';
}

