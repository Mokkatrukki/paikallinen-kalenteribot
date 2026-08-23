/**
 * T9: gold-joukon evalajuri **silmukka-agentin läpi** — se on T7:n jälkeen ainoa sisääntulo.
 *
 *   node --experimental-strip-types scripts/t9-eval.mjs [--kierrokset 1] [--viesti 16]
 *
 * Tuottaa uuden lähtötason. §R31/§R33/§R35/§R36:n luvut on mitattu poistuneella
 * `kasitteleViesti`-polulla, joten ne eivät ole tähän vertailukelpoisia (§B19) — ne ovat
 * historiaa, eivät tavoite.
 *
 * ## Miksi vaiheittain eikä yhtenä lukuna
 *
 * §R8: vanhan botin "52,2 %" ei kertonut mitä korjata. Sama vastaus voi olla oikea toiminto ja
 * väärä henkilölista (§B13), joten toiminto, aika, otsikko, henkilö ja portin verdikti
 * raportoidaan **erikseen**. Yhteislukua ei lasketa lainkaan: se olisi juuri se luku jonka takia
 * tämä ajuri on olemassa.
 *
 * ## Mitä kanava vastaa
 *
 * Kysyminen on kelvollinen lopputulos (§C4) muttei mittauksen loppu: jos kysymykseen ei koskaan
 * vastata, aika- ja otsikkovaiheet jäävät mittaamatta kaikilta epävarmoilta viesteiltä. Siksi
 * kanava vastaa **goldin mukaan**:
 *
 *   - `henkilo_varmuus` ≠ `unclear` → ihminen vastaa goldin henkilöillä (hän tietää kenestä on
 *     kyse; kysymys oli mallin epävarmuutta, ei ihmisen),
 *   - `henkilo_varmuus` = `unclear` → **ei vastausta**. Gold sanoo ettei ihminenkään tiedä, joten
 *     vastaus olisi keksittyä totuutta ja tekisi mittarista itseään kehuvan.
 *
 * Kysyminen itsessään kirjataan omana mittarinaan molemmissa tapauksissa.
 *
 * Lopputulos luetaan **kannasta**, ei mallin selostuksesta (§R34: malli voi kertoa luoneensa
 * tapahtuman jonka portti hylkäsi). Portin verdikti luetaan tarkkailijalla, koska hylkäys ei jätä
 * kantaan riviä — ilman sitä hylätty kirjoitus ja kysymys näyttäisivät identtisiltä.
 *
 * Tulostaa yhteenvedon stderriin ja JSONin stdoutiin:
 *   node --experimental-strip-types scripts/t9-eval.mjs > docs/mittaukset/t9.json
 */
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const luku = (lippu, oletus) => (argv.includes(lippu) ? Number(argv[argv.indexOf(lippu) + 1]) : oletus);
const kierrokset = luku('--kierrokset', 1);
const vainViesti = luku('--viesti', null);

const dir = mkdtempSync(join(tmpdir(), 't9-'));
process.env.KALENTERI_DB_PATH = join(dir, 't9.db');
delete process.env.GEMMA_STUB;

const { avaaKanta } = await import('../src/kanta.ts');
const { kylvaPerhe } = await import('../src/perhe.ts');
const { stubKanava } = await import('../src/kanava.ts');
const { asetaPorttiTarkkailija } = await import('../src/putki.ts');
const { start } = await import('@flue/runtime/node');
const { Silmukka } = await import('../src/agents/silmukka.ts');
const { ajaViesti } = await import('../src/cli.ts');

const gold = JSON.parse(readFileSync('tests/fixtures/vanhat-viestit.json', 'utf8'));

// Kuvaviestit rajataan pois: `gemma4-26b` on `input:['text']` (§B3). Monitapahtumaiset ja
// muutosviestit jäävät myös pois — T9:n rajaus on `yksi-tapahtuma`, ja niiden mittarit ovat eri
// (§B11 monitapahtumat, §R36 muutospolku ei kanna henkilölistaa lainkaan).
// Luokkasuodatin on **oletuksena pois päältä**. Aiemmin tässä luki kiinteä
// `luokka === 'yksi-tapahtuma'`, ja kun viestin 26 gold muutettiin `monta-tapahtumaa`ksi
// (2026-08-19), se putosi mittausjoukosta hiljaa — samalla kierroksella jolla sen jumia
// korjattiin. Mittausjoukko ei saa kutistua sen datan mukana jota se mittaa.
const luokat = argv.includes('--luokat') ? argv[argv.indexOf('--luokat') + 1].split(',') : null;
// Kuvaviestit rajataan pois **tekstin puuttumisen** perusteella, ei luokan: `tyyppi: 'image'`
// -rivien `teksti` on null ja putki kaatuisi NOT NULL -rajoitteeseen. Kuvasyöte on oma
// vaiheensa (§B3), ei tämän ajurin mitattavaa — mutta rajaus kirjataan tulokseen, jottei se
// katoa kuten luokkasuodatin katosi (Oppi 38).
const joukko = gold.viestit.filter(
	(v) => v.teksti && (!luokat || luokat.includes(v.gold.luokka)) && (!vainViesti || v.id === vainViesti),
);
const ohitetutKuvat = gold.viestit.filter((v) => !v.teksti).map((v) => v.id);

