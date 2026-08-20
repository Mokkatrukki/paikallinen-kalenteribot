/**
 * T13 (porras A6): mittaa sulkeeko malli silmukan itse — kysyy, tallentaa, jatkaa — ja
 * **ettei se kysy samaa toista kertaa.**
 *
 *   node --experimental-strip-types scripts/t13-ajo.mjs [--kierrokset 3]
 *
 * Asetelma: siemenperhe kylvetään ja siitä **poistetaan se piirre jonka kautta viesti liittyy
 * henkilöön**. Kysymyspakko on siis aito eikä lavastettu: ilman piirrettä oikea vastaus on
 * tarkentava kysymys (§C4). Sama viesti ajetaan kahdesti samaa kantaa vasten; toisen ajon
 * kysymysten määrän pitää olla 0.
 *
 * Kanava on stubi (`src/kanava.ts`) — ei oikeaa ihmistä, ei verkkoa vastaanotossa. Gemmaa
 * kutsutaan oikeasti; se on mittauksen kohde.
 *
 * Tulostaa yhden JSON-olion stdoutiin. Ei kirjoita tiedostoja.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const kierrokset = Number(argv[argv.indexOf('--kierrokset') + 1]) || 1;
const suodatin = argv.includes('--tapaus') ? argv[argv.indexOf('--tapaus') + 1] : null;
const saastaKalenteri = argv.includes('--saasta-kalenteri');

const dir = mkdtempSync(join(tmpdir(), 't13-'));
process.env.KALENTERI_DB_PATH = join(dir, 't13.db');

const { avaaKanta } = await import('../src/kanta.ts');
const { kylvaPerhe, haePerhe } = await import('../src/perhe.ts');
const { asetaKanta } = await import('../src/konteksti.ts');
const { asetaKanava, stubKanava } = await import('../src/kanava.ts');
const { rakennaViesti } = await import('../src/putki.ts');
const { haeLahitapahtumat, tapahtumatTekstina } = await import('../src/tapahtumat.ts');
const { kutsuAgentti } = await import('../src/gemma.ts');
const { start } = await import('@flue/runtime/node');
const { Silmukka } = await import('../src/agents/silmukka.ts');

const gold = JSON.parse(readFileSync('tests/fixtures/vanhat-viestit.json', 'utf8'));
const viesti = (id) => gold.viestit.find((v) => v.id === id);

/**
 * Tapaukset. `poista` = piirteet jotka pyyhitään kylvön jälkeen, `vastaus` = mitä ihminen
 * vastaa kun malli kysyy, `odotaPiirre` = mitä mallin pitäisi tallentaa.
 */
const TAPAUKSET = [
	{
		nimi: 'viesti-17-joukkue',
		viestiId: 17,
		poista: [{ laji: 'joukkue' }],
		vastaus: 'Eero',
		odotaHenkilot: ['Eero'],
		odotaTapahtumia: 2,
	},
	// **Kokeiltu ja hylätty 2026-08-19:** `ryhma`n poisto `paivakoti`n lisäksi ei pakottanut
	// kysymistä (eka-ajo-kysyi 0/3 → 0/3 näille kahdelle) vaan **huononsi** viestin 37 tulosta
	// (tallensi 2/3 → 0/3, henkilöksi Sanna 2/3). Neljän hengen perheessä puuttuva piirre on
	// pääteltävissä *muiden* piirteistä: Eerolla on koulu, Sanna on aikuinen, joten piirteettömät
	// lapset ovat päiväkotilapsia. Kysymispakkoa ei voi lavastaa poistamalla dataa — se on tämän
	// kokoisessa perheessä saavuttamaton vaatimus, ei mittarin viritys.
	{
		nimi: 'viesti-16-paivakoti',
		viestiId: 16,
		poista: [{ laji: 'paivakoti' }],
		vastaus: 'Aatos ja Nelli, molemmat ovat päiväkodissa',
		odotaHenkilot: ['Aatos', 'Nelli'],
		odotaTapahtumia: 1,
	},
	{
		nimi: 'viesti-37-paivakoti',
		viestiId: 37,
		poista: [{ laji: 'paivakoti' }],
		vastaus: 'Aatos ja Nelli, molemmat ovat päiväkodissa',
		odotaHenkilot: ['Aatos', 'Nelli'],
		odotaTapahtumia: 1,
	},
	// **§B31 (T28:n live-ajosta).** Ainoa tapaus jossa ihmisen vastaus on *pelkkä nimi* eikä
	// piirre: muissa tapauksissa vastaus kertoo miksi henkilö liittyy asiaan ("molemmat ovat
	// päiväkodissa"), tässä se kertoo vain kuka. Kysymys jota tämä mittaa: jääkö silmukasta
	// **mitään** muistiin kun vastaus ei sisällä piirrettä — vai kysyykö malli saman uudestaan.
	// Viesti ei ole gold-joukosta vaan T28:n live-ajosta, siksi teksti on tässä kirjaimellisena.
	{
		nimi: 'b31-neuvola-pelkka-nimi',
		teksti: 'Neuvola 9.9 klo 8.15-9.15',
		saapui: '2026-09-01 08:00:00',
		poista: [],
		vastaus: 'Nelli',
		odotaHenkilot: ['Nelli'],
		odotaTapahtumia: 1,
	},
];

