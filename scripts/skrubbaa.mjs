// Pseudonymisoi repon tekstitiedostot kartan mukaan (SPEC V4 §T39, kalenteri-julkaisu).
// Kartta luetaan repon ULKOPUOLELTA — tämä skripti ei sisällä yhtään oikeaa nimeä.
//   node scripts/skrubbaa.mjs            → kuivaharjoitus, listaa osumat
//   node scripts/skrubbaa.mjs --kirjoita → kirjoittaa muutokset
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const KARTTA = process.env.PSEUDONYYMIT ?? join(homedir(), '.secrets', 'kalenteri-pseudonyymit.json');
const KIRJOITA = process.argv.includes('--kirjoita');
const OHITA = new Set(['.git', 'node_modules', 'data', 'dist', '.playwright-mcp']);
const OHITA_TIEDOSTO = new Set(['package-lock.json']);

// Pisin ensin: lyhyempi muoto ei saa syödä pidemmän alkua (§C2).
const parit = JSON.parse(readFileSync(KARTTA, 'utf8')).parit
  .slice()
  .sort((a, b) => b[0].length - a[0].length)
  .map(([mista, mihin]) => {
    // Kirjaimista koostuva nimi tarvitsee sanarajan, mutta JS:n \b on ASCII —
    // 'Nelliä'-tyyppinen muoto päättyisi sen mielestä ei-sanamerkkiin. Siksi unicode-lookaround.
    const sanamainen = /^[\p{L}]+$/u.test(mista);
    const kuvio = sanamainen
      ? new RegExp(`(?<![\\p{L}\\p{N}_])${mista}(?![\\p{L}\\p{N}_])`, 'gu')
      : new RegExp(mista.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
    return { kuvio, mihin, mista };
  });

function* tiedostot(hakemisto) {
  for (const nimi of readdirSync(hakemisto)) {
    if (OHITA.has(nimi) || OHITA_TIEDOSTO.has(nimi)) continue;
    const polku = join(hakemisto, nimi);
    if (statSync(polku).isDirectory()) yield* tiedostot(polku);
    else yield polku;
  }
}

let muutettuja = 0;
const yhteensa = new Map();
for (const polku of tiedostot('.')) {
  let sisalto;
  try { sisalto = readFileSync(polku, 'utf8'); } catch { continue; }
  if (sisalto.includes('\u0000')) continue; // binääri
  let uusi = sisalto;
  for (const { kuvio, mihin, mista } of parit) {
    const osumat = uusi.match(kuvio);
    if (!osumat) continue;
    yhteensa.set(mista, (yhteensa.get(mista) ?? 0) + osumat.length);
    uusi = uusi.replace(kuvio, mihin);
  }
  if (uusi === sisalto) continue;
  muutettuja++;
  console.log(`${KIRJOITA ? 'kirjoitettu' : 'muuttuisi'}: ${polku}`);
  if (KIRJOITA) writeFileSync(polku, uusi);
}

console.log(`\n${muutettuja} tiedostoa, ${[...yhteensa.values()].reduce((a, b) => a + b, 0)} korvausta`);
for (const [mista, n] of [...yhteensa].sort((a, b) => b[1] - a[1])) console.log(`  ${n}\t${mista}`);
if (!KIRJOITA) console.log('\n(kuivaharjoitus — aja --kirjoita kun diff näyttää oikealta)');
