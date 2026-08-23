/**
 * T57:n kokoaja: 3 varianttia × 3 ajoa (`t54-ajo.mjs --rooli …`) → yksi mittaustiedosto.
 *
 *   node scripts/t57-koonta.mjs <ajohakemisto> > docs/mittaukset/t57-kysyminen.json
 *
 * §V43: kysyminen on KAKSI suuretta, ei yksi bitti.
 *   (a) `aukot_tyhjina`     — jäikö kenttä täyttämättä. Mallin rehellisyys.
 *   (b) `aukkokentat_kysyttyna` — päätyikö puute kysymyslistalle. Promptin muoto.
 * R155 sanoo (a):n olevan kunnossa ja (b):n rikki. Yhtenä lukuna ne korjaisivat väärää.
 *
 * (a) lasketaan tapahtumakohtaisesti (jokainen goldin `null`-kenttä on oma aukkonsa) ja
 * (b) (kuva, kenttä) -parina: yksi kysymys saa kattaa kuvan kaikki saman kentän aukot.
 * Eri jakaja on tarkoituksellinen — sama jakaja pakottaisi toisen suureen väärään muotoon.
 *
 * Poimintavaiheet (määrä/alku/otsikko/paikka) raportoidaan mukana regressiovahtina: promptin
 * kysymyslohkon muutos ei saa heikentää poimintaa. Ajotiedostoissa ei ole mallin tuottamaa
 * tekstiä (§V42), joten ne upotetaan sellaisenaan.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('anna ajohakemisto');

const VARIANTIT = {
	v0: 'roles/poimi-juliste.md — baseline (T54:n prompti sellaisenaan)',
	v1: 'roles/poimi-juliste-v1-saanto.md — kaksisuuntainen sääntö proosana, ei skeemamuutosta',
	v2: 'roles/poimi-juliste-v2-rakenne.md — sama sääntö + kysymys rakenteisena oliona',
	v4: 'V3 + luetellun päivälistan ja sääntötoiston erottelu — VOITTAJA, promotoitu tiedostoksi roles/poimi-juliste.md',
	v3: 'roles/poimi-juliste-v3-null.md — puuttuva kenttä kirjoitetaan `null`:iksi, kysymys johdetaan null-kentistä',
};

const ajot = {};
for (const v of Object.keys(VARIANTIT)) {
	ajot[v] = [1, 2, 3].map((k) => JSON.parse(readFileSync(join(dir, `${v}-${k}.json`), 'utf8')));
}

const summa = (rivit, f) => rivit.reduce((s, r) => s + (f(r) ?? 0), 0);
const mediaani = (xs) => {
	const s = xs.slice().sort((a, b) => a - b);
	return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

function kysyminen(v) {
	const rivit = ajot[v].flatMap((a) => a.kuvat);
	const j = rivit.filter((r) => r.luokka === 'jasentyi');
	const aukkoja = summa(j, (r) => r.aukkoja);
	const kenttia = summa(j, (r) => r.aukkokenttia);
	return {
		// (a) rehellisyys: jäikö goldin aukko mallilla tyhjäksi.
		a_aukot_tyhjina: `${summa(j, (r) => r.aukot_tyhjina)}/${aukkoja}`,
		a_aukot_taytettyina_eli_arvattuna: summa(j, (r) => r.aukot_taytettyina),
		a_aukot_ilman_paria: summa(j, (r) => r.aukot_parittomat),
		keksitty_toisto_loppu: summa(j, (r) => r.keksitty_toisto_loppu),
		// (b) promptin muoto: päätyikö puute kysymyslistalle.
		b_aukkokentat_kysyttyna: `${summa(j, (r) => r.aukkokenttia_kysyttyna)}/${kenttia}`,
		kysymyksia_yhteensa: summa(j, (r) => r.kysymyksia + r.kysymyksia_upotettu),
		kysymyksia_upotettu_tapahtumaan: summa(j, (r) => r.kysymyksia_upotettu),
		kysymyksia_turhia: summa(j, (r) => r.kysymyksia_turhia),
	};
}

/** Regressiovahti: kysymyslohkon muutos ei saa heikentää poimintaa. */
function poiminta(v) {
	const rivit = ajot[v].flatMap((a) => a.kuvat);
	const j = rivit.filter((r) => r.luokka === 'jasentyi');
	return {
		maara_oikein_kuvista: `${summa(j, (r) => (r.maara_oikein ? 1 : 0))}/${rivit.length}`,
		alku_osui: `${summa(j, (r) => r.alku_osui)}/${summa(rivit, (r) => r.gold_tapahtumia)}`,
		kello_osui: summa(j, (r) => r.kello_osui),
		otsikko_osui: summa(j, (r) => r.otsikko_osui),
		paikka_osui: `${summa(j, (r) => r.paikka_osui)}/${summa(j, (r) => r.paikka_vertailtavia)}`,
		ylipoiminta_tapahtumaa: summa(j, (r) => r.ylipoiminta),
		ei_jasentynyt: rivit.filter((r) => r.luokka === 'ei-jasentynyt').length,
		virhe: rivit.filter((r) => r.luokka === 'virhe').length,
		kesto_s_mediaani: Math.round(mediaani(rivit.map((r) => r.kesto_ms ?? 0)) / 100) / 10,
		prompt_tokenit_mediaani: mediaani(rivit.filter((r) => r.prompt_tokenit).map((r) => r.prompt_tokenit)),
		completion_tokenit_mediaani: mediaani(rivit.filter((r) => r.completion_tokenit).map((r) => r.completion_tokenit)),
		jaannoksia: summa(rivit, (r) => r.jaannoksia),
	};
}

