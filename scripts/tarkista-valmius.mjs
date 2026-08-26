// Käyttöönoton valmiustarkistus (SPEC V7 §T75, §V55).
//
//   node scripts/tarkista-valmius.mjs          → raportoi, exit 0
//   node scripts/tarkista-valmius.mjs --vaadi  → puuttuva arvo = exit 1 (käyttöönotto)
//
// Miksi tämä on olemassa: §R211. `.env`:stä puuttui `ISOMANKELI_MAC`, joten `lahetaWol()` oli
// no-op. Kutsupolku kaatui yhteysvirheeseen, "herätti" koneen joka ei ollut kuulolla, odotti
// kolme minuuttia ja kirjasi saman tuloksen kuin oikeasti nukkuvasta koneesta. Herätys oli
// kuollut kuukauden eikä yksikään lokirivi tai tarkistus kertonut siitä.
//
// Ilmiö ei ole WoL vaan **hiljainen no-op**: ympäristömuuttuja jonka puuttuminen kytkee
// ominaisuuden pois ilman että mikään sanoo sitä ääneen. Siksi tämä on taulukko eikä
// if-lause — sama muoto kelpaa kalenteriviennille (§B36) ja tuleville avaimille.
//
// **Puuttuva arvo ei ole oletusarvoisesti virhe.** Kehityskoneella ei ole isomankelia eikä
// service accountia, ja tarkistus joka on siellä punainen opetetaan ohittamaan. Oletus on siis
// kova ääni ja exit 0; `--vaadi` on käyttöönoton portti.

import { readFileSync } from 'node:fs';

const VAADI = process.argv.includes('--vaadi');

/**
 * Mistä arvot luetaan — ja **se sanotaan ääneen**.
 *
 * Tämä ei ole mukavuustoiminto vaan sama vikamuoto jota koko tarkistus vastustaa. Ensimmäinen
 * versio luki vain repon `.env`:iä (`--env-file-if-exists=.env`). Käyttöönottokontissa se
 * tarkoitti että tarkistus auditoi **kehitysympäristön** ja raportoi kalenteriviennin
 * puuttuvaksi, vaikka `/etc/kalenteri/env`:issä se oli asetettu — väärä hälytys joka olisi
 * lähettänyt ihmisen etsimään olematonta vikaa. Tarkistus joka lukee väärää tiedostoa on
 * väärässä yhtä lailla vihreänä kuin punaisena.
 *
 * Järjestys: `--env <polku>` → `/etc/kalenteri/env` (käyttöönotto) → `.env` (kehitys).
 * Käyttöönoton tiedosto voittaa, koska kontissa on molemmat ja vain toinen on se jota
 * systemd oikeasti syöttää palveluille.
 */
function lueEnvTiedosto() {
	const lippu = process.argv.indexOf('--env');
	const ehdokkaat = lippu !== -1 && process.argv[lippu + 1]
		? [process.argv[lippu + 1]]
		: ['/etc/kalenteri/env', '.env'];
	for (const polku of ehdokkaat) {
		let sisalto;
		try {
			sisalto = readFileSync(polku, 'utf8');
		} catch {
			continue; // Ei ole tai ei lukuoikeutta — kokeillaan seuraavaa.
		}
		// systemd-env-muoto: AVAIN=arvo, ei `export`ia eikä lainausmerkkejä.
		for (const rivi of sisalto.split('\n')) {
			const osuma = /^\s*([A-Z_][A-Z0-9_]*)=(.*)$/.exec(rivi);
			// Ympäristö voittaa tiedoston: systemd-yksikkö voi asettaa arvon myös suoraan.
			if (osuma && !process.env[osuma[1]]) process.env[osuma[1]] = osuma[2];
		}
		return polku;
	}
	return null;
}

const LAHDE = lueEnvTiedosto();

/**
 * `vaikutus` on tämän taulukon tärkein sarake: se kertoo **mitä jää hiljaa tekemättä**, ei
 * mitä muuttuja on. "ISOMANKELI_MAC puuttuu" ei kerro kenellekään mitään; "nukkuva
 * mallipalvelin ei herää" kertoo.
 */
