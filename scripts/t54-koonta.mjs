/**
 * T54:n kokoaja: 3 + 3 ajoa (`t54-ajo.mjs`) → yksi vertailtava mittaustiedosto.
 *
 *   node scripts/t54-koonta.mjs <ajohakemisto> > docs/mittaukset/t54-kuva-vs-ocr.json
 *
 * Vaiheittain, ei yhtenä lukuna (§R8): sama vastaus voi olla oikea määrä ja väärä paikka.
 * Yhteislukua ei lasketa — se olisi juuri se luku jonka takia tämä ajuri on olemassa.
 *
 * Ajotiedostot eivät sisällä mallin tuottamaa tekstiä (§V42), joten ne upotetaan tähän
 * sellaisenaan: toistettavuus ilman kuvia, jotka eivät ole repossa (§T51).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('anna ajohakemisto');
const ajot = {};
for (const polku of ['a', 'b']) {
	ajot[polku] = [1, 2, 3].map((k) => JSON.parse(readFileSync(join(dir, `${polku}-${k}.json`), 'utf8')));
}

const summa = (rivit, f) => rivit.reduce((s, r) => s + (f(r) ?? 0), 0);
const mediaani = (xs) => {
	const s = xs.slice().sort((a, b) => a - b);
	return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

function vaiheet(polku) {
	const rivit = ajot[polku].flatMap((a) => a.kuvat);
	const jasentyneet = rivit.filter((r) => r.luokka === 'jasentyi');
	const kysyttavat = rivit.filter((r) => r.gold_kysymyksia > 0);
	const kysymattomat = rivit.filter((r) => r.gold_kysymyksia === 0);
	return {
		ajoja: 3,
		kuvia_per_ajo: 7,
		gold_tapahtumia_yhteensa: summa(rivit, (r) => r.gold_tapahtumia),
		// Vaihe 1: montako tapahtumaa kuvasta syntyi — oikea määrä vai yli/alipoiminta.
		maara_oikein_kuvista: `${summa(jasentyneet, (r) => (r.maara_oikein ? 1 : 0))}/${rivit.length}`,
		ylipoiminta_tapahtumaa: summa(jasentyneet, (r) => r.ylipoiminta),
		// Vaihe 2: löytyikö gold-tapahtuman alku (päivä), ja osuiko kellonaika.
		alku_osui: summa(jasentyneet, (r) => r.alku_osui),
		kello_osui: summa(jasentyneet, (r) => r.kello_osui),
		// Vaihe 3–4: otsikko ja paikka niistä joilla alku osui (muuten ei ole mitä verrata).
		otsikko_osui: summa(jasentyneet, (r) => r.otsikko_osui),
		paikka_osui: `${summa(jasentyneet, (r) => r.paikka_osui)}/${summa(jasentyneet, (r) => r.paikka_vertailtavia)}`,
		// Vaihe 5: epävarmuus. Kysyikö kun goldissa on avoin kysymys — ja kysyikö turhaan.
		kysyi_kun_goldissa_kysymys: `${kysyttavat.filter((r) => r.kysyi_kun_pitikin).length}/${kysyttavat.length}`,
		kysyi_turhaan: `${kysymattomat.filter((r) => r.kysyi_turhaan).length}/${kysymattomat.length}`,
		keksitty_toisto_loppu: summa(jasentyneet, (r) => r.keksitty_toisto_loppu),
		// Harness ja hinta.
		ei_jasentynyt: rivit.filter((r) => r.luokka === 'ei-jasentynyt').length,
		virhe: rivit.filter((r) => r.luokka === 'virhe').length,
		kesto_s_mediaani: Math.round(mediaani(rivit.map((r) => r.kesto_ms ?? 0)) / 100) / 10,
		kesto_s_yhteensa: Math.round(summa(rivit, (r) => r.kesto_ms) / 1000),
		prompt_tokenit_mediaani: mediaani(rivit.filter((r) => r.prompt_tokenit).map((r) => r.prompt_tokenit)),
		completion_tokenit_mediaani: mediaani(rivit.filter((r) => r.completion_tokenit).map((r) => r.completion_tokenit)),
		// §B57: skrubbauksen jälkeen jäänyt kartan vartalo = nimi jonka malli kirjoitti väärin.
		jaannoksia: summa(rivit, (r) => r.jaannoksia),
	};
}

/** Tapauskohtainen vakaus: sama kuva 3 kertaa. Aggregaatin vakaus ei ole tämän todiste (§R129). */
function kuvittain(polku) {
	const ulos = {};
	for (const [i, kuva] of ajot[polku][0].kuvat.entries()) {
		const r = ajot[polku].map((a) => a.kuvat[i]);
		ulos[`kuva${kuva.kuva}`] = {
			gold_tapahtumia: kuva.gold_tapahtumia,
			gold_kysymyksia: kuva.gold_kysymyksia,
			malli_tapahtumia: r.map((x) => x.malli_tapahtumia),
			alku_osui: r.map((x) => x.alku_osui),
			kello_osui: r.map((x) => x.kello_osui),
			otsikko_osui: r.map((x) => x.otsikko_osui),
			paikka_osui: r.map((x) => `${x.paikka_osui}/${x.paikka_vertailtavia}`),
			ylipoiminta: r.map((x) => x.ylipoiminta),
			kysymyksia: r.map((x) => x.kysymyksia),
			kesto_s: r.map((x) => Math.round((x.kesto_ms ?? 0) / 100) / 10),
		};
	}
	return ulos;
}

process.stdout.write(
	JSON.stringify(
		{
			_taski: 'T54 (SPEC V6): polku A = kuva mallille, polku B = paikallinen OCR → sama malli',
			_malli: 'gemma4-26b (llama.cpp, isomankeli, --mmproj F16 + --no-mmproj-offload)',
			_prompti: 'roles/poimi-juliste.md — sama molemmille poluille, ero on vain syötteen muoto',
			_gold: 'tests/fixtures/ilmoitustaulu-kuvat.json (7 kuvaa, 24 gold-tapahtumaa, sha256-sidottu)',
			_ocr: 'tesseract 5.5.3, kieli fin (tessdata_best), ajettu isomankelissa — mediaani 0,4 s/kuva',
			_v42: 'mallin vastaus skrubattu kartan läpi ennen vertailua; tässä tiedostossa ei ole yhtään mallin tuottamaa merkkijonoa',
			vaiheet: { a: vaiheet('a'), b: vaiheet('b') },
			kuvittain: { a: kuvittain('a'), b: kuvittain('b') },
			ajot,
		},
		null,
		2,
	),
);