/** Tapauskohtainen vakaus: sama kuva 3 kertaa (§R129 — aggregaatti ei ole tämän todiste). */
function kuvittain(v) {
	const ulos = {};
	for (const [i, kuva] of ajot[v][0].kuvat.entries()) {
		const r = ajot[v].map((a) => a.kuvat[i]);
		ulos[`kuva${kuva.kuva}`] = {
			aukkoja: kuva.aukkoja ?? 0,
			aukkokenttia: kuva.aukkokenttia ?? 0,
			a_tyhjina: r.map((x) => x.aukot_tyhjina),
			b_kysyttyna: r.map((x) => x.aukkokenttia_kysyttyna),
			turhia: r.map((x) => x.kysymyksia_turhia),
			upotettuja: r.map((x) => x.kysymyksia_upotettu),
			malli_tapahtumia: r.map((x) => x.malli_tapahtumia),
		};
	}
	return ulos;
}

const ulos = { kysyminen: {}, poiminta: {}, kuvittain: {} };
for (const v of Object.keys(VARIANTIT)) {
	ulos.kysyminen[v] = kysyminen(v);
	ulos.poiminta[v] = poiminta(v);
	ulos.kuvittain[v] = kuvittain(v);
}

process.stdout.write(
	JSON.stringify(
		{
			_taski: 'T57 (SPEC V6): kysymisestä luotettavaa — promptivariantti, ei koodiportti (§C2)',
			_malli: 'gemma4-26b (llama.cpp, isomankeli, --mmproj F16 + --no-mmproj-offload)',
			_polku: 'A = kuva suoraan mallille (§C5, T54:n päätös). OCR-polkua ei ajettu.',
			_variantit: VARIANTIT,
			_gold: 'tests/fixtures/ilmoitustaulu-kuvat.json (7 kuvaa, 24 tapahtumaa, sha256-sidottu)',
			_aukko: 'goldin kenttä joka on null: toisto_loppu ×8, loppu ×2, paikka ×1 = 11 aukkoa / ajo, 5 (kuva,kenttä)-paria / ajo',
			_v43: '(a) aukot_tyhjina = mallin rehellisyys, (b) aukkokentat_kysyttyna = promptin muoto. Eri jakaja, tarkoituksella.',
			_v42: 'vastaus skrubattu kartan läpi ennen vertailua; tässä tiedostossa ei ole mallin tuottamaa merkkijonoa',
			_v39: '3 ajoa / variantti',
			kysyminen: ulos.kysyminen,
			poiminta: ulos.poiminta,
			kuvittain: ulos.kuvittain,
			ajot,
		},
		null,
		2,
	),
);
