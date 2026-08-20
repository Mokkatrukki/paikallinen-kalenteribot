// §V23:n koneellinen tarkistus: ∀ nielty virhe kirjaa lokirivin.
//
// Tämä on tarkoituksella *skripti* eikä silmämääräinen grep: "jokaisessa catch-haarassa on joko
// throw tai lokikutsu" on tarkistettavissa vain jos haaran sisältö luetaan sulkuparia myöten.
// Pelkkä `grep -n catch` kertoo missä haara alkaa, ei mitä siellä tapahtuu.
//
// Poikkeus merkitään haaraan kommentilla `V23-poikkeus:` ja perusteluineen. Merkitty poikkeus on
// näkyvä päätös; merkitsemätön tyhjä blokki on se vika jota tämä etsii.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const JUURI = new URL('../src', import.meta.url).pathname;
const LOKIKUTSU = /\b(nielty|virhe|varoitus|info|debug|loki)\s*\(/;
const POIKKEUS = /V23-poikkeus/;

function tiedostot(hakemisto) {
	return readdirSync(hakemisto).flatMap((n) => {
		const polku = join(hakemisto, n);
		if (statSync(polku).isDirectory()) return tiedostot(polku);
		return polku.endsWith('.ts') ? [polku] : [];
	});
}

/** `catch (...) { ... }` -haaran runko sulkuparia myöten. */
function haarat(lahde) {
	const tulos = [];
	const re = /\bcatch\b\s*(\([^)]*\))?\s*\{/g;
	let m;
	while ((m = re.exec(lahde)) !== null) {
		let syvyys = 1;
		let i = re.lastIndex;
		while (i < lahde.length && syvyys > 0) {
			if (lahde[i] === '{') syvyys++;
			else if (lahde[i] === '}') syvyys--;
			i++;
		}
		tulos.push({ alku: m.index, runko: lahde.slice(re.lastIndex, i - 1) });
	}
	return tulos;
}

const rikkeet = [];
for (const polku of tiedostot(JUURI)) {
	// `src/loki.ts` on lokin oma toteutus: sen sisällä oleva catch ei voi kutsua itseään.
	if (polku.endsWith('/loki.ts')) continue;
	const lahde = readFileSync(polku, 'utf8');
	for (const { alku, runko } of haarat(lahde)) {
		if (/\bthrow\b/.test(runko) || LOKIKUTSU.test(runko) || POIKKEUS.test(runko)) continue;
		const rivi = lahde.slice(0, alku).split('\n').length;
		rikkeet.push(`${polku.replace(`${JUURI}/`, 'src/')}:${rivi}  ${runko.trim().split('\n')[0] || '(tyhjä)'}`);
	}
}

if (rikkeet.length) {
	console.error(`§V23 rikki: ${rikkeet.length} catch-haaraa nielee virheen ilman lokiriviä\n`);
	for (const r of rikkeet) console.error(`  ${r}`);
	process.exit(1);
}
console.log('§V23 ok: jokainen catch-haara heittää, kirjaa lokiin tai on merkitty poikkeus.');
