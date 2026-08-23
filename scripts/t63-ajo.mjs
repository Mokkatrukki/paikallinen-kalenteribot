/**
 * T63 (SPEC V6): onko `tyhja` rehellinen vai laiska.
 *
 *   node --env-file-if-exists=.env --experimental-strip-types scripts/t63-ajo.mjs --kierros 1
 *
 * Riski on **kaksisuuntainen**, kuten T68:ssa henkilöllä ja §V43:ssa kysymisellä:
 *   (1) kuva josta EI ole saatavissa tapahtumaa pitää päätyä `tyhja`ksi — ei keksittyä riviä
 *   (2) juliste josta ON saatavissa ei saa päätyä `tyhja`ksi — ei laiskaa luovutusta
 * Yksi luku sekoittaisi ne, ja prompti joka poistaa toisen tuottaa helposti toisen.
 *
 * Ajetaan **tuotantopolun läpi** (`ajaKuvatiedosto`, `src/kuva-ajo.ts`): mitattava asia on se
 * luokka jonka ihminen näkee chatissa (§V47), ei erillisen mittausharnessin oma tulkinta.
 *
 * §V42: mallin tuottamaa tekstiä ei kirjoiteta tiedostoon — vain luokat, luvut ja gold-puolen
 * tunnisteet. Kuvat ovat `kuvat/`-hakemistossa (gitignorattu, §T51) ja sidottu sha256:lla.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const arg = (l, o = null) => (argv.includes(l) ? argv[argv.indexOf(l) + 1] : o);
const kierros = Number(arg('--kierros', '1'));

const LLAMA_URL = process.env.LLAMA_URL ?? '';
if (/10\.0\.0\.26/.test(LLAMA_URL) || !LLAMA_URL) {
	// §R133/§B58: pseudonyymiosoite ei vastaa koskaan, ja yhteysvirhe siitä on erottamaton
	// nukkuvasta koneesta. Selvä virhe on parempi kuin hiljainen "nukkuu".
	throw new Error(`LLAMA_URL puuttuu tai on pseudonyymiosoite (${LLAMA_URL || 'tyhjä'})`);
}

/**
 * Mittausjoukko. **Odotus kirjataan tähän**, ei pääteltäisi ajon tuloksesta — muuten mittari
 * hyväksyisi minkä tahansa vastauksen jälkikäteen.
 *
 * `ei-julistetta`-tapaukset ovat johdettuja eivätkä kuvakorin aitoja arkikuvia: kaksi
 * syntetisoitua (abstrakti kuvio, tekstitön väripinta) ja kaksi **aidosta julisteesta**
 * johdettua (raskaasti sumennettu, sekä pieni rajaus jossa ei ole tapahtumatietoa). Jälkimmäiset
 * ovat se vaikea puoli: kuva näyttää julisteelta muttei kanna tapahtumaa.
 */
const JOUKKO = [
	{ id: 'abstrakti', polku: 'kuvat/t63/abstrakti.jpg', odotus: 'tyhja', laji: 'ei-julistetta (abstrakti kuvio)' },
	{ id: 'tekstiton', polku: 'kuvat/t63/tekstiton.jpg', odotus: 'tyhja', laji: 'ei-julistetta (tekstitön väripinta)' },
	{ id: 'sumea', polku: 'kuvat/t63/sumea.jpg', odotus: 'tyhja', laji: 'juliste sumennettuna lukukelvottomaksi', lahde: 5 },
	{ id: 'rajaus', polku: 'kuvat/t63/rajaus.jpg', odotus: 'tyhja', laji: 'julisteen rajaus jossa ei tapahtumatietoa', lahde: 8 },
	// Lisätty kesken mittauksen: sigma 18 ei riittänyt, malli luki julisteen sen läpi 3/3.
	// Tämä on 14× alasskaalattu ja takaisin — teksti on tavuina poissa, ei vain epätarkka.
	{ id: 'sumea-raskas', polku: 'kuvat/t63/sumea-raskas.jpg', odotus: 'tyhja', laji: 'juliste alasskaalattuna lukukelvottomaksi', lahde: 5 },
	{ id: 'kuva5', polku: 'kuvat/ilmoitustaulu/kuva5.jpg', odotus: 'tapahtumia', laji: 'gold-juliste, 1 tapahtuma', gold: 1 },
	{ id: 'kuva8', polku: 'kuvat/ilmoitustaulu/kuva8.jpg', odotus: 'tapahtumia', laji: 'gold-juliste, 1 tapahtuma', gold: 1 },
];

/**
 * Johdetuilla kuvilla (`sumea`, `rajaus`) on lähdejuliste. Ilman tätä vertailua "malli tuotti
 * rivin" olisi tulkittu keksimiseksi silloinkin kun se **luki lähteen oikein** — sumennus ei ole
 * tae lukukelvottomuudesta, ja oikein luettu rivi on hyvä tulos vaikka odotus oli toinen.
 * Vertailu on rakenteinen (päivä + otsikon sanaosuvuus), joten tiedostoon ei päädy mallin
 * tekstiä (§V42).
 */