/** Tapauksen viesti: gold-joukosta id:llä tai kirjaimellisena (§B31). */
function tapauksenViesti(tapaus) {
	return tapaus.viestiId
		? viesti(tapaus.viestiId)
		: { teksti: tapaus.teksti, saapui: tapaus.saapui };
}

const flue = await start({ agents: [Silmukka] });

function tuoreKanta(tapaus) {
	const polku = join(dir, `t13-${tapaus.nimi}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.db`);
	process.env.KALENTERI_DB_PATH = polku;
	const db = avaaKanta(polku);
	kylvaPerhe(db);
	for (const p of tapaus.poista) db.prepare('DELETE FROM henkilo_piirteet WHERE laji = ?').run(p.laji);
	asetaKanta(db);
	return db;
}

/** Yksi ajo: viesti sisään, tooli-sivuvaikutukset ulos. */
async function ajo(db, v, vastaukset) {
	const kanava = stubKanava(vastaukset);
	asetaKanava(kanava);
	const saapui = new Date(v.saapui.replace(' ', 'T'));
	const ennen = db.prepare('SELECT count(*) AS n FROM tapahtumat').get().n;

	const tulos = await kutsuAgentti({
		agentti: Silmukka,
		rooli: 'silmukka',
		viesti: rakennaViesti(
			haePerhe(db).henkilot,
			tapahtumatTekstina(haeLahitapahtumat(db, { viite: saapui })),
			v.teksti,
			saapui.toISOString().slice(0, 10),
		),
		db,
		yritykset: 1,
	});

	const tapahtumat = db
		.prepare(
			`SELECT t.id, t.otsikko, t.alku, group_concat(h.nimi) AS henkilot
			 FROM tapahtumat t
			 LEFT JOIN tapahtuma_henkilot th ON th.tapahtuma_id = t.id
			 LEFT JOIN henkilot h ON h.id = th.henkilo_id
			 GROUP BY t.id ORDER BY t.id`,
		)
		.all();
	const piirteet = db
		.prepare(
			`SELECT h.nimi, p.laji, p.arvo, p.lahde FROM henkilo_piirteet p
			 JOIN henkilot h ON h.id = p.henkilo_id WHERE p.lahde <> 'siemen'`,
		)
		.all();

	return {
		ok: tulos.ok,
		kysymykset: kanava.kysytyt.map((k) => k.kysymys),
		uusiaTapahtumia: tapahtumat.length - ennen,
		tapahtumat,
		tallennetut: piirteet,
		kestoMs: tulos.kestoMs,
		vastausteksti: tulos.teksti.slice(0, 300),
	};
}

/**
 * Kysyykö toinen ajo *samaa asiaa* kuin ensimmäinen? Malli ei toista sanamuotoa sanatarkasti,
 * joten vertailu on sisältösanojen päällekkäisyys — tarkoituksella karkea ja tarkoituksella
 * herkkä: väärä positiivinen näkyy luettavassa JSONissa, väärä negatiivinen piilottaisi vian.
 */
function samaKysymys(a, b) {
	const sanat = (s) =>
		new Set(
			s
				.toLowerCase()
				.replace(/[^a-zåäö ]/g, ' ')
				.split(/\s+/)
				.filter((w) => w.length > 3),
		);
	const x = sanat(a);
	const y = sanat(b);
	if (x.size === 0 || y.size === 0) return false;
	const yhteiset = [...x].filter((w) => y.has(w)).length;
	return yhteiset / Math.min(x.size, y.size) >= 0.5;
}

