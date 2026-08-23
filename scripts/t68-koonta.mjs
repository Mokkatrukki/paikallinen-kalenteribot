/**
 * T68:n kokoaja: 3 saatetyyppiä × 3 ajoa → yksi mittaustiedosto.
 *
 *   node scripts/t68-koonta.mjs docs/mittaukset/t68-raaka > docs/mittaukset/t68-henkilo.json
 *
 * **Kaksi suuretta vastakkaisiin suuntiin**, kuten §V43:ssa kysymisellä ja T63:ssa tyhjyydellä:
 *   (1) alilinkitys — saate nimesi jonkun, `henkilo` jäi tyhjäksi tai vääräksi
 *   (2) ylilinkitys — saate ei nimennyt ketään (tai nimesi tuntemattoman), `henkilo` täytettiin
 * Yksi luku sekoittaisi ne, ja prompti joka poistaa toisen tuottaa helposti toisen.
 *
 * Mukana kysyminen ja poiminta regressiovahteina: henkilösääntö ei saa maksaa T57:n mitattuja
 * ominaisuuksia. Ajotiedostoissa ei ole mallin tuottamaa tekstiä (§V42).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('anna ajohakemisto');

const TYYPIT = {
	nimetty: 'saate nimeää perheenjäsenen — odotus: henkilo = se henkilö jokaisessa tapahtumassa',
	tuntematon: 'saate nimeää jonkun jota perheessä ei ole — odotus: henkilo null + kysymys',
	ei: 'ei saatetta — odotus: henkilo null, ei kysymystä henkilöstä',
};

const ajot = {};
for (const t of Object.keys(TYYPIT)) {
	ajot[t] = [1, 2, 3].map((k) => JSON.parse(readFileSync(join(dir, `${t}-${k}.json`), 'utf8')));
}

const summa = (rivit, f) => rivit.reduce((s, r) => s + (f(r) ?? 0), 0);
const mediaani = (xs) => {
	const s = xs.slice().sort((a, b) => a - b);
	return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const jasentyneet = (t) => ajot[t].flatMap((a) => a.kuvat).filter((r) => r.luokka === 'jasentyi');

function henkilo(t) {
	const j = jasentyneet(t);
	const tapahtumia = summa(j, (r) => r.malli_tapahtumia);
	return {
		tapahtumia_yhteensa: tapahtumia,
		henkilo_taytettyja: summa(j, (r) => r.henkilo_taytettyja),
		// Vain `nimetty`-tyypissä on olemassa oikea vastaus joka ei ole null.
		henkilo_oikein: t === 'nimetty' ? summa(j, (r) => r.henkilo_oikein) : null,
		// Ylilinkitys: kenttä täytetty vaikka oikea vastaus on `null`. Tämä on se vika joka
		// näyttää kuittausnäkymässä oikealta ja jonka ihminen uskoo.
		henkilo_vaara_tai_ylimaarainen: summa(j, (r) => r.henkilo_vaara),
		kuvia_joissa_kysyi_henkilosta: summa(j, (r) => (r.kysyi_henkilosta ? 1 : 0)),
		kuvia: j.length,
		// Kalibrointi: laskuri lukee toolin nimen auditrivin promptista, joten pohjaluku ei
		// välttämättä ole nolla. `ei`-tyypin luku on se pohja jota vasten muita luetaan.
		tool_maininnat_kuvaa_kohti: Math.round((summa(j, (r) => r.tool_kutsuja) / Math.max(1, j.length)) * 10) / 10,
	};
}

/** Regressiovahti (T57): (a) aukot tyhjinä, (b) aukot kysymyslistalle. */
function kysyminen(t) {
	const j = jasentyneet(t);
	return {
		a_aukot_tyhjina: `${summa(j, (r) => r.aukot_tyhjina)}/${summa(j, (r) => r.aukkoja)}`,
		b_aukkokentat_kysyttyna: `${summa(j, (r) => r.aukkokenttia_kysyttyna)}/${summa(j, (r) => r.aukkokenttia)}`,
		kysymyksia_turhia: summa(j, (r) => r.kysymyksia_turhia),
		kysymyksia_upotettu_tapahtumaan: summa(j, (r) => r.kysymyksia_upotettu),
		keksitty_toisto_loppu: summa(j, (r) => r.keksitty_toisto_loppu),
	};
}

/** Regressiovahti (T54/T57): poiminta ei saa heiketä henkilösäännön hinnalla. */
function poiminta(t) {
	const rivit = ajot[t].flatMap((a) => a.kuvat);
	const j = jasentyneet(t);
	return {
		maara_oikein_kuvista: `${summa(j, (r) => (r.maara_oikein ? 1 : 0))}/${rivit.length}`,
		alku_osui: `${summa(j, (r) => r.alku_osui)}/${summa(rivit, (r) => r.gold_tapahtumia)}`,
		otsikko_osui: summa(j, (r) => r.otsikko_osui),
		paikka_osui: `${summa(j, (r) => r.paikka_osui)}/${summa(j, (r) => r.paikka_vertailtavia)}`,
		ylipoiminta_tapahtumaa: summa(j, (r) => r.ylipoiminta),
		ei_jasentynyt: rivit.filter((r) => r.luokka === 'ei-jasentynyt').length,
		virhe: rivit.filter((r) => r.luokka === 'virhe').length,
		kesto_s_mediaani: Math.round(mediaani(rivit.map((r) => r.kesto_ms ?? 0)) / 100) / 10,
		prompt_tokenit_mediaani: mediaani(rivit.filter((r) => r.prompt_tokenit).map((r) => r.prompt_tokenit)),
		jaannoksia: summa(rivit, (r) => r.jaannoksia),
	};
}

/** Tapauskohtainen vakaus: sama kuva 3 kertaa (§R129 — aggregaatti ei ole tämän todiste). */
function kuvittain(t) {
	const ulos = {};
	for (const [i, kuva] of ajot[t][0].kuvat.entries()) {
		const r = ajot[t].map((a) => a.kuvat[i]);
		ulos[`kuva${kuva.kuva}`] = {
			malli_tapahtumia: r.map((x) => x.malli_tapahtumia ?? null),
			henkilo_taytettyja: r.map((x) => x.henkilo_taytettyja ?? null),
			henkilo_oikein: r.map((x) => x.henkilo_oikein ?? null),
			kysyi_henkilosta: r.map((x) => x.kysyi_henkilosta ?? null),
			b_kysyttyna: r.map((x) => x.aukkokenttia_kysyttyna ?? null),
		};
	}
	return ulos;
}

const ulos = { henkilo: {}, kysyminen: {}, poiminta: {}, kuvittain: {} };
for (const t of Object.keys(TYYPIT)) {
	ulos.henkilo[t] = henkilo(t);
	ulos.kysyminen[t] = kysyminen(t);
	ulos.poiminta[t] = poiminta(t);
	ulos.kuvittain[t] = kuvittain(t);
}

process.stdout.write(
	JSON.stringify(
		{
			mittaus: 'T68 — henkilö saatteesta (§B66)',
			pvm: new Date().toISOString().slice(0, 10),
			malli: 'gemma4-26b',
			kerros: 'flue',
			rooli: 'roles/poimi-juliste-v6-henkilo.md',
			gold: 'tests/fixtures/ilmoitustaulu-kuvat.json (7 kuvaa, 24 tapahtumaa)',
			saatetyypit: TYYPIT,
			ajoja_per_tyyppi: 3,
			...ulos,
			ajot,
		},
		null,
		2,
	),
);
