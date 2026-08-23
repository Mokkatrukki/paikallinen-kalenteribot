/**
 * Yksi OIKEA kuvakutsu repon oman kutsukerroksen läpi (T58) — erikseen ajettava, ei osa
 * `npm test`iä (§C6). Vastine `scripts/gemma-kutsu.mjs`:lle tekstipuolella.
 *
 *   npm run juliste -- kuvat/ilmoitustaulu/kuva5.jpg
 *   npm run juliste -- kuvat/ilmoitustaulu/kuva5.jpg --saate "tämä on Aatoksen ryhmän juttu"
 *
 * `--saate` on T66:n polku: ihmisen saateteksti kulkee kuvan rinnalla samassa viestissä. Sama
 * `kutsuViesti()` jota `src/kuva-ajo.ts` käyttää — skripti ei rakenna omaa viestimuotoaan, tai
 * live-ajo todistaisi eri asian kuin tuotantopolku ajaa.
 *
 * Tämä on se todiste jota stubitesti ei voi antaa: että kuva päätyy Fluen liitteenä mallille
 * asti, että malli vastaa julisteen sisällöllä, ja että auditrivi on ihmisen luettavissa eikä
 * base64-möykky. T54 ja T57 mitattiin suoralla HTTP-kutsulla tämän polun ohi (§R157) — tämä
 * skripti on se kohta jossa ne kaksi polkua kohtaavat.
 *
 * Kanta on oma tilapäinen (ei prod-kantaa), ja auditrivi tulostetaan sellaisenaan.
 * Vastaus skrubataan pseudonyymikartan läpi ennen tulostusta (§V42) — juliste sisältää
 * oikeita paikannimiä, ja tämän skriptin tuloste päätyy helposti muistiinpanoihin.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lataaKartta, parit, skrubbaa } from './lib/pseudonyymit.mjs';

const polku = process.argv[2];
const saateLippu = process.argv.indexOf('--saate');
const saate = saateLippu > 0 ? process.argv[saateLippu + 1] : undefined;
if (!polku) {
	console.error('Anna kuva: npm run juliste -- kuvat/ilmoitustaulu/kuva5.jpg');
	process.exit(2);
}
if (process.env.GEMMA_STUB === 'true') {
	console.error('GEMMA_STUB=true — tämä skripti on tarkoitettu oikeaan kutsuun.');
	process.exit(2);
}

const dir = mkdtempSync(join(tmpdir(), 'juliste-kutsu-'));
process.env.KALENTERI_DB_PATH = join(dir, 'juliste.db');

const { avaaKanta } = await import('../src/kanta.ts');
const { start } = await import('@flue/runtime/node');
const { PoimiJuliste } = await import('../src/agents/poimi-juliste.ts');
const { kutsuGemma, JulisteSkeema } = await import('../src/gemma.ts');
const { lueKuva } = await import('../src/kuva.ts');
const { kutsuViesti } = await import('../src/kuva-ajo.ts');

const parilista = parit(lataaKartta());
const puhdista = (x) => skrubbaa(JSON.stringify(x, null, 2), parilista).teksti;

const db = avaaKanta();
const kuva = lueKuva(polku);
console.log(`kuva: ${kuva.tiedostonimi}  ${kuva.tavuja} tavua  sha256:${kuva.sha256.slice(0, 16)}…`);
if (saate) console.log(`saate: ${saate}`);

const flue = await start({ agents: [PoimiJuliste] });
try {
	const tulos = await kutsuGemma({
		agentti: PoimiJuliste,
		rooli: 'poimi-juliste',
		viesti: kutsuViesti(saate),
		kuvat: [kuva],
		skeema: JulisteSkeema,
		db,
	});

	console.log('\n— tulos —');
	console.log(
		puhdista({
			ok: tulos.ok,
			yritykset: tulos.yritykset,
			kestoMs: tulos.kestoMs,
			...(tulos.ok ? { data: tulos.data } : { syy: tulos.syy, virhe: tulos.virhe }),
		}),
	);

	const rivi = db.prepare('SELECT * FROM gemma_kutsut WHERE id = ?').get(tulos.kutsuId);
	// Prompt katkaistaan tulosteessa, mutta pituus näytetään: §C8:n kannalta olennaista on
	// ETTÄ se on lyhyt — riisumaton kuvakutsu olisi satoja kilotavuja.
	console.log('\n— auditrivi (gemma_kutsut) —');
	console.log(
		puhdista({
			...rivi,
			prompt: `${String(rivi.prompt).slice(0, 200)}… (${String(rivi.prompt).length} merkkiä)`,
			vastaus: `${String(rivi.vastaus).slice(0, 200)}… (${String(rivi.vastaus).length} merkkiä)`,
		}),
	);
	// T66: saate on osa sitä mitä mallille oikeasti lähti — auditrivi on ainoa paikka josta sen
	// näkee jälkikäteen, ja R170:n opin mukaan sitä ei saa olettaa vaan se luetaan kannasta.
	if (saate) console.log(`saate auditrivin promptissa: ${String(rivi.prompt).includes(saate) ? 'kyllä' : 'EI — vika'}`);
	const b64 = /[A-Za-z0-9+/]{512,}/.test(String(rivi.prompt));
	console.log(`\nbase64 auditrivissä: ${b64 ? 'KYLLÄ — vika' : 'ei'}`);
	process.exitCode = tulos.ok && !b64 ? 0 : 1;
} finally {
	db.close();
	await flue.stop();
}