/**
 * Idempotenssitapaus: gold odottaa **ei uutta tapahtumaa**, koska viesti viittaa tapahtumaan joka
 * on jo kalenterissa aiemmasta viestistä (gold `tapahtumat: []` + `kohde_tapahtuma` asetettu).
 *
 * T9 ajaa jokaisen viestin **tyhjää kalenteria vasten**, jotta viestien välillä ei vuoda tilaa
 * (§R45). Siksi malli ei voi tietää tapahtuman olevan jo olemassa, ja "loi tapahtuman" on näissä
 * puolustettava vastaus. Ne lokeroidaan erikseen eikä lasketa virheeksi — sama ratkaisu kuin
 * §R36:n `muutos-ei-vertailukelpoinen`. Idempotenssi on oma mittauskohteensa joka vaatii
 * monivaiheisen asetelman, ei tämän ajurin lokeroa.
 */
const idempotenssi = (v) => v.gold.tapahtumat.length === 0 && v.gold.kohde_tapahtuma !== null;

const flue = await start({ agents: [Silmukka] });
const ajot = [];

// Osatulokset levylle heti. Gold-joukon ajo kestää minuutteja ja voi katketa (isomankeli, ulkoinen
// aikakatkaisu) — ilman tätä katkennut ajo hukkaa kaiken mitatun, ja mittaus jota ei uskalla
// keskeyttää houkuttelee ajamaan pienempiä joukkoja kuin pitäisi.
const osittain = process.env.T9_OSITTAIN ?? join(dir, 'osittain.jsonl');

/** Otsikko on "järkevä" jos se on olemassa eikä ole koko viesti sellaisenaan. */
function otsikkoJarkeva(otsikko, teksti) {
	const o = (otsikko ?? '').trim();
	if (o.length === 0 || o.length > 60) return false;
	return o.toLowerCase() !== teksti.trim().toLowerCase();
}

/**
 * Henkilövastaus vikatyypeittäin (kalenteri-gemma-skillin taulukko). `puuttuu` ja `keksitty` ovat
 * eri vikoja vastakkaisiin suuntiin, joten niiden summaa ei koskaan raportoida.
 */
function henkiloLuokka(saadut, odotetut, varmuus) {
	const a = [...saadut].sort().join(',');
	const b = [...odotetut].sort().join(',');
	if (varmuus === 'unclear') return saadut.length === 0 ? 'unclear-oikein' : 'keksitty';
	if (saadut.length === 0) return 'puuttuu';
	return a === b ? 'oikein' : 'vaara';
}