const TARKISTUKSET = [
	{
		avain: 'ISOMANKELI_MAC',
		mita: 'Wake-on-LAN: mallipalvelimen herätys kutsupolulta',
		vaikutus:
			'Nukkuva mallipalvelin ei herää itsestään. Gemma-kutsu kaatuu yhteysvirheeseen ja ' +
			'näyttää samalta kuin kone joka ei herännyt — vika on konfiguraatiossa, ei koneessa.',
		muoto: /^[0-9a-f]{2}([:-][0-9a-f]{2}){5}$/i,
		muotoOhje: 'aa:bb:cc:dd:ee:ff',
	},
	{
		avain: 'WOL_BROADCAST',
		mita: 'Wake-on-LAN: lähiverkon broadcast-osoite',
		vaikutus:
			'Magic-paketti lähtee oletusosoitteeseen 255.255.255.255. Se toimii useimmiten, ' +
			'mutta reititetyssä verkossa paketti ei välttämättä tavoita kohdetta.',
		valinnainen: true,
	},
	{
		avain: 'LLAMA_URL',
		mita: 'Paikallisen Gemman osoite',
		vaikutus: 'Kutsut menevät oletusosoitteeseen eivätkä tavoita mallipalvelinta.',
	},
	{
		avain: 'GOOGLE_TARGET_CALENDAR_ID',
		mita: 'Kalenterivienti (§B36)',
		vaikutus:
			'Sivu toimii ja vientijono kasvaa, mutta kalenteri ei päivity. Se huomataan vasta ' +
			'puhelimesta viikon päästä.',
	},
];

const rivit = [];
let puuttuu = 0;
let muotovirheita = 0;

for (const t of TARKISTUKSET) {
	const arvo = process.env[t.avain];
	if (!arvo) {
		// Arvoa ei tulosteta koskaan — MAC ja kalenterin ID ovat tunnisteita, ja tämän ajon
		// tuloste päätyy lokiin ja terminaalihistoriaan (kalenteri-julkaisu).
		if (t.valinnainen) {
			rivit.push(`  –  ${t.avain}: ei asetettu (valinnainen) — ${t.vaikutus}`);
		} else {
			puuttuu++;
			rivit.push(`  ✗  ${t.avain} PUUTTUU — ${t.mita} on pois päältä.\n     ${t.vaikutus}`);
		}
		continue;
	}
	if (t.muoto && !t.muoto.test(arvo)) {
		muotovirheita++;
		rivit.push(
			`  ✗  ${t.avain} on asetettu mutta muoto ei kelpaa (odotettu ${t.muotoOhje}).\n` +
				`     ${t.vaikutus}`,
		);
		continue;
	}
	rivit.push(`  ✓  ${t.avain}: asetettu — ${t.mita}`);
}

console.log('Käyttöönoton valmius (§V55: herätys on joko toiminnassa tai näkyvästi pois)');
// Lähde tulostetaan aina: ilman sitä lukija ei tiedä mitä ympäristöä tulos koskee.
console.log(LAHDE ? `Arvot: ${LAHDE} (+ ympäristö)\n` : 'Arvot: vain ympäristö, env-tiedostoa ei löytynyt\n');
for (const r of rivit) console.log(r);

const vikoja = puuttuu + muotovirheita;
if (vikoja === 0) {
	console.log('\nValmius ok: yksikään ominaisuus ei ole hiljaa pois päältä.');
	process.exit(0);
}

console.log(
	`\n${vikoja} ominaisuutta on pois päältä. Malli arvoista: docs/deploy/env.esimerkki\n` +
		'Käyttöönotossa nämä kuuluvat tiedostoon /etc/kalenteri/env, kehityksessä .env:iin.',
);
if (VAADI) {
	console.error('\n--vaadi: käyttöönotto keskeytetty.');
	process.exit(1);
}
console.log('(Kehityskoneella tämä on odotettua — käyttöönotossa aja `--vaadi`.)');
process.exit(0);
