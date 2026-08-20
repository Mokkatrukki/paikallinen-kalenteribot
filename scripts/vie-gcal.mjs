/**
 * T25: ajaa vientijonon kanta → Google-kalenteri.
 *
 * Idempotentti: sama ajo kahdesti ei tuplaa mitään (`kalenteri_synkka`). Virheet eivät kaada
 * ajoa vaan jäävät riveille ja tulostuvat lopuksi (§V16).
 *
 *   GOOGLE_SA_KEY_PATH=~/.secrets/kalenteri-gcal-sa.json \
 *   GOOGLE_TARGET_CALENDAR_ID=…@group.calendar.google.com \
 *   node --experimental-strip-types scripts/vie-gcal.mjs [--dry]
 */
import { avaaKanta } from '../src/kanta.ts';
import { haeVientiin } from '../src/ics.ts';
import { gcalBackend } from '../src/gcal.ts';
import { jonossa, vieKalenteriin } from '../src/vienti.ts';

if (import.meta.url === `file://${process.argv[1]}`) {
	const db = avaaKanta();

	if (process.argv.includes('--dry')) {
		const kaikki = haeVientiin(db);
		console.log(`Kannassa ${kaikki.length} tapahtumaa, jonossa/virheessä ${jonossa(db).length} (KUIVA AJO)`);
		for (const r of jonossa(db)) console.log(`  ${r.alku}  ${r.otsikko}${r.virhe ? `  ⚠ ${r.virhe}` : ''}`);
		process.exit(0);
	}

	const tulos = await vieKalenteriin(db, gcalBackend());
	console.log(`luotu ${tulos.luotu}, päivitetty ${tulos.paivitetty}, ohitettu ${tulos.ohitettu}`);
	for (const v of tulos.virheet) console.log(`  ⚠ tapahtuma ${v.tapahtumaId}: ${v.viesti}`);
	console.log(`jonossa vientiajon jälkeen: ${jonossa(db).length}`);
}
