// Vie mittaustuloksen scratchpadista repoon pseudonymisoituna (SPEC V7 §B80).
//
// Mittaus ajetaan prod-kannan kopiota vasten, joten tulostiedostot sisältävät oikeat nimet ja
// kolmannen osapuolen tunnisteet. Ilman tätä ne jäävät scratchpadiin ja mittaus jää puolikkaaksi:
// luku on raportissa mutta jälki ei ole repossa.
//
//   node scripts/vie-mittaus.mjs <lahde> <docs/mittaukset/nimi.json>
//
// Kieltäytyy kirjoittamasta jos yksikin kartan vartalo jää jäljelle (§V33) — sama sääntö kuin
// `scripts/poimi-vanha-kanta.mjs`:ssä.
import { readFileSync, writeFileSync } from 'node:fs';
import { lataaKartta, parit, skrubbaa, jaannokset } from './lib/pseudonyymit.mjs';

const [lahde, kohde] = process.argv.slice(2);
if (!lahde || !kohde) {
	console.error('käyttö: node scripts/vie-mittaus.mjs <lahde> <kohde>');
	process.exit(2);
}

const kartta = lataaKartta();
const { teksti, osumat } = skrubbaa(readFileSync(lahde, 'utf8'), parit(kartta));

const jaa = jaannokset(teksti, kartta);
if (jaa.length) {
	console.error(`Vartaloita jäi jäljelle: ${jaa.join(', ')} — kirjoitus estetty (§V33).`);
	console.error('Lisää puuttuvat parit ~/.secrets/kalenteri-pseudonyymit.json:iin ja aja uudelleen.');
	process.exit(1);
}

writeFileSync(kohde, teksti);
const n = [...osumat.values()].reduce((a, b) => a + b, 0);
console.log(`${kohde} ← ${lahde}: ${n} korvausta, ${osumat.size} eri vartaloa, jäännöksiä 0`);
console.log('Muista lukea tulos silmin: kartta ei tunnista sitä mitä se ei tiedä (osoitteet,');
console.log('puhelinnumerot, ryhmätunnukset) — ne jäävät ihmisen vastuulle.');
