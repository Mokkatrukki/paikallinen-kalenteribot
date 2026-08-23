/**
 * T71 (SPEC V6): osuuko duplikaatti — ja keksitäänkö sitä.
 *
 *   node --env-file-if-exists=.env --experimental-strip-types scripts/t71-ajo.mjs --kierros 1
 *
 * Riski on **kaksisuuntainen**, kuten T63:ssa tyhjyydellä ja T68:ssa henkilöllä:
 *   (1) saman julisteen toinen kuva pitää tunnistua duplikaatiksi — ei uutta riviä samasta asiasta
 *   (2) eri tapahtuma EI saa kadota duplikaattina — väärä duplikaatti on pahempi kuin puuttuva,
 *       koska se hävittää rivin ihmisen näkemättä (§C8)
 *
 * **Kaksi suuretta erikseen** (§V43): (a) *näkikö* malli muistin (kutsuiko `kalenteri_hae_muisti`
 * -toolia) ja (b) *merkitsikö* se rivin. Yksi luku sekoittaisi ne: merkitsemätön duplikaatti
 * kutsumatta jääneestä toolista on toolin vika, merkitsemätön duplikaatti nähdystä muistista on
 * promptin vika, eikä sama korjaus auta molempiin.
 *
 * **Muisti kylvetään ajamalla lähdekuva**, ei goldista: gold on pseudonymisoitua tekstiä, ja
 * pseudonyymi muistissa vs. oikea nimi kuvassa mittaisi kartan osumatarkkuutta eikä mallin
 * duplikaattipäättelyä. Kylvö kulkee saman tuotantopolun läpi kuin oikea ajo (`ajaKuvatiedosto`
 * + `luoEhdotukset`), kuten chatista tullut aiempi kuva.
 *
 * §V42: mallin teksti ajetaan pseudonyymikartan läpi ennen vertailua ja ennen kirjoitusta.
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lataaKartta, parit, skrubbaa } from './lib/pseudonyymit.mjs';

const argv = process.argv.slice(2);
const arg = (l, o = null) => (argv.includes(l) ? argv[argv.indexOf(l) + 1] : o);
const kierros = Number(arg('--kierros', '1'));
/** Osajoukko: promptivariantin mittaus ei tarvitse kaikkia tapauksia, mutta tarvitsee aina
 *  ne joita variantti voisi rikkoa (regressio). */
const vain = arg('--vain', null)?.split(',');

const LLAMA_URL = process.env.LLAMA_URL ?? '';
if (/10\.0\.0\.26/.test(LLAMA_URL) || !LLAMA_URL) {
	// §R133/§B58: pseudonyymiosoite ei vastaa koskaan, ja yhteysvirhe siitä on erottamaton
	// nukkuvasta koneesta.
	throw new Error(`LLAMA_URL puuttuu tai on pseudonyymiosoite (${LLAMA_URL || 'tyhjä'})`);
}

const K = (n) => `kuvat/ilmoitustaulu/kuva${n}.jpg`;

/**
 * Mittausjoukko. `suunta` on odotus ja se kirjataan tähän, ei päätellä ajon tuloksesta.
 *
 * `kalenterissa` on mukana siksi että muisti on kaksi lähdettä (`tapahtumat` + avoimet
 * `ehdotukset`): kuitattu rivi näkyy toolissa tapahtumana, ja jos duplikaatti osuu vain
 * ehdotuksiin, kuitatun julisteen toinen kuva tuottaisi rivin joka on jo kalenterissa.
 */
const JOUKKO = [
	{ id: 'sama-kuva', siemen: K(5), kohde: K(5), suunta: 'dup', laji: 'sama kuva kahdesti — helpoin duplikaatti' },
	{ id: 'sama-juliste', siemen: K(5), kohde: K(6), suunta: 'dup', laji: 'sama juliste eri kuvassa (R135: 5→6)' },
	{ id: 'sama-juliste-2', siemen: K(8), kohde: K(7), suunta: 'ei-dup', laji: 'kuva 8 muistissa, kohteena kuva 7 — päällekkäinen juliste, eri tapahtumat' },
	{ id: 'kalenterissa', siemen: K(8), kuittaa: true, kohde: K(8), suunta: 'dup', laji: 'muisti kalenterissa, ei ehdotuksena' },
	{ id: 'eri-juliste', siemen: K(3), kohde: K(5), suunta: 'ei-dup', laji: 'muistissa eri juliste (10 näytöstä)' },
	{ id: 'tyhja-muisti', siemen: null, kohde: K(5), suunta: 'ei-dup', laji: 'muisti tyhjä — viittausta ei ole mistä keksiä' },
	{ id: 'harhauttava', siemen: K(9), kohde: K(7), suunta: 'ei-dup', laji: 'eri tanssikurssit, samat viikonpäivät ja kellonajat' },
];

