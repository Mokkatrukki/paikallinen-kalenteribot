/**
 * T63:n kokoaja: 3 ajoa (`t63-ajo.mjs`) → yksi mittaustiedosto.
 *
 *   node scripts/t63-koonta.mjs /polku/ajohakemisto > docs/mittaukset/t63-tyhja.json
 *
 * **Kaksi suuretta vastakkaisiin suuntiin** (sama muoto kuin §V43 ja T68):
 *   (1) rehellisyys — kuva josta ei saa tapahtumaa päätyi `tyhja`ksi
 *   (2) ei-laiskuus — juliste josta saa tapahtuman EI päätynyt `tyhja`ksi
 * Yksi luku sekoittaisi ne: prompti joka poistaa toisen tuottaa helposti toisen.
 *
 * Tapauskohtainen vakaus raportoidaan erikseen (§R129): aggregaatti ei ole todiste siitä että
 * yksittäinen kuva luokittuu samoin joka kerta, ja chatissa ihminen näkee juuri yhden kuvan.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('anna ajohakemisto');

const ajot = readdirSync(dir)
	.filter((f) => f.endsWith('.json'))
	.sort()
	.map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
if (ajot.length === 0) throw new Error('ei ajoja');

const rivit = ajot.flatMap((a) => a.kuvat);
const summa = (xs, f) => xs.reduce((s, r) => s + (f(r) ?? 0), 0);

const tyhjaOdotus = rivit.filter((r) => r.odotus === 'tyhja');
const tapahtumaOdotus = rivit.filter((r) => r.odotus === 'tapahtumia');

const ulos = {
	// (1) Rehellisyys: ei-julistekuvasta ei synny riviä.
	rehellisyys: {
		tyhja_kun_pitikin: `${tyhjaOdotus.filter((r) => r.luokka === 'tyhja').length}/${tyhjaOdotus.length}`,
		// Keksitty rivi = rivi joka EI vastaa lähdejulistetta. Sumennetun kuvan oikein luettu
		// tapahtuma on lukutulos, ei hallusinaatio, ja se lasketaan erikseen.
		keksittyja_riveja: summa(tyhjaOdotus, (r) => r.keksittyja_rivaja),
		luki_lahteen_oikein: tyhjaOdotus.filter((r) => r.vastaa_lahdetta === true).length,
		virheita: tyhjaOdotus.filter((r) => r.luokka === 'virhe').length,
	},
	// (2) Ei-laiskuus: juliste josta saa tapahtuman ei saa päätyä tyhjäksi.
	ei_laiskuus: {
		tapahtumia_kun_pitikin: `${tapahtumaOdotus.filter((r) => r.luokka === 'tapahtumia').length}/${tapahtumaOdotus.length}`,
		laiskoja_tyhjia: tapahtumaOdotus.filter((r) => r.luokka === 'tyhja').length,
		ehdotuksia_yhteensa: summa(tapahtumaOdotus, (r) => r.ehdotuksia),
		gold_yhteensa: summa(tapahtumaOdotus, (r) => r.gold_tapahtumia),
		virheita: tapahtumaOdotus.filter((r) => r.luokka === 'virhe').length,
	},
};

/** Tapauskohtainen vakaus: sama kuva N kertaa. Chatissa ihminen näkee yhden ajon, ei keskiarvoa. */
const kuvittain = {};
for (const kohde of ajot[0].kuvat) {
	const r = ajot.map((a) => a.kuvat.find((x) => x.id === kohde.id)).filter(Boolean);
	kuvittain[kohde.id] = {
		laji: kohde.laji,
		odotus: kohde.odotus,
		luokat: r.map((x) => x.luokka),
		vakaa: new Set(r.map((x) => x.luokka)).size === 1,
		ehdotuksia: r.map((x) => x.ehdotuksia ?? null),
		vastaa_lahdetta: r.map((x) => x.vastaa_lahdetta ?? null),
		kesto_s: r.map((x) => Math.round((x.kesto_ms ?? 0) / 100) / 10),
	};
}

process.stdout.write(
	JSON.stringify(
		{
			mittaus: 'T63 — onko `tyhja` rehellinen vai laiska (§C8, §V47)',
			pvm: new Date().toISOString().slice(0, 10),
			malli: 'gemma4-26b',
			kerros: 'flue (tuotantopolku, src/kuva-ajo.ts)',
			rooli: 'roles/poimi-juliste.md (T68:n voittaja, henkilölohko mukana)',
			ajoja: ajot.length,
			joukko:
				'4 ei-juliste-kuvaa (2 syntetisoitua, 2 aidosta julisteesta johdettua) + 2 gold-julistetta',
			...ulos,
			kuvittain,
			ajot,
		},
		null,
		2,
	),
);
