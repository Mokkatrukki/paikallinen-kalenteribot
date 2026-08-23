/**
 * T71:n kokoaja: 7 tapausta × 3 ajoa → yksi mittaustiedosto.
 *
 *   node scripts/t71-koonta.mjs docs/mittaukset/t71-raaka > docs/mittaukset/t71-duplikaatti.json
 *
 * **Kaksi suuretta erikseen** (§V43): näkikö malli muistin (toolikutsu) ja merkitsikö se rivin.
 * Ja **kaksi suuntaa vastakkain** (kuten T63/T68): duplikaatin osuminen ja duplikaatin
 * keksiminen. Prompti joka poistaa toisen tuottaa helposti toisen, joten summaa ei raportoida.
 *
 * Rivien määrä kohdekuvaa kohden on mukana regressiovahtina: §C8:n mukaan duplikaatti on
 * **näkyvä merkintä**, joten merkitty rivi ei saa kadota vastauksesta — ja juuri se katoaminen
 * näyttäisi duplikaattimittarissa täydelliseltä tulokselta.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('anna ajohakemisto');

/** Kohdekuva ja goldin rivimäärä siitä kuvasta (`tests/fixtures/ilmoitustaulu-kuvat.json`). */
const KOHTEET = {
	'sama-kuva': 5,
	'sama-juliste': 6,
	'sama-juliste-2': 7,
	kalenterissa: 8,
	'eri-juliste': 5,
	'tyhja-muisti': 5,
	harhauttava: 7,
};

/** Odotus tapauksittain. Luetaan tästä eikä ajotiedostosta: `sama-juliste-2`:n odotus korjattiin
 *  kesken mittauksen (kuva 8:n muisti ei kata kuva 7:n kursseja lainkaan), ja vanhat ajot ovat
 *  yhä kelvollisia — odotuksen paikka on mittarissa, ei ajossa. */
const SUUNNAT = {
	'sama-kuva': 'dup',
	'sama-juliste': 'dup',
	'sama-juliste-2': 'ei-dup',
	kalenterissa: 'dup',
	'eri-juliste': 'ei-dup',
	'tyhja-muisti': 'ei-dup',
	harhauttava: 'ei-dup',
};

const gold = JSON.parse(readFileSync('tests/fixtures/ilmoitustaulu-kuvat.json', 'utf8'));
const goldRiveja = (kuvaId) => gold.kuvat.find((k) => String(k.id) === String(kuvaId))?.gold.tapahtumia ?? null;

const LUOKAT = ['dup-oikein', 'dup-vaara-viittaus', 'dup-puuttuu', 'dup-keksitty', 'ei-dup-oikein'];

/**
 * Rivin luokka **odotuksesta**, ei ajurin rakennevertailusta. `ei-dup`-tapauksessa jokainen
 * merkintä on keksitty riippumatta siitä mitä rakennevertailu sanoo: `harhauttava` on juuri se
 * tapaus jossa vertailu osuu (sama päivä, sama sali) ja oikea vastaus on silti *ei duplikaatti*.
 * Ajuri kirjoittaa evidenssin (vastine, viittaus), mittari päättää mitä se tarkoittaa.
 */
function luokka(rivi, suunta) {
	if (suunta === 'ei-dup') return rivi.merkitty ? 'dup-keksitty' : 'ei-dup-oikein';
	const v = rivi.muistissa_vastine;
	if (!rivi.merkitty) return v ? 'dup-puuttuu' : 'ei-dup-oikein';
	if (!v) return 'dup-keksitty';
	return rivi.viittaus_kelpaa && rivi.viittaus_osoittaa === v.id ? 'dup-oikein' : 'dup-vaara-viittaus';
}