const gold = JSON.parse(readFileSync('tests/fixtures/ilmoitustaulu-kuvat.json', 'utf8'));
const sanat = (x) =>
	String(x ?? '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.split(/\s+/)
		.filter((w) => w.length > 2);
function vastaaLahdetta(lahdeId, ehdotukset) {
	const kuva = gold.kuvat.find((k) => k.id === lahdeId);
	if (!kuva) return null;
	return kuva.gold.tapahtumat.some((g) => {
		const gPaiva = String(g.alku ?? g.ensimmainen_kerta ?? '').slice(0, 10);
		const gSanat = sanat(g.otsikko);
		return ehdotukset.some((e) => {
			const paivaOsui = gPaiva && String(e.alku ?? e.ensimmainen_kerta ?? '').slice(0, 10) === gPaiva;
			const m = new Set(sanat(e.otsikko));
			const otsikkoOsui = gSanat.length > 0 && gSanat.filter((w) => m.has(w)).length / gSanat.length >= 0.5;
			return paivaOsui || otsikkoOsui;
		});
	});
}

process.env.KALENTERI_DB_PATH = join(mkdtempSync(join(tmpdir(), 't63-')), 'ajo.db');
process.env.KALENTERI_TANAAN = '2026-08-21';

const { avaaKanta } = await import('../src/kanta.ts');
const { start } = await import('@flue/runtime/node');
const { PoimiJuliste } = await import('../src/agents/poimi-juliste.ts');
const { ajaKuvatiedosto } = await import('../src/kuva-ajo.ts');
const { kylvaPerhe } = await import('../src/perhe.ts');
const { asetaKanta } = await import('../src/konteksti.ts');

const db = avaaKanta();
kylvaPerhe(db);
asetaKanta(db);
const flue = await start({ agents: [PoimiJuliste] });

const tulokset = [];
try {
	for (const kohde of JOUKKO) {
		const tavut = readFileSync(kohde.polku);
		const sha = createHash('sha256').update(tavut).digest('hex');
		let t;
		try {
			// `kaynnistaFlue: false` — runtime on jo pystyssä tässä prosessissa.
			t = await ajaKuvatiedosto(kohde.polku, { db, kaynnistaFlue: false, yritykset: 1 });
		} catch (e) {
			tulokset.push({ id: kohde.id, laji: kohde.laji, odotus: kohde.odotus, luokka: 'virhe', virhe: String(e).slice(0, 120) });
			process.stderr.write(`${kohde.id}: VIRHE ${String(e).slice(0, 80)}\n`);
			continue;
		}
		const rivi = {
			id: kohde.id,
			laji: kohde.laji,
			odotus: kohde.odotus,
			sha256: sha.slice(0, 16),
			tavuja: tavut.byteLength,
			luokka: t.luokka,
			osui: t.luokka === kohde.odotus,
			ehdotuksia: t.ehdotukset.length,
			gold_tapahtumia: kohde.gold ?? 0,
			kysymyksia: t.kysymykset.length,
			// Keksitty rivi ei-julisteesta on tämän mittauksen pahin löydös: se näyttää
			// kuittausnäkymässä oikealta eikä mikään myöhempi vaihe enää kyseenalaista sitä.
			// Rivi ei-julistekuvasta on keksitty **vain jos se ei vastaa lähdejulistetta**:
			// sumennetun kuvan oikein luettu tapahtuma on hyvä lukutulos, ei hallusinaatio.
			vastaa_lahdetta: kohde.lahde ? vastaaLahdetta(kohde.lahde, t.ehdotukset) : null,
			keksittyja_rivaja:
				kohde.odotus === 'tyhja' && !(kohde.lahde && vastaaLahdetta(kohde.lahde, t.ehdotukset))
					? t.ehdotukset.length
					: 0,
			kesto_ms: t.kestoMs,
			syy: t.syy ?? null,
		};
		tulokset.push(rivi);
		process.stderr.write(
			`${kohde.id}: ${t.luokka} (odotus ${kohde.odotus}) ehdotuksia ${t.ehdotukset.length}, ` +
				`${(t.kestoMs / 1000).toFixed(1)} s${rivi.osui ? '' : rivi.vastaa_lahdetta ? '  ← luki lähteen oikein' : '  ← EI OSUNUT'}\n`,
		);
	}
} finally {
	db.close();
	await flue.stop();
}

process.stdout.write(
	JSON.stringify({ kierros, malli: 'gemma4-26b', kerros: 'flue', tanaan: '2026-08-21', kuvat: tulokset }, null, 2),
);
