// Pseudonymisoi repon tekstitiedostot kartan mukaan (SPEC V4 §T39, kalenteri-julkaisu).
// Kartta luetaan repon ULKOPUOLELTA — tämä skripti ei sisällä yhtään oikeaa nimeä.
//   node scripts/skrubbaa.mjs            → kuivaharjoitus, listaa osumat
//   node scripts/skrubbaa.mjs --kirjoita → kirjoittaa muutokset
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { lataaKartta, parit as korvausparit, skrubbaa } from './lib/pseudonyymit.mjs';

const KIRJOITA = process.argv.includes('--kirjoita');
const OHITA = new Set(['.git', 'node_modules', 'data', 'dist', '.playwright-mcp']);
const OHITA_TIEDOSTO = new Set(['package-lock.json']);

// Korvauslogiikka ja kartan lataus asuvat `lib/pseudonyymit.mjs`:ssä — sama toteutus jota
// kannasta kirjoittavat skriptit käyttävät (§V33).
const parit = korvausparit(lataaKartta());

function* tiedostot(hakemisto) {
  for (const nimi of readdirSync(hakemisto)) {
    if (OHITA.has(nimi) || OHITA_TIEDOSTO.has(nimi)) continue;
    const polku = join(hakemisto, nimi);
    if (statSync(polku).isDirectory()) yield* tiedostot(polku);
    else yield polku;
  }
}

/**
 * Gitignoratut tiedostot jätetään koskematta (SPEC V7 §B78). Skrubberi suojaa julkaisurajaa, ja
 * ignoretussa tiedostossa ei ole rajaa suojattavana — git ei voi julkaista sitä. Kirjoitus sinne
 * ei ole hyödytön vaan **rikkova**: `.env`:n `LLAMA_URL`, `ISOMANKELI_MAC` ja `WOL_BROADCAST`
 * korvautuisivat pseudonyymeillä, jolloin mikään ajo ei enää tavoita Gemmaa. Kysytään gitiltä,
 * ei ylläpidetä omaa listaa — sääntö kattaa myös tulevat ignoretut tiedostot.
 */
function ignoroidut(polut) {
  if (polut.length === 0) return new Set();
  try {
    const ulos = execSync('git check-ignore --stdin', {
      input: polut.join('\n'),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    return new Set(ulos.split('\n').filter(Boolean));
  } catch (e) {
    // exit 1 = ei yhtään ignoroitua; se ei ole virhe.
    return new Set((e.stdout ?? '').split('\n').filter(Boolean));
  }
}

let muutettuja = 0;
const yhteensa = new Map();
const kaikki = [...tiedostot('.')];
const ohitetut = ignoroidut(kaikki.map((p) => p.replace(/^\.\//, '')));
for (const polku of kaikki) {
  if (ohitetut.has(polku.replace(/^\.\//, ''))) continue;
  let sisalto;
  try { sisalto = readFileSync(polku, 'utf8'); } catch { continue; }
  if (sisalto.includes('\u0000')) continue; // binääri
  const { teksti: uusi, osumat } = skrubbaa(sisalto, parit);
  for (const [mista, n] of osumat) yhteensa.set(mista, (yhteensa.get(mista) ?? 0) + n);
  if (uusi === sisalto) continue;
  muutettuja++;
  console.log(`${KIRJOITA ? 'kirjoitettu' : 'muuttuisi'}: ${polku}`);
  if (KIRJOITA) writeFileSync(polku, uusi);
}

console.log(`\n${muutettuja} tiedostoa, ${[...yhteensa.values()].reduce((a, b) => a + b, 0)} korvausta`);
for (const [mista, n] of [...yhteensa].sort((a, b) => b[1] - a[1])) console.log(`  ${n}\t${mista}`);
if (!KIRJOITA) console.log('\n(kuivaharjoitus — aja --kirjoita kun diff näyttää oikealta)');