try {
	for (const v of joukko) {
		for (let k = 1; k <= kierrokset; k++) {
			// Oma tyhjä kanta per ajo: edellisen viestin tapahtumat ja tallennetut piirteet eivät saa
			// vuotaa seuraavaan. T9 mittaa yhtä viestiä kerrallaan, ei oppimista ajojen yli (se on
			// T13:n mittari) — ja lopputilaa lukeva mittari mittaa kaiken mikä siihen valui (§R45).
			const db = avaaKanta(join(dir, `t9-${v.id}-${k}.db`));
			kylvaPerhe(db);

			const odotetut = v.gold.henkilot ?? [];
			const varmuus = v.gold.henkilo_varmuus;
			const vastaukset = varmuus === 'unclear' ? [] : [odotetut.join(' ja ')];
			const kanava = stubKanava(vastaukset);

			const verdiktit = [];
			const pura = asetaPorttiTarkkailija((h) => verdiktit.push(h));

			let tulos;
			try {
				tulos = await ajaViesti({
					db,
					teksti: v.teksti,
					saapui: v.saapui.replace(' ', 'T'),
					kanava,
					kaynnistaFlue: false,
					lahde: 't9-eval',
				});
			} finally {
				pura();
			}

			const rivit = db
				.prepare(
					`SELECT t.id, t.otsikko, t.alku, t.loppu, group_concat(h.nimi) AS henkilot
					 FROM tapahtumat t
					 LEFT JOIN tapahtuma_henkilot th ON th.tapahtuma_id = t.id
					 LEFT JOIN henkilot h ON h.id = th.henkilo_id
					 GROUP BY t.id ORDER BY t.id`,
				)
				.all();

			const odotettuTapahtuma = v.gold.tapahtumat[0] ?? null;
			const rivi = rivit[0] ?? null;
			// Monitapahtumainen viesti mitataan JOUKKONA, ei ensimmäisenä rivinä. Aiemmin tässä
			// oli `rivit.length === 1` ja `[0]`-vertailu: 6 tapahtuman oikea poiminta kirjautui
			// virheeksi ja yhden rivin alipoiminta oikeaksi (kierros 4, plans/2026-08-20-…).
			// Osa gold-tapahtumista on viikkotasoisia (`viikko: 9`, ei `alku`) — niille ei ole
			// aikavertailua, joten ne jäävät aikamittarin ulkopuolelle mutta EIVÄT määrämittarin.
			const odotetutAlut = v.gold.tapahtumat.filter((t) => t.alku).map((t) => t.alku.slice(0, 16));
			const saadutAlut = rivit.map((r) => r.alku.slice(0, 16));
			const odotetutPaivat = v.gold.tapahtumat.filter((t) => t.alku).map((t) => t.alku.slice(0, 10));
			const saadutPaivat = rivit.map((r) => r.alku.slice(0, 10));
			const loytyi = (odotetut, saadut) => {
				const jaljella = [...saadut];
				let n = 0;
				for (const x of odotetut) {
					const i = jaljella.indexOf(x);
					if (i >= 0) { jaljella.splice(i, 1); n++; }
				}
				return n;
			};
			const alkujaLoytyi = loytyi(odotetutAlut, saadutAlut);
			const paiviaLoytyi = loytyi(odotetutPaivat, saadutPaivat);
			const saadutHenkilot = (rivi?.henkilot ?? '').split(',').filter(Boolean);

			ajot.push({
				id: v.id,
				kierros: k,
				teksti: v.teksti,
				vertailukelpoinen: !idempotenssi(v),
				kysyi: kanava.kysytyt.length > 0,
				kysymykset: kanava.kysytyt.map((x) => x.kysymys),
				vastattiin: vastaukset.length > 0 && kanava.kysytyt.length > 0,
				toiminto: rivit.length > 0 ? 'tapahtuma' : 'ei-mitaan',
				tapahtumia: rivit.length,
				tapahtumia_odotettu: v.gold.tapahtumat.length,
				tapahtumamaara_oikein: rivit.length === v.gold.tapahtumat.length,
				alkuja_loytyi: alkujaLoytyi,
				paivia_loytyi: paiviaLoytyi,
				portti_hylkasi: verdiktit.filter((x) => x.syy !== null).length,
				portti_syyt: verdiktit.filter((x) => x.syy !== null).map((x) => x.syy),
				// Aika on kaksi mittaria: päivä ja kellonaika erikseen. Oikea päivä + väärä kello on
				// eri vika kuin kokonaan väärä päivä, ja §R29 mittasi juuri tuon eron.
				// Yksitapahtumaisella nämä ovat entiset mittarit; monitapahtumaisella ne vaativat
				// KAIKKI gold-ajat löytyviksi, eivät vain ensimmäisen.
				paiva_oikein: odotetutPaivat.length > 0 && paiviaLoytyi === odotetutPaivat.length,
				alku_oikein: odotetutAlut.length > 0 && alkujaLoytyi === odotetutAlut.length,
				aikavertailtavia: odotetutAlut.length,
				otsikko: rivi?.otsikko ?? null,
				// Kaikkien rivien otsikot ja alut: ylipoiminnassa vika näkyy vasta siinä MITÄ
				// ylimääräiset rivit ovat, ei siinä montako niitä on.
				rivit: rivit.map((r) => ({ otsikko: r.otsikko, alku: r.alku, loppu: r.loppu })),
				otsikko_jarkeva: Boolean(rivi && otsikkoJarkeva(rivi.otsikko, v.teksti)),
				henkilo_luokka: rivi ? henkiloLuokka(saadutHenkilot, odotetut, varmuus) : varmuus === 'unclear' ? 'unclear-oikein' : 'puuttuu',
				henkilot_saadut: saadutHenkilot,
				henkilot_odotetut: odotetut,
				henkilo_varmuus: varmuus,
				gold_alku: odotettuTapahtuma?.alku ?? null,
				saatu_alku: rivi?.alku ?? null,
				ok: tulos.ok,
				kesto_ms: tulos.kestoMs,
			});
			const viimeisin = ajot[ajot.length - 1];
			appendFileSync(osittain, `${JSON.stringify(viimeisin)}\n`);
			// Eteneminen stderriin: pitkä ajo ilman merkkiä elämästä on erottamaton jumittuneesta.
			console.error(
				`  [${ajot.length}/${joukko.length * kierrokset}] viesti ${v.id} k${k}: ` +
					`${viimeisin.toiminto}, henkilö ${viimeisin.henkilo_luokka}` +
					`${viimeisin.kysyi ? ', kysyi' : ''}${viimeisin.portti_hylkasi ? `, portti hylkäsi ${viimeisin.portti_hylkasi}` : ''}` +
					` (${viimeisin.kesto_ms} ms)`,
			);
			db.close();
		}
	}
} finally {
	await flue.stop?.();
}

