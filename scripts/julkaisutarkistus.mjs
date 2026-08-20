// Julkaisuportti (SPEC V4 §T41, §V27–V29): estää oikean nimen, osoitteen tai avaimen
// päätymisen julkiseen repoon. Exit 1 = älä commitoi.
//
//   node scripts/julkaisutarkistus.mjs           → skannaa työpuun
//   node scripts/julkaisutarkistus.mjs --staged  → skannaa vain `git add`atun sisällön
//
// Hakusanat luetaan repon ULKOPUOLELTA (~/.secrets/kalenteri-pseudonyymit.json). Tämä tiedosto
// ei siis itse sisällä yhtään oikeaa nimeä — muuten portti olisi itse vuoto.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir } from 'node:os';

const KARTTA = process.env.PSEUDONYYMIT ?? join(homedir(), '.secrets', 'kalenteri-pseudonyymit.json');
const STAGED = process.argv.includes('--staged');
const OHITA = new Set(['.git', 'node_modules', 'data', 'dist', '.playwright-mcp']);
const OHITA_TIEDOSTO = new Set(['package-lock.json']);

if (!existsSync(KARTTA)) {
	console.error(`Karttaa ei löydy: ${KARTTA}\nIlman sitä skanneri ei tiedä mitä etsiä — se ei ole vihreä vaan sokea.`);
	process.exit(2);
}
const kartta = JSON.parse(readFileSync(KARTTA, 'utf8'));

/** Kartan vartalot: perheen ja paikkojen oikeat nimet kaikkine taivutuksineen. */
const vartalot = (kartta.vartalot_skannerille ?? []).map((v) => ({
	nimi: 'nimi tai osoite kartasta',
	// Sanaraja pakollinen: paljas osajono-osuma poimii suomen sanoja sattumalta ('tools'
	// sisältää seuran nimen) ja hukuttaa oikeat löydöt kohinaan. Unicode-lookaround, koska
	// JS:n \b on ASCII eikä tunnista ä:tä sanamerkiksi.
	kuvio: /^[\p{L}]+$/u.test(v)
		? new RegExp(`(?<![\\p{L}\\p{N}_])${v}(?![\\p{L}\\p{N}_])`, 'giu')
		: new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'),
	// Skanneri ei tulosta osumaa sellaisenaan: raportti menisi lokiin ja CI-outputtiin.
	peita: true,
}));

/** Muotoon perustuvat säännöt: nämä pätevät vaikka kartta olisi vajaa. */
const saannot = [
	{ nimi: 'sähköpostiosoite', kuvio: /[a-zA-Z0-9._%+-]+@(?!example\.com|group\.calendar\.google\.com)[a-zA-Z0-9.-]+\.[a-z]{2,}/g },
	{ nimi: 'Google-kalenterin ID', kuvio: /[0-9a-f]{32,}@group\.calendar\.google\.com/g },
	{ nimi: 'yksityinen IP-osoite', kuvio: /\b(?:192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/g },
	{ nimi: 'MAC-osoite', kuvio: /\b(?!aa:bb:cc)[0-9a-f]{2}(?::[0-9a-f]{2}){5}\b/gi },
	{ nimi: 'yksityinen kotihakemisto', kuvio: /\/home\/(?!kayttaja\b)[a-z0-9_-]+/g },
	{ nimi: 'avainmateriaali', kuvio: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
	{ nimi: 'JSON-avaimen kenttä', kuvio: /"private_key"\s*:/g },
];

function* tiedostot(hakemisto) {
	for (const nimi of readdirSync(hakemisto)) {
		if (OHITA.has(nimi) || OHITA_TIEDOSTO.has(nimi)) continue;
		const polku = join(hakemisto, nimi);
		if (statSync(polku).isDirectory()) yield* tiedostot(polku);
		else yield polku;
	}
}

function skannattavat() {
	if (!STAGED) return [...tiedostot('.')].map((p) => [p, lueTeksti(p)]);
	const nimet = execSync('git diff --cached --name-only --diff-filter=ACMR', { encoding: 'utf8' })
		.split('\n')
		.filter(Boolean)
		.filter((n) => !OHITA_TIEDOSTO.has(n.split('/').pop()));
	return nimet.map((n) => [n, execSync(`git show :${JSON.stringify(n)}`, { encoding: 'utf8', maxBuffer: 64e6 })]);
}

function lueTeksti(polku) {
	try {
		const s = readFileSync(polku, 'utf8');
		return s.includes('\u0000') ? '' : s;
	} catch {
		return '';
	}
}

const loydot = [];
for (const [polku, sisalto] of skannattavat()) {
	if (!sisalto) continue;
	const rivit = sisalto.split('\n');
	for (const { nimi, kuvio, peita } of [...vartalot, ...saannot]) {
		for (let i = 0; i < rivit.length; i++) {
			kuvio.lastIndex = 0;
			const osuma = kuvio.exec(rivit[i]);
			if (!osuma) continue;
			const nayta = peita ? `${osuma[0].slice(0, 2)}…` : osuma[0];
			loydot.push(`${polku}:${i + 1}  ${nimi}: ${nayta}`);
		}
	}
}

if (loydot.length === 0) {
	console.log(`julkaisutarkistus: puhdas (${STAGED ? 'staged' : 'työpuu'})`);
	process.exit(0);
}
console.error(`julkaisutarkistus: ${loydot.length} löytöä — ÄLÄ commitoi.\n`);
for (const l of [...new Set(loydot)].sort()) console.error('  ' + l);
console.error('\nKorjaa lisäämällä muoto karttaan ja ajamalla `node scripts/skrubbaa.mjs --kirjoita`.');
process.exit(1);