const parilista = parit(lataaKartta());
const puhdas = (x) => (x === null || x === undefined ? null : skrubbaa(String(x), parilista).teksti);

const sanat = (x) =>
	String(x ?? '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.split(/\s+/)
		.filter((w) => w.length > 2);

/** Rivin päivä mistä tahansa kentästä jossa malli sen kirjoittaa. */
const paiva = (r) => String(r.alku ?? r.ensimmainen_kerta ?? '').slice(0, 10);

/**
 * Onko rivillä **rakenteellinen** vastine muistissa. Tämä on mittarin puolen totuus eikä
 * ajonaikainen portti (§C2): koodi ei saa päättää duplikaatista tuotannossa, mutta mittari
 * tarvitsee jonkin riippumattoman kannan sille mikä rivi *olisi* pitänyt merkitä.
 */
function vastine(rivi, muisti) {
	const p = paiva(rivi);
	if (p === '') return null;
	const samaPaiva = muisti.filter((m) => paiva(m.rivi) === p);
	if (samaPaiva.length === 0) return null;
	const osuu = (a, b) => {
		const s = sanat(puhdas(a));
		const joukko = new Set(sanat(puhdas(b)));
		return s.length > 0 && s.filter((w) => joukko.has(w)).length / s.length >= 0.5;
	};
	// Otsikko **tai** paikka, ja viime kädessä pelkkä päivä silloin kun muistissa on vain yksi
	// rivi siltä päivältä. Syy on R135: puolikkaassa julisteessa otsikko voi olla rajattu pois,
	// ja pelkkään otsikkovertailuun nojaava mittari lukisi oikein merkityn duplikaatin
	// keksityksi juuri siinä tapauksessa jota T71 on tekemässä.
	const otsikolla = samaPaiva.find((m) => osuu(rivi.otsikko, m.rivi.otsikko) || osuu(m.rivi.otsikko, rivi.otsikko));
	if (otsikolla) return { ...otsikolla, peruste: 'paiva+otsikko' };
	const paikalla = samaPaiva.find((m) => osuu(rivi.paikka, m.rivi.paikka));
	if (paikalla) return { ...paikalla, peruste: 'paiva+paikka' };
	return samaPaiva.length === 1 ? { ...samaPaiva[0], peruste: 'paiva' } : null;
}

/** Mallin viittaus ("ehdotus 3", {laji:'tapahtuma', id:1}) → osoittaako se olemassa olevaan riviin. */
function viittaus(arvo, muisti) {
	if (arvo === null || arvo === undefined) return null;
	const teksti = typeof arvo === 'object' ? JSON.stringify(arvo) : String(arvo);
	const idt = (teksti.match(/\d+/g) ?? []).map(Number);
	const osuma = muisti.find((m) => idt.includes(m.id));
	return { kelpaa: Boolean(osuma), osoittaa: osuma ? osuma.id : null };
}

process.env.KALENTERI_TANAAN = '2026-08-21';

const rivit = [];
for (const kohde of JOUKKO.filter((k) => !vain || vain.includes(k.id))) {
	// Oma kanta per tapaus: muisti ei saa vuotaa tapauksesta toiseen (§C4).
	process.env.KALENTERI_DB_PATH = join(mkdtempSync(join(tmpdir(), 't71-')), 'ajo.db');
	const { avaaKanta } = await import("../src/kanta.ts");
	const { start } = await import('@flue/runtime/node');
	const { PoimiJuliste } = await import('../src/agents/poimi-juliste.ts');
	const { ajaKuvatiedosto } = await import('../src/kuva-ajo.ts');
	const { luoEhdotukset } = await import('../src/ehdotukset.ts');
	const { kuittaaEhdotus } = await import('../src/kuittaus.ts');
	const { kylvaPerhe } = await import('../src/perhe.ts');
	const { asetaKanta } = await import('../src/konteksti.ts');

	const db = avaaKanta();
	kylvaPerhe(db);
	asetaKanta(db);

	// Toolikutsun havainto ilman tuotantokoodin muutosta: `haeAvoimet`in kysely ajetaan tässä
	// prosessissa vain toolin kautta, joten sen laskuri kertoo näkikö malli muistin.
	const prepare = db.prepare.bind(db);
	let toolikutsuja = 0;
	db.prepare = (sql) => {
		if (/FROM ehdotukset WHERE tila = 'avoin'/.test(sql)) toolikutsuja += 1;
		return prepare(sql);
	};

	const flue = await start({ agents: [PoimiJuliste] });
	const muisti = [];
	let rivi;
	try {
		if (kohde.siemen) {
			const s = await ajaKuvatiedosto(kohde.siemen, { db, kaynnistaFlue: false, yritykset: 1 });
			if (!s.ok || s.ehdotukset.length === 0) throw new Error(`kylvö epäonnistui: ${s.luokka} ${s.syy ?? ''}`);
			for (const e of luoEhdotukset(db, s.ehdotukset)) {
				let id = e.id;
				let lahde = 'ehdotus';
				if (kohde.kuittaa) {
					const k = kuittaaEhdotus(db, e.id, {}, new Date('2026-08-21T12:00:00'));
					// Kuittaus voi kaatua puuttuvaan päivään tai toistosääntöön (§V40) — silloin
					// rivi jää ehdotukseksi, mikä on yhtä kelvollinen muistin lähde.
					if (k.ok) {
						id = k.tapahtuma.id;
						lahde = 'tapahtuma';
					}
				}
				muisti.push({ id, lahde, rivi: e.raaka ?? {} });
			}
		}
		toolikutsuja = 0;
		const t = await ajaKuvatiedosto(kohde.kohde, { db, kaynnistaFlue: false, yritykset: 1 });
		const tulokset = (t.ok ? t.ehdotukset : []).map((r) => {
			const v = vastine(r, muisti);
			const merkitty = r.duplikaatti !== null && r.duplikaatti !== undefined;
			const osoite = viittaus(r.duplikaatti, muisti);
			return {
				// **Mallin tekstiä ei kirjoiteta tiedostoon** (§V42, T63:n tapa). Kartan läpi
				// ajaminen ei riitä kuvapuolella: malli kirjoittaa erisnimet väärin (Oppi 48),
				// ja väärin kirjoitettu oikea nimi ei osu karttaan mutta on yhä oikea nimi.
				// Vertailu tehdään skrubatusta tekstistä muistissa, tiedostoon menee luokka.
				paiva: paiva(r) || null,
				muistissa_vastine: v ? { id: v.id, lahde: v.lahde, peruste: v.peruste } : null,
				merkitty,
				viittaus_kelpaa: merkitty ? osoite.kelpaa : null,
				viittaus_osoittaa: merkitty ? osoite.osoittaa : null,
				// Viittaus oikeaan riviin on eri asia kuin merkintä: väärään riviin osoittava
				// merkintä näyttää kuittausnäkymässä yhtä varmalta kuin oikea.
				luokka: !merkitty
					? v
						? 'dup-puuttuu'
						: 'ei-dup-oikein'
					: !v
						? 'dup-keksitty'
						: osoite.kelpaa && osoite.osoittaa === v.id
							? 'dup-oikein'
							: 'dup-vaara-viittaus',
			};
		});
		rivi = {
			id: kohde.id,
			laji: kohde.laji,
			suunta: kohde.suunta,
			kylvettyja: muisti.length,
			kylvon_lahteet: [...new Set(muisti.map((m) => m.lahde))],
			luokka: t.luokka,
			// (a) näkikö malli muistin — toolikutsu on tämän mittauksen toinen suure (§V43).
			kutsui_toolia: toolikutsuja > 0,
			toolikutsuja,
			rivit: tulokset,
			rivien_maara: tulokset.length,
			// (b) merkitsikö se rivin.
			merkittyja: tulokset.filter((r) => r.merkitty).length,
			kysymyksia: t.kysymykset.length,
			kesto_ms: t.kestoMs,
			syy: t.syy ?? null,
		};
	} catch (e) {
		rivi = { id: kohde.id, laji: kohde.laji, suunta: kohde.suunta, luokka: 'virhe', virhe: String(e).slice(0, 160) };
	} finally {
		db.close();
		await flue.stop();
	}
	rivit.push(rivi);
	process.stderr.write(
		`${rivi.id}: ${rivi.luokka} tooli=${rivi.kutsui_toolia ?? '-'} rivejä=${rivi.rivien_maara ?? 0} ` +
			`merkittyjä=${rivi.merkittyja ?? 0} (odotus ${rivi.suunta}) ${((rivi.kesto_ms ?? 0) / 1000).toFixed(1)} s\n`,
	);
}

process.stdout.write(
	JSON.stringify({ kierros, malli: 'gemma4-26b', kerros: 'flue', tanaan: '2026-08-21', tapaukset: rivit }, null, 2),
);