const n = ajot.length;
const osuus = (f) => ({ n: ajot.filter(f).length, osuus: n ? Number((ajot.filter(f).length / n).toFixed(3)) : 0 });
// Tapahtumamäärä, aika ja otsikko lasketaan vain vertailukelpoisista: idempotenssitapauksessa
// tyhjä kalenteri tekee "oikeasta" vastauksesta saavuttamattoman, ja saavuttamaton vaatimus
// mittarissa laskee lukua kertomatta mitään korjattavaa.
const vert = ajot.filter((a) => a.vertailukelpoinen);
const luotu = vert.filter((a) => a.toiminto === 'tapahtuma');

const yhteenveto = {
	malli: 'gemma4-26b',
	pvm: new Date().toISOString().slice(0, 10),
	polku: 'silmukka-agentti (src/cli.ts ajaViesti)',
	joukko: `gold ${luokat ? luokat.join('+') : 'kaikki luokat'} (${joukko.length} tekstiviestiä)`,
	ohitetut_kuvaviestit: ohitetutKuvat,
	kierrokset,
	n,
	// Vaiheittain (§R8, §B13). EI yhteislukua — se on tämän ajurin koko pointti.
	vaiheet: {
		'kutsu-onnistui': osuus((a) => a.ok),
		'loi-tapahtuman': osuus((a) => a.toiminto === 'tapahtuma'),
		'tapahtumamaara-oikein-vertailukelpoisista': {
			n: vert.filter((a) => a.tapahtumamaara_oikein).length,
			kaikkiaan: vert.length,
		},
		'idempotenssi-ei-vertailukelpoinen': { n: ajot.length - vert.length, kaikkiaan: ajot.length },
		'kysyi-ihmiselta': osuus((a) => a.kysyi),
		'portti-hylkasi': osuus((a) => a.portti_hylkasi > 0),
		// Aika ja otsikko lasketaan vain luoduista: viestistä joka ei tuottanut riviä ei ole
		// aikaa arvosteltavaksi, ja nollan laskeminen virheeksi sekoittaisi kaksi eri vikaa.
		// Osittaisosuma erikseen: 4/6 oikeaa aikaa on eri tulos kuin 0/6, ja binäärinen
		// "kaikki oikein" piilottaisi eron.
		'gold-alkuja-loytyi': {
			n: vert.reduce((x, a) => x + (a.alkuja_loytyi ?? 0), 0),
			kaikkiaan: vert.reduce((x, a) => x + (a.aikavertailtavia ?? 0), 0),
		},
		'paiva-oikein-luoduista': { n: luotu.filter((a) => a.paiva_oikein).length, kaikkiaan: luotu.length },
		'alku-oikein-luoduista': { n: luotu.filter((a) => a.alku_oikein).length, kaikkiaan: luotu.length },
		'otsikko-jarkeva-luoduista': { n: luotu.filter((a) => a.otsikko_jarkeva).length, kaikkiaan: luotu.length },
	},
	henkilo: ['oikein', 'unclear-oikein', 'puuttuu', 'keksitty', 'vaara'].reduce(
		(acc, l) => ({ ...acc, [l]: ajot.filter((a) => a.henkilo_luokka === l).length }),
		{},
	),
	kesto_ms_mediaani: (() => {
		const xs = ajot.map((a) => a.kesto_ms).sort((a, b) => a - b);
		return xs.length ? xs[Math.floor(xs.length / 2)] : null;
	})(),
	ajot,
};

console.error(`\nT9 — gold yksi-tapahtuma, silmukka-agentti (n=${n})`);
for (const [k, x] of Object.entries(yhteenveto.vaiheet)) {
	console.error(`  ${k.padEnd(28)} ${x.osuus !== undefined ? `${x.n}/${n}` : `${x.n}/${x.kaikkiaan}`}`);
}
console.error(`  henkilö: ${JSON.stringify(yhteenveto.henkilo)}`);
console.error(`  mediaanikesto ${yhteenveto.kesto_ms_mediaani} ms\n`);
console.log(JSON.stringify(yhteenveto, null, 2));

rmSync(dir, { recursive: true, force: true });