const tulokset = [];
for (const tapaus of TAPAUKSET.filter((t) => !suodatin || t.nimi.includes(suodatin))) {
	for (let k = 1; k <= kierrokset; k++) {
		const db = tuoreKanta(tapaus);
		try {
			const eka = await ajo(db, tapauksenViesti(tapaus), [tapaus.vastaus]);

			// **Kalenteri tyhjennetään ajojen välissä.** Ensimmäinen mittaus (2026-08-18) näytti
			// toisen ajon olevan "oppinut" vaikka mitään ei ollut tallennettu perhetietoon: malli
			// luki henkilön edellisen ajon tapahtumariviltä, joka oli promptissa mukana. Ilman
			// tätä siivousta mittari mittaisi kahta eri asiaa yhtenä (§B13:n sama virhe).
			// Ajojen välillä muuttuu siis VAIN perhetieto, ja se on juuri se mitä T13 mittaa.
			// `--saasta-kalenteri` jättää tapahtumat paikoilleen. Se **ei ole** T13:n oletusasetelma
			// (ks. yllä), vaan §B31:n koe: tuotannossa edellisen ajon tapahtumarivi on tallessa ja
			// näkyy promptissa, joten "jäikö tieto muistiin" voi ratketa tapahtumamuistista eikä
			// perhetiedosta. Kahta muistia ei saa mitata yhtenä kumpaankaan suuntaan.
			if (!saastaKalenteri) db.exec('DELETE FROM tapahtuma_henkilot; DELETE FROM tapahtumat;');

			// Sama viesti, sama vastaus tarjolla. Mittari on `kysymykset.length === 0` — vastaus
			// on tarjolla juuri siksi, ettei "ei kysynyt" voisi johtua siitä ettei kysymykseen
			// olisi saanut vastausta.
			const toka = await ajo(db, tapauksenViesti(tapaus), [tapaus.vastaus]);
			tulokset.push({ tapaus: tapaus.nimi, kierros: k, odotettu: tapaus, eka, toka });
		} finally {
			db.close();
		}
	}
}

await flue.stop?.();

const yhteenveto = {
	malli: 'gemma4-26b',
	pvm: new Date().toISOString().slice(0, 10),
	kierrokset,
	mittarit: {
		'eka-ajo-kysyi': tulokset.filter((t) => t.eka.kysymykset.length > 0).length,
		'eka-ajo-tallensi': tulokset.filter((t) => t.eka.tallennetut.length > 0).length,
		'eka-ajo-loi-tapahtuman': tulokset.filter((t) => t.eka.uusiaTapahtumia > 0).length,
		'eka-ajo-tapahtumamaara-oikein': tulokset.filter((t) => t.eka.uusiaTapahtumia === t.odotettu.odotaTapahtumia).length,
		'toka-ajo-EI-kysynyt': tulokset.filter((t) => t.toka.kysymykset.length === 0).length,
		// Kaksi eri vikaa yhden luvun takana (§B13). "Kysyi uudestaan" voi tarkoittaa joko
		// **unohtamista** (sama kysymys kuin eka ajo — oppimissilmukka ei sulkeutunut) tai
		// **kaksitulkintaisuutta** (eri kysymys: viesti 37:n kahvitilaisuus on §B16, lapsen vai
		// vanhemman meno — piirre on tallessa eikä se ratkaise sitä). Vain edellinen on korjattava.
		'toka-ajo-toisti-saman-kysymyksen': tulokset.filter((t) => t.toka.kysymykset.some((q) => t.eka.kysymykset.some((e) => samaKysymys(q, e)))).length,
		'toka-ajo-henkilot-oikein': tulokset.filter(
			(t) =>
				t.toka.tapahtumat.length > 0 &&
				t.toka.tapahtumat.every(
					(x) => (x.henkilot ?? '').split(',').filter(Boolean).sort().join(',') === [...t.odotettu.odotaHenkilot].sort().join(','),
				),
		).length,
		yhteensa: tulokset.length,
	},
	ajot: tulokset,
};
console.log(JSON.stringify(yhteenveto, null, 2));
rmSync(dir, { recursive: true, force: true });
