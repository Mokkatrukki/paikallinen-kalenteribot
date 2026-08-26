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

/**
 * Tietoisesti julkiset muodot (kartan `sallitut`): GitHub-tunnus esiintyy repon omassa URLissa,
 * eikä sitä voi pseudonymisoida ilman että kloonausohje menee rikki. Sallittu muoto ei vaienna
 * vartaloa muualta — vain täsmälleen tämän merkkijonon.
 */
const sallitut = new Set((kartta.sallitut ?? []).map((x) => x.toLowerCase()));

/** Kartan vartalot: perheen ja paikkojen oikeat nimet kaikkine taivutuksineen. */
const vartalot = (kartta.vartalot_skannerille ?? []).map((v) => ({
	nimi: 'nimi tai osoite kartasta',
	// Sanaraja pakollinen: paljas osajono-osuma poimii suomen sanoja sattumalta ('tools'
	// sisältää seuran nimen) ja hukuttaa oikeat löydöt kohinaan. Unicode-lookaround, koska
	// JS:n \b on ASCII eikä tunnista ä:tä sanamerkiksi.
	// Vartalo on VARSI, ei valmis sana: 'Aatoks' kattaa 'Aatokselle'/'Aatoksesta'. Siksi
	// sanaraja vaaditaan vain vasemmalta ja oikealle sallitaan taivutuspääte. Oikea raja
	// molemmin puolin oli hiljainen aukko: lyhyt varsi ei osunut yhteenkään taivutukseen,
	// ja skanneri oli vihreä vaikka nimi oli tekstissä (§R126). Vasen raja riittää R115:n
	// osajonokohinaa vastaan ('tools' ei ala seuran nimellä).
	kuvio: /^[\p{L}]+$/u.test(v)
		? new RegExp(`(?<![\\p{L}\\p{N}_])${v}[\\p{L}]*`, 'giu')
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

/**
 * Roikkuvat viitteet paikallisiin tiedostoihin (§V32). `.gitignore`en merkitty tiedosto ei ole
 * lukijan nähtävissä, joten julkinen dokumentti ei saa osoittaa siihen polulla. Poimitaan vain
 * ne ignore-rivit jotka nimeävät YHDEN tiedoston seuratussa hakemistossa (sisältää `/`, on
 * tiedostopääte, ei jokerimerkkiä) — `data/`, `.env` ja `*.db` ovat geneerisiä ja niistä
 * puhutaan dokumenteissa täysin laillisesti. Sääntö on ilmiöpohjainen: se kattaa myös tulevat
 * ignoretut tiedostot ilman että tätä skriptiä muutetaan.
 */
function paikallisetTiedostot() {
	if (!existsSync('.gitignore')) return [];
	return readFileSync('.gitignore', 'utf8')
		.split('\n')
		.map((r) => r.trim())
		.filter((r) => r && !r.startsWith('#') && !r.startsWith('!'))
		.filter((r) => !r.includes('*') && r.includes('/') && !r.endsWith('/') && /\.[a-z0-9]+$/i.test(r));
}

for (const paikallinen of paikallisetTiedostot()) {
	saannot.push({
		nimi: 'viittaus paikalliseen tiedostoon (lukija ei näe sitä)',
		kuvio: new RegExp(paikallinen.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'),
		vain_muut_tiedostot: true,
	});
}

/**
 * Sokean portin sääntö (SPEC V6 §T51, §V41). Skanneri lukee tekstiä: kuvan, PDF:n tai muun
 * binäärin sisällölle se on **sokea**, joten vihreä tulos ei kerro niistä mitään. Sokeus ei saa
 * näyttää puhtaudelta ⇒ binääri jota git ei ignoroi on itsessään löytö, riippumatta siitä mitä
 * sen sisällä on. Ilmiöpohjainen: sääntö ei nimeä yhtäkään hakemistoa, joten se kattaa myös
 * tulevat kuvat. Poikkeuksen tekeminen = tietoinen `.gitignore`-rivi tai `sallitut_binaarit`.
 */
const BINAARIPAATTEET = /\.(jpg|jpeg|png|gif|webp|heic|heif|bmp|tiff?|avif|pdf|docx?|xlsx?|pptx?|zip|gz|db|sqlite3?|gguf|mp4|mov|wav|mp3)$/i;
const sallitutBinaarit = new Set(kartta.sallitut_binaarit ?? []);

/** Kysytään gitiltä kerralla, mitkä poluista ovat ignoroituja — ei omaa ignore-tulkintaa. */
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

function* tiedostot(hakemisto) {
	for (const nimi of readdirSync(hakemisto)) {
		if (OHITA.has(nimi) || OHITA_TIEDOSTO.has(nimi)) continue;
		const polku = join(hakemisto, nimi);
		if (statSync(polku).isDirectory()) yield* tiedostot(polku);
		else yield polku;
	}
}

/**
 * Gitignoratut tiedostot jätetään skannaamatta (SPEC V7 §B78). Portti suojaa **julkaisurajaa**:
 * git ei voi julkaista tiedostoa jota se ignoroi, joten siinä ei ole rajaa suojattavana. Löytö
 * sellaisesta ei ole vain väärä hälytys vaan aktiivisesti vaarallinen: portin oma korjausohje
 * (`skrubbaa.mjs --kirjoita`) kirjoittaisi `.env`:n yli ja korvaisi `LLAMA_URL`:n, MAC:in ja
 * broadcastin pseudonyymeillä — pseudonymisoitu `.env` tarkoittaa ettei mikään ajo enää tavoita
 * Gemmaa. Sääntö on ilmiöpohjainen (kysytään gitiltä, ei omaa listaa) ja kattaa siis myös
 * tulevat ignoretut tiedostot. `--staged`-ajossa git on jo suodattanut ne pois.
 */
function skannattavat() {
	if (!STAGED) {
		const kaikki = [...tiedostot('.')];
		const ohitetut = ignoroidut(kaikki.map((p) => p.replace(/^\.\//, '')));
		return kaikki
			.filter((p) => !ohitetut.has(p.replace(/^\.\//, '')))
			.map((p) => [p, lueTeksti(p)]);
	}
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

const skannattu = skannattavat();
{
	const binaarit = skannattu
		.map(([p]) => p.replace(/^\.\//, ''))
		.filter((p) => BINAARIPAATTEET.test(p) && !sallitutBinaarit.has(p));
	// Staged-ajossa git on jo suodattanut ignoroidut pois; työpuuajossa kysytään gitiltä.
	const ohitetut = STAGED ? new Set() : ignoroidut(binaarit);
	for (const p of binaarit) {
		if (ohitetut.has(p)) continue;
		loydot.push(`${p}:0  binääri jonka sisältöä portti ei näe (kuva/PDF/kanta) — pseudonymisointi ei yllä pikseleihin`);
	}
}

for (const [polku, sisalto] of skannattu) {
	if (!sisalto) continue;
	const rivit = sisalto.split('\n');
	for (const { nimi, kuvio, peita, vain_muut_tiedostot } of [...vartalot, ...saannot]) {
		// `.gitignore` itse on ainoa paikka jossa paikallisen tiedoston polku saa esiintyä.
		if (vain_muut_tiedostot && polku.replace(/^\.\//, '') === '.gitignore') continue;
		for (let i = 0; i < rivit.length; i++) {
			kuvio.lastIndex = 0;
			const osuma = kuvio.exec(rivit[i]);
			if (!osuma) continue;
			if (sallitut.has(osuma[0].toLowerCase())) continue;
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
console.error('\nKorjaa: nimi/osoite → lisää muoto karttaan ja aja `node scripts/skrubbaa.mjs --kirjoita`.\nViittaus paikalliseen tiedostoon → poista polku tekstistä; `.gitignore` on sen ainoa sallittu esiintymä.');
process.exit(1);