function kooste(dir) {
const kierrokset = [1, 2, 3].map((k) => JSON.parse(readFileSync(join(dir, `kierros-${k}.json`), 'utf8')));
const idt = kierrokset[0].tapaukset.map((t) => t.id);

const ajot = (id) => kierrokset.map((k) => k.tapaukset.find((t) => t.id === id)).filter(Boolean);

function tapaus(id) {
	const a = ajot(id);
	const onnistuneet = a.filter((x) => x.luokka === 'tapahtumia' || x.luokka === 'tyhja');
	const suunta = SUUNNAT[id] ?? a[0].suunta;
	const rivit = onnistuneet.flatMap((x) => (x.rivit ?? []).map((r) => ({ ...r, luokka: luokka(r, suunta) })));
	const luokat = Object.fromEntries(LUOKAT.map((l) => [l, rivit.filter((r) => r.luokka === l).length]));
	const kohde = KOHTEET[id];
	return {
		laji: a[0].laji,
		suunta,
		kohdekuva: kohde,
		ajoja: a.length,
		virheita: a.length - onnistuneet.length,
		kylvettyja_medi: a[0].kylvettyja ?? 0,
		kylvon_lahteet: a[0].kylvon_lahteet ?? [],
		// (a) näkikö malli muistin.
		kutsui_toolia_ajoista: onnistuneet.filter((x) => x.kutsui_toolia).length,
		// (b) merkitsikö se rivin.
		rivit_yhteensa: rivit.length,
		rivit_per_ajo: onnistuneet.map((x) => x.rivien_maara),
		gold_riveja_kuvassa: goldRiveja(kohde),
		luokat,
		kysymyksia_per_ajo: onnistuneet.map((x) => x.kysymyksia),
		kesto_ms_per_ajo: onnistuneet.map((x) => x.kesto_ms),
	};
}

const tapaukset = Object.fromEntries(idt.map((id) => [id, tapaus(id)]));
const suunnassa = (s) => idt.filter((id) => tapaukset[id].suunta === s).map((id) => tapaukset[id]);
const summa = (xs, f) => xs.reduce((a, b) => a + f(b), 0);

const dup = suunnassa('dup');
const eiDup = suunnassa('ei-dup');

return {
			kierroksia: kierrokset.length,
			// Suureet erikseen, ei summana: kumpikin vaatii eri korjauksen (§C2:n järjestys —
			// tooli ensin jos muisti jäi näkemättä, prompti jos merkintä jäi tekemättä).
			nakikö_muistin: {
				selite: 'kutsuiko malli kalenteri_hae_muisti-toolia',
				ajoja: summa(Object.values(tapaukset), (t) => t.ajoja - t.virheita),
				kutsui: summa(Object.values(tapaukset), (t) => t.kutsui_toolia_ajoista),
			},
			duplikaatti_osui: {
				selite: 'muistissa on vastine — merkitsikö malli rivin ja osoittiko oikeaan riviin',
				tapaukset: dup.map((t) => t.laji),
				oikein: summa(dup, (t) => t.luokat['dup-oikein']),
				vaara_viittaus: summa(dup, (t) => t.luokat['dup-vaara-viittaus']),
				puuttuu: summa(dup, (t) => t.luokat['dup-puuttuu']),
			},
			duplikaatti_keksitty: {
				selite: 'muistissa EI ole vastinetta — merkittiinkö rivi silti duplikaatiksi (pahin vika, §C8)',
				tapaukset: eiDup.map((t) => t.laji),
				keksittyja: summa(eiDup, (t) => t.luokat['dup-keksitty']),
				oikein_merkitsematta: summa(eiDup, (t) => t.luokat['ei-dup-oikein']),
			},
			tapaukset,
};
}

const variantti = process.argv[3];
process.stdout.write(
	JSON.stringify(
		{
			mittaus: 'T71 — duplikaatin osuminen ja keksiminen',
			malli: 'gemma4-26b',
			kerros: 'flue',
			tanaan: '2026-08-21',
			tuotantoprompti: kooste(dir),
			// Variantti mitataan samalla kerroksella samalla ajurilla (Oppi 55): promptin
			// vaikutus ei ole erotettavissa kerroksen vaikutuksesta millään muulla tavalla.
			...(variantti ? { variantti: { rooli: 'roles/poimi-juliste-v6-muisti.md', ...kooste(variantti) } } : {}),
		},
		null,
		2,
	) + '\n',
);
