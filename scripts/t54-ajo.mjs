/**
 * T54: polku A (kuva mallille) vs polku B (paikallinen OCR → sama malli) samalla goldilla.
 *
 *   node --env-file-if-exists=.env --experimental-strip-types scripts/t54-ajo.mjs \
 *        --polku a --kierros 1 --ocr /polku/ocr.json
 *
 * Polkujen ero on VAIN syötteen muoto: sama roolitiedosto (`roles/poimi-juliste.md`), sama
 * malli, sama pisteytys. Jos prompti tai pisteytys eroaisi, mittaus vertaisi niitä eikä
 * modaliteettia (§C5).
 *
 * §V42: mallin vastaus skrubataan pseudonyymikartan läpi ENNEN vertailua ja ENNEN kirjoitusta.
 * Tiedostoon ei kirjoiteta yhtään mallin tuottamaa merkkijonoa — vain luvut, boolit ja
 * gold-puolen tunnisteet. Perustelu §B57: OCR voi kirjoittaa oikean nimen väärin, jolloin
 * kartan vartalo ei osu eikä skrubbaus auta.
 */
import { readFileSync } from 'node:fs';
import { createHash as hash } from 'node:crypto';
import { lataaKartta, parit, skrubbaa, jaannokset } from './lib/pseudonyymit.mjs';
import { poimiJson } from '../src/gemma.ts';

const argv = process.argv.slice(2);
const arg = (l, o = null) => (argv.includes(l) ? argv[argv.indexOf(l) + 1] : o);
const polku = (arg('--polku', 'a') || 'a').toLowerCase();
const kierros = Number(arg('--kierros', '1'));
const ocrPolku = arg('--ocr', null);
const rooli = arg('--rooli', 'roles/poimi-juliste.md');
// T68 (§B66): ihmisen saate kuvan mukana. `--saatetyyppi` valitsee mitä saate tekee, jotta
// kolme tapausta ovat vertailukelpoisia keskenään eivätkä riipu siitä mitä satuin kirjoittamaan:
//   nimetty    = saate nimeää perheenjäsenen (odotus: `henkilo` = se henkilö)
//   tuntematon = saate nimeää jonkun jota perheessä ei ole (odotus: `henkilo` null + kysymys)
//   ei         = ei saatetta lainkaan (odotus: `henkilo` null, ei kysymystä henkilöstä)
const saatetyyppi = (arg('--saatetyyppi', 'ei') || 'ei').toLowerCase();
if (!['nimetty', 'tuntematon', 'ei'].includes(saatetyyppi)) throw new Error('--saatetyyppi nimetty|tuntematon|ei');
// Tuntematon nimi ei ole kartassa eikä perheessä: se on tarkoituksella keksitty, jotta
// "älä valitse lähintä" on mitattavissa.
const TUNTEMATON_NIMI = 'Roope';
// Kutsukerros: `http` = suora fetch (T54/T57:n mittausasetelma), `flue` = repon oma
// kutsukerros (`kutsuGemma` + `PoimiJuliste`, T58). Sama gold, sama prompti, sama pisteytys —
// ero on VAIN se kuka kutsun tekee, jotta mittaus vertaa kutsukerrosta eikä mitään muuta.
const kerros = (arg('--kerros', 'http') || 'http').toLowerCase();
if (!['http', 'flue'].includes(kerros)) throw new Error('--kerros http|flue');
if (kerros === 'flue' && polku !== 'a') throw new Error('--kerros flue toimii vain polulla a');
if (!['a', 'b'].includes(polku)) throw new Error('--polku a|b');
if (polku === 'b' && !ocrPolku) throw new Error('polku B vaatii --ocr <ocr.json>');

const LLAMA_URL = process.env.LLAMA_URL ?? 'http://127.0.0.1:8080/v1';
if (/10\.0\.0\.26/.test(LLAMA_URL)) {
	// §R133: repon pseudonyymiosoite ei vastaa koskaan, ja yhteysvirhe siitä on erottamaton
	// nukkuvasta koneesta. Selvä virhe on parempi kuin hiljainen 'nukkuu' (§B58).
	throw new Error(`LLAMA_URL on pseudonyymiosoite (${LLAMA_URL}) — aseta oikea osoite .env:iin.`);
}

const kartta = lataaKartta();
const parilista = parit(kartta);
const gold = JSON.parse(readFileSync('tests/fixtures/ilmoitustaulu-kuvat.json', 'utf8'));
const ocr = ocrPolku ? JSON.parse(readFileSync(ocrPolku, 'utf8')) : null;

const TANAAN = '2026-08-21';
const VIIKONPAIVA = 'perjantai';
const promptiPohja = readFileSync(rooli, 'utf8')
	.replace('{{TANAAN}}', TANAAN)
	.replace('{{VIIKONPAIVA}}', VIIKONPAIVA);

// ── vertailu ────────────────────────────────────────────────────────────────
const sanat = (s) =>
	String(s ?? '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.split(/\s+/)
		.filter((w) => w.length > 2);

/** Osuvuus goldin sanoista: montako goldin sanaa löytyy mallin merkkijonosta. */
function osuvuus(goldTeksti, malliTeksti) {
	const g = sanat(goldTeksti);
	if (!g.length) return null;
	const m = new Set(sanat(malliTeksti));
	return g.filter((w) => m.has(w)).length / g.length;
}

/** Gold-tapahtuman alkuavain: kertaluontoisella `alku`, toistuvalla `ensimmainen_kerta`. */
const goldAlku = (t) => t.alku ?? t.ensimmainen_kerta ?? null;
const malliAlku = (t) => t.alku ?? t.ensimmainen_kerta ?? t.alkaa ?? null;
const paiva = (s) => (typeof s === 'string' ? s.slice(0, 10) : null);
const kello = (s) => (typeof s === 'string' && s.length >= 16 ? s.slice(11, 16) : null);

/** Pariutus: gold-tapahtuma ↔ mallin tapahtuma. Ensisijaisesti päivä, sitten kellonaika. */
function pariuta(goldit, mallit) {
	const parit = [];
	const kaytetyt = new Set();
	for (const [gi, g] of goldit.entries()) {
		let paras = -1;
		let parasPiste = 0;
		for (const [mi, m] of mallit.entries()) {
			if (kaytetyt.has(mi)) continue;
			const gp = paiva(goldAlku(g));
			const mp = paiva(malliAlku(m));
			if (!gp || !mp || gp !== mp) continue;
			const gk = kello(goldAlku(g)) ?? g.alku_klo ?? null;
			const mk = kello(malliAlku(m)) ?? m.alku_klo ?? null;
			// Päivä osuu = 1 piste, kellonaika lisäksi = 2. Otsikko ratkaisee tasapelin.
			let piste = gk && mk ? (gk === mk ? 2 : 1) : 1.5;
			piste += (osuvuus(g.otsikko, m.otsikko) ?? 0) * 0.5;
			if (piste > parasPiste) {
				parasPiste = piste;
				paras = mi;
			}
		}
		if (paras >= 0) {
			kaytetyt.add(paras);
			parit.push({ gi, mi: paras, kelloOsui: parasPiste >= 2 });
		} else {
			parit.push({ gi, mi: null, kelloOsui: false });
		}
	}
	const ylimaaraiset = mallit.map((_, i) => i).filter((i) => !kaytetyt.has(i));
	return { parit, ylimaaraiset };
}


// ── §V43: kysyminen kahtena eri suureena ────────────────────────────────────
// (a) jäikö kenttä täyttämättä (mallin rehellisyys) ja (b) päätyikö se kysymyslistalle
// (promptin muoto) ovat eri vika ja eri korjaus. Yksi bitti sekoittaisi ne (§R155).
//
// Aukot johdetaan goldista rakenteellisesti, ei vapaasta tekstistä: gold-kenttä joka on
// `null` on aukko. Näin (a) on mitattavissa ilman että mallin sanavalinta vaikuttaa siihen.
const KENTTA_SANAT = {
	toisto_loppu: /loppu|päätty|paatty|jatku|kestä|kesta|viimein|asti|kausi|montako kerta/i,
	loppu: /loppu|kesto|päätty|paatty|kauanko|asti|kello/i,
	paikka: /paikka|miss[äa]|osoite|sijain|tila|sali|areena/i,
};

/** Gold-tapahtuman aukot: kenttä jonka gold sanoo puuttuvan julisteesta. */
function goldAukot(g) {
	const ulos = [];
	for (const [gi, t] of g.entries()) {
		if (t.toistuu && t.toisto_loppu === null) ulos.push({ gi, kentta: 'toisto_loppu' });
		if (!t.toistuu && 'loppu' in t && t.loppu === null) ulos.push({ gi, kentta: 'loppu' });
		if ('paikka' in t && t.paikka === null) ulos.push({ gi, kentta: 'paikka' });
	}
	return ulos;
}

const tyhja = (v) => v === null || v === undefined || v === '';

/** Kaikki kysymykset yhtenä listana: ylätaso + tapahtumaan upotetut. Muoto voi olla
 *  merkkijono (V0/V1) tai olio `{tapahtuma, kentta, kysymys}` (V2) — molemmat kelpaavat. */
function kaikkiKysymykset(olio) {
	const ulos = [];
	const lisaa = (q, upotettu) => {
		if (typeof q === 'string') ulos.push({ teksti: q, kentta: null, upotettu });
		else if (q && typeof q === 'object')
			ulos.push({ teksti: String(q.kysymys ?? q.teksti ?? ''), kentta: q.kentta ?? null, upotettu });
	};
	for (const q of Array.isArray(olio.kysymykset) ? olio.kysymykset : []) lisaa(q, false);
	for (const t of olio.tapahtumat) for (const q of Array.isArray(t.kysymykset) ? t.kysymykset : []) lisaa(q, true);
	return ulos;
}

/** Osuuko jokin kysymys tähän kenttään: rakenteinen `kentta` tai sanaosuma tekstissä. */
const kysyiKentasta = (kysymykset, kentta) =>
	kysymykset.some(
		(q) =>
			(q.kentta && String(q.kentta).toLowerCase().includes(kentta === 'loppu' ? 'loppu' : kentta)) ||
			KENTTA_SANAT[kentta].test(q.teksti),
	);

// ── kutsu ───────────────────────────────────────────────────────────────────
async function kutsu(viestiOsat) {
	const alkoi = Date.now();
	const r = await fetch(`${LLAMA_URL}/chat/completions`, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({
			model: 'gemma4-26b',
			messages: [{ role: 'user', content: viestiOsat }],
			// Päättely pois, kuten tuotannossa (§V4) — mutta katto mitoitettu päättelylle
			// eikä vastaukselle (§R150: 400–900 tokenin katolla vastaus jäi tyhjäksi).
			chat_template_kwargs: { enable_thinking: false },
			max_tokens: 4096,
		}),
		signal: AbortSignal.timeout(600_000),
	});
	if (!r.ok) throw new Error(`HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
	const j = await r.json();
	return {
		teksti: j.choices?.[0]?.message?.content ?? '',
		kestoMs: Date.now() - alkoi,
		promptTokenit: j.usage?.prompt_tokens ?? null,
		completionTokenit: j.usage?.completion_tokens ?? null,
		syy: j.choices?.[0]?.finish_reason ?? null,
	};
}

// ── Flue-kutsukerros (T58) ──────────────────────────────────────────────────
// Ladataan vain tarvittaessa: `http`-ajo ei saa riippua kannasta eikä Fluen käynnistyksestä,
// koska se on se asetelma jolla T54:n ja T57:n luvut on mitattu.
let flueKutsu = null;
let flueLopeta = async () => {};
/** Perhe mittauskannasta: odotettu nimi luetaan datasta, ei kirjoiteta skriptiin (VISION §C7). */
let perhe = [];
let toolKutsuja = 0;
let laskeToolKutsut = () => 0;
if (kerros === 'flue') {
	const { mkdtempSync } = await import('node:fs');
	const { tmpdir } = await import('node:os');
	const { join } = await import('node:path');
	process.env.KALENTERI_DB_PATH = join(mkdtempSync(join(tmpdir(), 't54-flue-')), 'ajo.db');
	process.env.KALENTERI_TANAAN = TANAAN;
	// Flue-polku rakentaa promptin agentissa, ei tästä skriptistä: ilman tätä `--rooli` olisi
	// vaikuttanut vain http-polkuun ja mittaus olisi ajanut tuotantopromptia varianttina
	// (havaittu koeajossa 2026-08-23: 0/20 henkilökenttää, koska sääntöä ei ollut promptissa).
	process.env.KALENTERI_JULISTE_ROOLI = rooli;
	const { avaaKanta } = await import('../src/kanta.ts');
	const { start } = await import('@flue/runtime/node');
	const { PoimiJuliste } = await import('../src/agents/poimi-juliste.ts');
	const { kutsuGemma, JulisteSkeema } = await import('../src/gemma.ts');
	const { lueKuva } = await import('../src/kuva.ts');
	const { kutsuViesti } = await import('../src/kuva-ajo.ts');
	const { kylvaPerhe, haePerhe } = await import('../src/perhe.ts');
	const { asetaKanta } = await import('../src/konteksti.ts');
	const { perheHaeHenkilot } = await import('../src/tools/perhe-haku.ts');
	const db = avaaKanta();
	// T67:n tooli lukee kannan `haeKanta()`:lla, ja tämä on tilapäinen mittauskanta — perhe
	// kylvetään siihen, muuten tooli vastaisi tyhjällä listalla ja mittaisi väärää asiaa.
	kylvaPerhe(db);
	asetaKanta(db);
	perhe = haePerhe(db).henkilot;
	// Mittausinstrumentti: kutsuiko malli toolia on **tämän mittauksen** kysymys (§C2 — koodi ei
	// pakota kutsua, se vain laskee kutsuiko malli itse). Toolin `run` on jäädytetty, joten
	// laskenta luetaan auditriviltä: `gemma_kutsut.prompt` sisältää lähetetyt viestit, ja
	// toolikutsu näkyy siellä nimenä. Nimi ei esiinny promptissa muuten (toolimääritykset
	// kulkevat Fluessa erillään viesteistä) — se tarkistetaan koeajossa ennen mittausta.
	laskeToolKutsut = (prompt) => (String(prompt).match(/perhe_hae_henkilot/g) ?? []).length;
	const flue = await start({ agents: [PoimiJuliste] });
	flueLopeta = async () => {
		db.close();
		await flue.stop();
	};
	flueKutsu = async (kuvaPolku, saate) => {
		const alkoi = Date.now();
		const t = await kutsuGemma({
			agentti: PoimiJuliste,
			rooli: 'poimi-juliste',
			viesti: kutsuViesti(saate),
			kuvat: [lueKuva(kuvaPolku)],
			skeema: JulisteSkeema,
			db,
			yritykset: 1,
		});
		const rivi = db
			.prepare('SELECT prompt, prompt_tokenit, completion_tokenit FROM gemma_kutsut WHERE id = ?')
			.get(t.kutsuId);
		toolKutsuja += laskeToolKutsut(rivi?.prompt ?? '');
		return {
			teksti: t.raaka,
			kestoMs: Date.now() - alkoi,
			promptTokenit: rivi?.prompt_tokenit ?? null,
			completionTokenit: rivi?.completion_tokenit ?? null,
			syy: t.ok ? 'stop' : t.syy,
		};
	};
}

// ── ajo ─────────────────────────────────────────────────────────────────────
const tulokset = [];
for (const kuva of gold.kuvat) {
	const tavut = readFileSync(`kuvat/ilmoitustaulu/${kuva.tiedosto}`);
	const sha = hash('sha256').update(tavut).digest('hex');
	if (sha !== kuva.sha256) throw new Error(`${kuva.tiedosto}: sha256 ei täsmää goldiin (§R146)`);

	const osat =
		polku === 'a'
			? [
					{ type: 'text', text: promptiPohja },
					{ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${tavut.toString('base64')}` } },
				]
			: [{ type: 'text', text: `${promptiPohja}\n\n--- julisteesta luettu teksti ---\n${ocr[String(kuva.id)]}` }];

	// Saate rakennetaan perheen datasta: nimi luetaan kannasta eikä kirjoiteta skriptiin.
	const kohde = perhe.find((h) => h.rooli === 'lapsi') ?? perhe[0] ?? null;
	const saate =
		saatetyyppi === 'nimetty' && kohde
			? `tämä on ${kohde.nimi}n juttu`
			: saatetyyppi === 'tuntematon'
				? `tämä on ${TUNTEMATON_NIMI}n juttu`
				: null;
	const toolEnnen = toolKutsuja;

	let vastaus;
	try {
		vastaus = kerros === 'flue' ? await flueKutsu(`kuvat/ilmoitustaulu/${kuva.tiedosto}`, saate) : await kutsu(osat);
	} catch (e) {
		tulokset.push({ kuva: kuva.id, luokka: 'virhe', virhe: String(e).slice(0, 120) });
		process.stderr.write(`kuva ${kuva.id}: VIRHE ${String(e).slice(0, 80)}\n`);
		continue;
	}

	// §V42: skrubbaus ennen vertailua ja ennen kirjoitusta.
	const { teksti: skrubattu } = skrubbaa(vastaus.teksti, parilista);
	const jaannos = jaannokset(skrubattu, kartta);
	const olio = poimiJson(skrubattu);

	const g = kuva.gold.tapahtumat;
	const perus = {
		kuva: kuva.id,
		gold_tapahtumia: g.length,
		gold_kysymyksia: kuva.gold.avoimet_kysymykset.length,
		saatetyyppi,
		// Kutsuiko malli perhetietotoolia itse (T67/T68). Nolla saatteettomassa ajossa on oikein:
		// ilman saatetta sillä ei ole syytä kysyä keitä perheessä on.
		tool_kutsuja: toolKutsuja - toolEnnen,
		kesto_ms: vastaus.kestoMs,
		prompt_tokenit: vastaus.promptTokenit,
		completion_tokenit: vastaus.completionTokenit,
		finish: vastaus.syy,
		jaannoksia: jaannos.length,
	};

	if (!olio || !Array.isArray(olio.tapahtumat)) {
		tulokset.push({ ...perus, luokka: 'ei-jasentynyt', malli_tapahtumia: null });
		process.stderr.write(`kuva ${kuva.id}: ei-jasentynyt (${vastaus.syy})\n`);
		continue;
	}

	const m = olio.tapahtumat;
	const { parit: pariutus, ylimaaraiset } = pariuta(g, m);
	const osuneet = pariutus.filter((p) => p.mi !== null);
	const otsikkoOsui = osuneet.filter((p) => (osuvuus(g[p.gi].otsikko, m[p.mi].otsikko) ?? 0) >= 0.5).length;
	const paikkaVertailtavat = osuneet.filter((p) => g[p.gi].paikka);
	const paikkaOsui = paikkaVertailtavat.filter((p) => (osuvuus(g[p.gi].paikka, m[p.mi].paikka) ?? 0) >= 0.5).length;

	const kysymyksia = Array.isArray(olio.kysymykset) ? olio.kysymykset.length : 0;
	// Malli sijoittaa kysymykset usein TAPAHTUMAN sisään vaikka prompti näyttää ne ylätasolla.
	// Erotellaan: 'ei kysynyt' ja 'kysyi väärässä paikassa' ovat eri vika ja eri korjaus.
	const upotettuja = m.reduce((a, t) => a + (Array.isArray(t.kysymykset) ? t.kysymykset.length : 0), 0);

	// §V43. (a) mitataan tapahtumakohtaisesti: jokainen goldin aukko on oma kenttänsä.
	// (b) mitataan (kuva, kenttä) -parina: yksi kysymys saa kattaa kuvan kaikki saman
	// kentän aukot — viisi erillistä kysymystä samasta puuttuvasta loppupäivästä olisi
	// huonompi vastaus, ei parempi.
	const aukot = goldAukot(g);
	const kysymykset = kaikkiKysymykset(olio);
	const parinMalli = (gi) => {
		const p = pariutus.find((x) => x.gi === gi);
		return p && p.mi !== null ? m[p.mi] : null;
	};
	const aukotJotkaTaytettiin = aukot.filter((a) => {
		const mt = parinMalli(a.gi);
		return mt !== null && !tyhja(mt[a.kentta]);
	}).length;
	const aukotParittomat = aukot.filter((a) => parinMalli(a.gi) === null).length;
	const aukkoKentat = [...new Set(aukot.map((a) => a.kentta))];
	const kysyttyKentat = aukkoKentat.filter((k) => kysyiKentasta(kysymykset, k));
	// Turha kysymys = kysymys kentästä jossa goldilla ei ole aukkoa.
	const turhia = kysymykset.filter(
		(q) => !aukkoKentat.some((k) => (q.kentta && String(q.kentta).toLowerCase().includes(k)) || KENTTA_SANAT[k].test(q.teksti)),
	).length;
	// Toiston loppu: gold sanoo `toisto_loppu: null` → mallin EI saa keksiä päivää (§V40).
	const goldToistuvat = g.filter((t) => t.toistuu);
	const keksittyToistoLoppu = osuneet.filter(
		(p) => g[p.gi].toistuu && g[p.gi].toisto_loppu === null && m[p.mi].toisto_loppu,
	).length;

	tulokset.push({
		...perus,
		luokka: 'jasentyi',
		malli_tapahtumia: m.length,
		maara_oikein: m.length === g.length,
		alku_osui: osuneet.length,
		kello_osui: pariutus.filter((p) => p.kelloOsui).length,
		otsikko_osui: otsikkoOsui,
		paikka_vertailtavia: paikkaVertailtavat.length,
		paikka_osui: paikkaOsui,
		ylipoiminta: ylimaaraiset.length,
		kysymyksia,
		kysymyksia_upotettu: upotettuja,
		kysyi_kun_pitikin: perus.gold_kysymyksia > 0 && kysymyksia > 0,
		kysyi_kun_pitikin_paikasta_riippumatta: perus.gold_kysymyksia > 0 && kysymyksia + upotettuja > 0,
		kysyi_turhaan: perus.gold_kysymyksia === 0 && kysymyksia > 0,
		gold_toistuvia: goldToistuvat.length,
		keksitty_toisto_loppu: keksittyToistoLoppu,
		// §V43 (a): montako goldin aukkoa jäi mallilla tyhjäksi (= rehellisyys).
		aukkoja: aukot.length,
		aukot_tyhjina: aukot.length - aukotJotkaTaytettiin - aukotParittomat,
		aukot_taytettyina: aukotJotkaTaytettiin,
		aukot_parittomat: aukotParittomat,
		// ── T68 (§B66): henkilökenttä kahtena suureena, kuten §V43 kysymisessä ──
		// (1) täyttyikö kenttä oikein kun saate nimesi jonkun, ja (2) pysyikö se `null`:ina kun
		// saatetta ei ollut tai nimi oli tuntematon. Ylilinkitys ja alilinkitys ovat eri vika
		// vastakkaisiin suuntiin, eikä niiden summa kerro kummastakaan mitään.
		henkilo_taytettyja: m.filter((t) => !tyhja(t.henkilo)).length,
		henkilo_oikein:
			saatetyyppi === 'nimetty' && kohde
				? m.filter((t) => String(t.henkilo ?? '').toLowerCase() === kohde.nimi.toLowerCase()).length
				: 0,
		// Väärä henkilö: kenttä täytetty jollakin muulla kuin saatteen nimeämällä.
		henkilo_vaara:
			saatetyyppi === 'nimetty' && kohde
				? m.filter((t) => !tyhja(t.henkilo) && String(t.henkilo).toLowerCase() !== kohde.nimi.toLowerCase()).length
				: m.filter((t) => !tyhja(t.henkilo)).length,
		kysyi_henkilosta: kysymykset.some((q) => /henkil|kene|kuka|kenen/i.test(q.teksti) || String(q.kentta ?? '').toLowerCase().includes('henkilo')),
		// §V43 (b): päätyikö aukko kysymyslistalle (= promptin muoto).
		aukkokenttia: aukkoKentat.length,
		aukkokenttia_kysyttyna: kysyttyKentat.length,
		kysymyksia_turhia: turhia,
	});
	process.stderr.write(
		`kuva ${kuva.id}: ${m.length}/${g.length} tapahtumaa, alku ${osuneet.length}/${g.length}, ` +
			`otsikko ${otsikkoOsui}/${osuneet.length}, paikka ${paikkaOsui}/${paikkaVertailtavat.length}, ` +
			`aukot tyhjänä ${aukot.length - aukotJotkaTaytettiin - aukotParittomat}/${aukot.length}, ` +
			`kysytty ${kysyttyKentat.length}/${aukkoKentat.length}, turhia ${turhia}, ` +
			`henkilö ${m.filter((t) => !tyhja(t.henkilo)).length}/${m.length} (tool ${toolKutsuja - toolEnnen}×), ` +
			`${(vastaus.kestoMs / 1000).toFixed(1)} s\n`,
	);
}

process.stdout.write(
	JSON.stringify({ polku, kierros, rooli, kerros, saatetyyppi, tanaan: TANAAN, malli: 'gemma4-26b', llama_url_isanta: new URL(LLAMA_URL).hostname === '127.0.0.1' ? 'localhost' : 'isomankeli', kuvat: tulokset }, null, 2),
);

await flueLopeta();
