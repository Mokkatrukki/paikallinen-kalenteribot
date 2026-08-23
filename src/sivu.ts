// T27: ihmisen sivu. Palvelinrenderöity HTML `node:http`:llä, ei build-vaihetta eikä
// JS-nippua — sivu on työkalu, ei tuote.
//
// **Sivu ei päätä mitään** (§C6): tekstisyöte ajaa saman silmukka-agentin kuin CLI ja käsin
// tehty muutos kulkee saman kirjoituspolun läpi. Sivulla ei ole omaa tulkintaa, koska kaksi eri
// käytöstä samalle syötteelle oli spec 001:n §B17.
//
// Turva: sivulla ei ole autentikointia, joten **sijainti on suojaus** (§V19) — tailnet tai LAN,
// ei julkista porttia.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { avaaKanta } from './kanta.ts';
import { vieIcs } from './ics.ts';
import { sivuKanava, type Kanava } from './kanava.ts';
import { poistaTapahtuma } from './tapahtumat.ts';
import { BACKEND, jonossa, laukaiseVienti, poistoJonossa } from './vienti.ts';
import { luoJono, type AjoYhteenveto, type Jono, type KuvaAjaja } from './ajojono.ts';
import {
	haeAjo,
	haeKeskustelu,
	haeKuvaAjot,
	type Ajo,
	type KeskusteluRivi,
	type KuvaAjonTila,
	type Rooli,
} from './ajot.ts';
import { haeLoki, info, lokinLahteet, nielty, varoitus, type LokiRivi, type Taso } from './loki.ts';
import { haeAvoimet, haeRatkaistut, type Ehdotus } from './ehdotukset.ts';
import { hylkaaEhdotus, kuittaaEhdotus, type KuittausMuutokset } from './kuittaus.ts';
import { VIIKONPAIVAT, type Loppuehto, type Taajuus, type Viikonpaiva } from './toisto.ts';
import { boundary, jasennaMultipart, lueTavut, RunkoLiianIso } from './multipart.ts';
import { kuvanPolku, kuvaRivi, talletaKuva, TuntematonKuvatyyppi } from './kuvatalletus.ts';
import { existsSync } from 'node:fs';
import {
	haePerhe,
	haePerheHallinta,
	lisaaHenkilo,
	lisaaNimimuoto,
	lisaaPaikka,
	lisaaPaikkaAlias,
	lisaaPiirre,
	muokkaaHenkilo,
	muokkaaPaikka,
	poistaHenkilo,
	poistaNimimuoto,
	poistaPaikka,
	poistaPaikkaAlias,
	poistaPiirre,
	PIIRRE_LAJIT,
	type HenkiloRivi,
	type PaikkaRivi,
	type PiirreLaji,
} from './perhe.ts';

type Kanta = ReturnType<typeof avaaKanta>;

export const OLETUS_PORTTI = 8124;

/**
 * Kuvarungon raja (§V50). Puhelimen kamerakuva on tyypillisesti 2–8 MB, joten raja on väljä
 * mutta olemassa: rajaton lataus on tapa täyttää sekä muisti että levy. Rajan ylitys on
 * **näkyvä virhe, ei katkaisu** — kesken luettu runko näyttäisi onnistuneelta pyynnöltä jonka
 * kuva on rikki, ja vika löytyisi vasta ajosta.
 */
export const KUVA_RAJA = 12_000_000;

/**
 * Latauksen virheet ihmisen kielellä. Nämä syntyvät **ennen** ajoa eivätkä ole §V47:n
 * ajoluokkia: kuva ei päässyt jonoon lainkaan, joten siitä ei ole ajoa josta kertoa.
 */
const LATAUSVIRHEET: Record<string, string> = {
	iso: `Kuva oli liian iso (raja ${Math.round(KUVA_RAJA / 1_000_000)} MB) eikä mennyt läpi. Kokeile pienempää tai rajaa kuva tiukemmin.`,
	tyyppi: 'En osaa lukea tämän tyyppistä tiedostoa. Lähetä JPEG, PNG tai WebP.',
	// Uudelleenajo ilman tiedostoa (T62): kuva on siivottu tai hakemisto vaihtunut. Tämä on eri
	// asia kuin epäonnistunut ajo — uutta yritystä ei ole mistä tehdä, ja se pitää sanoa.
	puuttuu: 'Kuvaa ei löydy enää levyltä, joten en voi ajaa sitä uudelleen. Lähetä kuva uudestaan.',
};

export type SivuOptiot = {
	portti?: number;
	osoite?: string;
	db?: Kanta;
	/** Kanava jolla malli kysyy. Injektoitu testejä varten; oletuksena sivun oma. */
	kanava?: ReturnType<typeof sivuKanava>;
	/**
	 * Viestin ajo. Injektoitu, jotta testi ei kutsu mallia (§C7) — oletuksena `src/cli.ts`:n
	 * `ajaViesti`, eli **sama polku kuin CLI:llä**, ei sivun omaa versiota.
	 */
	aja?: (teksti: string, db: Kanta, kanava: Kanava) => Promise<AjoYhteenveto>;
	/**
	 * Kuva-ajo. Injektoitu samasta syystä kuin `aja` — oletuksena `src/kuva-ajo.ts`:n
	 * `ajaKuvatiedosto`, eli **sama polku** jota T60 mittasi, ei sivun omaa versiota.
	 */
	ajaKuva?: KuvaAjaja;
};

// Ajon yhteenveto asuu jonon kanssa (`src/ajojono.ts`); sivu vain renderöi sen.
export type { AjoYhteenveto };

export type Palvelin = {
	server: Server;
	portti: number;
	url: string;
	sulje(): Promise<void>;
};

// ── HTML ────────────────────────────────────────────────────────────────────

/** Kannan arvot ovat **dataa**, eivät merkkausta: otsikot tulevat mallilta ja vanhasta kalenterista. */
export function escape(arvo: unknown): string {
	return String(arvo ?? '')
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&#39;');
}

const TYYLI = `
:root { color-scheme: light dark; --raja: #8883; --oma: #4a90d922; --syva: #8881; }
* { box-sizing: border-box; }
/* Mobiili ensin: yksi palsta, ei kiinteitä pikselileveyksiä (§V25). Työpöydällä sama sivu
   vain keskitettynä — erillinen "desktop-versio" olisi toinen ylläpidettävä layout. */
body { font: 16px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 46rem; padding: .75rem .75rem 1rem; overflow-wrap: anywhere; }
h1 { font-size: 1.2rem; margin: .3rem 0 .6rem; }
h2 { font-size: .95rem; margin-top: 1.6rem; text-transform: uppercase; letter-spacing: .05em; opacity: .7; }
nav { display: flex; flex-wrap: wrap; gap: .25rem .9rem; padding-bottom: .5rem; border-bottom: 1px solid var(--raja); }
/* Kosketuskokoiset kohteet: linkki ja nappi ovat sormenpään mittaisia, eivät hiiren. */
nav a { padding: .5rem 0; text-decoration: none; }
nav a[aria-current] { font-weight: 600; text-decoration: underline; }
button { font: inherit; padding: .65rem 1.1rem; min-height: 2.75rem; white-space: nowrap; cursor: pointer; border-radius: .5rem; border: 1px solid var(--raja); background: var(--syva); }

/* ── Chat ── */
.virta { display: flex; flex-direction: column; gap: .5rem; padding: .5rem 0 1rem; }
.puhe { max-width: 90%; padding: .5rem .7rem; border-radius: .8rem; background: var(--syva); white-space: pre-wrap; }
.puhe .saate { display: block; padding-top: .25rem; font-size: .9rem; opacity: .85; font-style: italic; }
.puhe .kuka { display: block; font-size: .7rem; text-transform: uppercase; letter-spacing: .04em; opacity: .6; }
.puhe.ihminen, .puhe.vastaus { align-self: flex-end; background: var(--oma); }
.puhe.kysymys { border: 1px solid currentColor; }
.puhe.jarjestelma { align-self: center; max-width: 100%; background: none; font-size: .8rem; opacity: .7; text-align: center; padding: .2rem; }
.tila { font-size: .85rem; opacity: .8; padding: .3rem 0; }
.tila.kesken::before { content: "⏳ "; }
/* Herätys näkyy omalla merkillään: "kesken" ja "kesken koska kone nukkuu" ovat eri tilanteita
   ihmiselle, vaikka koodille sama odotus (§B64). */
.tila.kesken.heratys::before { content: "🛏 "; }
/* Epäonnistunut kuva-ajo erottuu virrasta reunuksella, ei värillä: sivu on sekä vaalea että
   tumma, eikä punainen tarkoita kummassakaan samaa. */
.puhe.epaonnistui { border: 1px solid currentColor; }
.uudelleen { display: flex; flex-wrap: wrap; gap: .4rem .6rem; align-items: center; padding-top: .5rem; }
.uudelleen small { opacity: .65; font-size: .75rem; flex: 1 1 8rem; min-width: 0; }
/* Syötekenttä alalaidassa ja pysyy siellä kun virta on pitkä. */
.kirjoita { position: sticky; bottom: 0; background: Canvas; padding: .5rem 0 .3rem; border-top: 1px solid var(--raja); display: flex; flex-direction: column; gap: .4rem; }
.kirjoita textarea { width: 100%; font: inherit; padding: .6rem; border-radius: .5rem; border: 1px solid var(--raja); background: Canvas; color: inherit; }
.kirjoita .rivi { display: flex; gap: .5rem; align-items: center; justify-content: space-between; }
.kirjoita .rivi small { flex: 1 1 auto; min-width: 0; }
.kirjoita small { opacity: .65; font-size: .75rem; }
/* Tiedostokenttä napin näköisenä: selaimen oma tiedostovalitsin on eri kokoinen joka selaimessa
   eikä yllä kosketusrajaan puhelimessa (§R100). Input on labelin sisällä läpinäkyvänä koko sen
   alalta — ei display:none, joka veisi näppäimistöfokuksen. */
.kuvanappi { position: relative; display: inline-flex; align-items: center; gap: .3rem; min-height: 2.75rem; padding: .65rem .9rem; white-space: nowrap; cursor: pointer; border-radius: .5rem; border: 1px solid var(--raja); background: var(--syva); }
.kuvanappi input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }

/* ── Tapahtumat ── */
ul.tapahtumat { list-style: none; padding: 0; margin: 0; }
ul.tapahtumat li { border-bottom: 1px solid var(--raja); padding: .6rem 0; display: flex; gap: .6rem; align-items: baseline; flex-wrap: wrap; }
.aika { font-variant-numeric: tabular-nums; opacity: .75; white-space: nowrap; font-size: .85rem; }
.otsikko { flex: 1 1 60%; }
.merkki { font-size: .7rem; border: 1px solid var(--raja); border-radius: .5rem; padding: 0 .4rem; opacity: .8; white-space: nowrap; }
.poista { border: 0; background: none; opacity: .45; padding: .4rem .5rem; min-height: 2.5rem; }
.poista:hover { opacity: 1; }

/* Taulukko on ainoa asia joka ei mahdu kapealle. Se vierittää **itsensä**, ei sivua (§V25):
   ilman min-width-arvoa sarakkeet kutistuvat kirjain kerrallaan ja otsikot katkeavat muotoon
   "k es to" — mitattu 390 px:llä 2026-08-19. Sisäinen vieritys on luettavampi kuin murskattu
   sarake, ja sivu itse pysyy yhtenä palstana. */
.vieritin { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; min-width: 30rem; font-size: .85rem; }
td, th { text-align: left; border-bottom: 1px solid var(--raja); padding: .35rem .5rem .35rem 0; vertical-align: top; }
th { white-space: nowrap; }
/* Yhden tapahtuman kenttätaulukko on kapea eikä kaipaa sisäistä vieritystä. */
.kentat table { min-width: 0; }
/* ── Perhe ── */
.kortit { list-style: none; padding: 0; margin: 0; }
.kortti { border-bottom: 1px solid var(--raja); padding: .6rem 0; }
.kortti.poistettu { opacity: .55; }
.kortti .paa { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; }
.kortti .paa b { flex: 1 1 auto; min-width: 0; }
.palaset { display: flex; flex-wrap: wrap; gap: .35rem; padding: .35rem 0 0; }
.palanen { display: inline-flex; align-items: center; gap: .3rem; border: 1px solid var(--raja); border-radius: .6rem; padding: .15rem .2rem .15rem .5rem; font-size: .85rem; }
.palanen .laji { opacity: .6; font-size: .75rem; }
.tyhja { opacity: .6; font-size: .85rem; }
/* Perheen ✕- ja 🗑-napit ovat rivin sisällä mutta silti sormenpään kohteita: mitattu 390 px:llä
   että .poista-luokan 2.5rem jäi alle kosketusrajan tiheässä palasrivissä. */
.palanen .poista, .kortti .paa .poista { min-height: 2.75rem; padding: .4rem .6rem; opacity: .6; }
/* Lomake on samaa muotoa joka kortissa: kentät kietoutuvat kapealla eivätkä pakota vieritystä. */
.rivilomake { display: flex; flex-wrap: wrap; gap: .4rem; padding: .4rem 0 .2rem; }
.rivilomake input, .rivilomake select { font: inherit; min-height: 2.75rem; flex: 1 1 8rem; min-width: 0; padding: .3rem .5rem; border-radius: .5rem; border: 1px solid var(--raja); background: Canvas; color: inherit; }
.rivilomake button { flex: 0 0 auto; }
details.lisaa > summary { cursor: pointer; font-size: .85rem; opacity: .8; padding: .5rem 0; min-height: 2.75rem; }
.virhe { border: 1px solid currentColor; border-radius: .5rem; padding: .5rem .7rem; margin: .4rem 0; }
/* ── Ehdotukset ── */
/* Duplikaattimerkintä on **näkyvä** (§C8): rivi jää listaan ja ihminen päättää. Reunus eikä
   väri, samasta syystä kuin epäonnistunut kuva-ajo — sivu on sekä vaalea että tumma. */
.kortti.dup { border-left: 3px solid currentColor; padding-left: .6rem; }
.dupmerkki { border: 1px solid currentColor; border-radius: .5rem; padding: 0 .4rem; font-size: .75rem; }
/* Hylkäysnappi on kortin oma toiminto, ei rivin sisäinen ✕: poista-luokan 2.5 rem jäi
   mitattuna 40 px:ään eli alle kosketusrajan (§R100, mitattu 390 px:llä). */
.kortti > form .poista { min-height: 2.75rem; }
.kysymykset { list-style: none; margin: .3rem 0 0; padding: 0; font-size: .85rem; opacity: .85; }
.kysymykset li::before { content: "❓ "; }
.kentta { display: flex; flex-direction: column; gap: .2rem; flex: 1 1 10rem; min-width: 0; font-size: .8rem; }
.kentta input, .kentta select { font: inherit; min-height: 2.75rem; padding: .3rem .5rem; border-radius: .5rem; border: 1px solid var(--raja); background: Canvas; color: inherit; }
/* Kenttä ei veny rivin korkuiseksi: rivilomakkeen flex-kasvatus koskee kenttäpylvästä, ei sen
   sisällä olevaa syötettä. Ilman tätä yksi pitkä kenttä venytti kaikki naapurit 100 px:n
   laatikoiksi (mitattu 390 px:llä). */
.kentta input, .kentta select { flex: 0 0 auto; }
.henkilovalinta { display: flex; flex-wrap: wrap; gap: .4rem; padding: .3rem 0; }
.henkilovalinta label { display: inline-flex; align-items: center; gap: .3rem; min-height: 2.75rem; border: 1px solid var(--raja); border-radius: .6rem; padding: .15rem .6rem; font-size: .85rem; }
/* ── Loki ── */
.suodatin { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; padding: .3rem 0 .8rem; }
.suodatin label { display: flex; gap: .3rem; align-items: center; font-size: .85rem; }
.suodatin select { font: inherit; min-height: 2.75rem; border-radius: .5rem; border: 1px solid var(--raja); background: Canvas; color: inherit; }
.lokidata { font-size: .75rem; opacity: .7; overflow-wrap: anywhere; }
.lokidata summary { cursor: pointer; opacity: .8; padding: .25rem 0; }
.lokidata code { display: block; white-space: pre-wrap; padding-top: .2rem; }
/* Lyhyt arvo ei saa katketa kirjain kerrallaan (§R91): taulukko vierittää, sarake ei murskaudu. */
td.lahde, td .merkki { white-space: nowrap; }
tr.taso-virhe .merkki { border-color: currentColor; font-weight: 600; }
tr.taso-debug { opacity: .6; }
pre { white-space: pre-wrap; word-break: break-word; background: var(--syva); padding: .6rem; font-size: .8rem; }
.tulos { border-left: 3px solid currentColor; padding-left: .8rem; }
`;

const NAVI: [string, string][] = [
	['/', 'Chat'],
	['/ehdotukset', 'Ehdotukset'],
	['/tulevat', 'Tulevat'],
	['/menneet', 'Menneet'],
	['/perhe', 'Perhe'],
	['/kutsut', 'Kutsut'],
	['/vienti', 'Vienti'],
	['/loki', 'Loki'],
	['/kalenteri.ics', 'ICS'],
];

function sivu(
	otsikko: string,
	sisalto: string,
	optiot: { polku?: string; paa?: string; loppu?: string; otsikkoNakyy?: boolean } = {},
): string {
	const linkit = NAVI.map(
		([polku, nimi]) =>
			`<a href="${polku}"${polku === optiot.polku ? ' aria-current="page"' : ''}>${nimi}</a>`,
	).join('');
	const otsake = optiot.otsikkoNakyy === false ? '' : `<h1>${escape(otsikko)}</h1>`;
	return `<!doctype html><html lang="fi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(otsikko)} — kalenteri</title><style>${TYYLI}</style>${optiot.paa ?? ''}</head><body>
<nav>${linkit}</nav>${otsake}${sisalto}${optiot.loppu ?? ''}</body></html>`;
}

type Rivi = {
	id: number;
	otsikko: string;
	laji: string;
	alku: string;
	loppu: string | null;
	lahde: string;
	toisto_saanto: string | null;
	kuvaus: string | null;
	henkilot: string | null;
};

/** `2026-02-27T09:00` → `to 27.2. 9.00`. Kanta säilyttää paikallisen ajan merkkijonona. */
export function muotoilePvm(alku: string): string {
	const [pvm, kello] = alku.split('T');
	const [v, kk, p] = pvm.split('-');
	const paiva = ['su', 'ma', 'ti', 'ke', 'to', 'pe', 'la'][new Date(`${pvm}T12:00:00Z`).getUTCDay()];
	const kelloOsa = kello ? ` ${kello.replace(':', '.')}` : '';
	const vuosiOsa = v === String(new Date().getFullYear()) ? '' : `${v.slice(2)}`;
	return `${paiva} ${Number(p)}.${Number(kk)}.${vuosiOsa}${kelloOsa}`;
}

function haeRivit(db: Kanta, suunta: 'tulevat' | 'menneet'): Rivi[] {
	const raja = new Date().toISOString().slice(0, 10);
	// Toistuva sarja elää loppuehtoonsa asti vaikka sen **alku** olisi menneisyydessä: viikoittainen
	// harjoitus jonka sarja alkoi keväällä on yhä tuleva tapahtuma. Pelkkä `alku`-vertailu piilotti
	// ne menneisiin — mitattu oikealla tuontidatalla 2026-08-19.
	const yhaKaynnissa = "(t.toisto_saanto IS NOT NULL AND (t.toisto_loppu_pvm IS NULL OR t.toisto_loppu_pvm >= ?))";
	const vertailu =
		suunta === 'tulevat'
			? `(substr(t.alku, 1, 10) >= ? OR ${yhaKaynnissa})`
			: `(substr(t.alku, 1, 10) < ? AND NOT ${yhaKaynnissa})`;
	const jarjestys = suunta === 'tulevat' ? 'ASC' : 'DESC';
	return db
		.prepare(
			`SELECT t.id, t.otsikko, t.laji, t.alku, t.loppu, t.lahde, t.toisto_saanto, t.kuvaus,
			        (SELECT group_concat(h.nimi, ', ') FROM tapahtuma_henkilot th
			          JOIN henkilot h ON h.id = th.henkilo_id WHERE th.tapahtuma_id = t.id) AS henkilot
			   FROM tapahtumat t
			  WHERE ${vertailu}
			  ORDER BY t.alku ${jarjestys} LIMIT 300`,
		)
		.all(raja, raja) as Rivi[];
}

function lista(rivit: Rivi[]): string {
	if (rivit.length === 0) return '<p>Ei tapahtumia.</p>';
	const kohdat = rivit.map((r) => {
		const merkit = [
			r.henkilot ? `<span class="merkki">${escape(r.henkilot)}</span>` : '',
			r.toisto_saanto ? '<span class="merkki">toistuva</span>' : '',
			r.lahde === 'tuonti-gcal' ? '<span class="merkki">tuotu</span>' : '',
			r.kuvaus?.includes('ARVATTU') ? '<span class="merkki">loppu arvattu</span>' : '',
		].join('');
		return `<li><span class="aika">${escape(muotoilePvm(r.alku))}</span>
<span class="otsikko"><a href="/tapahtuma/${r.id}">${escape(r.otsikko)}</a> ${merkit}</span>
<form method="post" action="/poista"><input type="hidden" name="id" value="${r.id}">
<button class="poista" title="Poista">✕</button></form></li>`;
	});
	return `<ul class="tapahtumat">${kohdat.join('')}</ul>`;
}

/**
 * Esimerkkilause renderöidään **perheestä kannasta**, ei kirjoiteta koodiin: perhe on dataa,
 * ei koodia (VISION §C7). Sama sääntö kuin promptin perhelistalla.
 */
function esimerkki(db: Kanta): string {
	const rivi = db.prepare('SELECT nimi FROM henkilot ORDER BY id LIMIT 1').get() as
		| { nimi: string }
		| undefined;
	return rivi ? `${rivi.nimi}: neuvola 9.9 klo 8.15-9.15` : 'neuvola 9.9 klo 8.15-9.15';
}

// ── Chat ────────────────────────────────────────────────────────────────────
//
// `/` on **keskustelu kannasta**, ei prosessimuistista (§C5): sama virta näkyy uudelleen
// käynnistyksen jälkeen ja toisesta puhelimesta. Sivu ei tulkitse virtaa mitenkään — se
// renderöi rivit siinä järjestyksessä kuin ajo ne kirjoitti (§C1).
//
// **Päivitys on poll-fetch, ei `<meta refresh>` (§B38, mitattu 2026-08-19).** Koe: ajo kesken,
// teksti kirjoitettuna syötekenttään, odota yksi 3 s:n refresh → kentän arvo oli `""`. Kahdesti,
// myös oikealla näppäimistösyötöllä. Refresh siis pyyhkii kesken kirjoitetun viestin, ja chatissa
// ihminen kirjoittaa nimenomaan silloin kun ajo on kesken. Vanha kiertotie oli kytkeä päivitys
// pois kysymyksen ajaksi — chatissa se tarkoittaisi ettei päivitystä ole juuri silloin kun sitä
// tarvitaan. Poll vaihtaa vain virran sisällön ja jättää lomakkeet rauhaan.
// Pyyntö on lyhyt: §C4 kieltää auki jäävän pyynnön, ei toistuvaa halpaa kyselyä.

/** Kuinka monta viimeisintä puheenvuoroa näytetään. Virta kasvaa, puhelin ei. */
const VIRTA_RAJA = 100;

const ROOLI_NIMI: Record<Rooli, string> = {
	ihminen: 'Sinä',
	malli: 'Gemma',
	kysymys: 'Gemma kysyy',
	vastaus: 'Sinä vastasit',
	jarjestelma: '',
};

/** `2026-08-19 14:03:11` (UTC, kannan `datetime('now')`) → ms tai `null`. */
function kannanAika(aikaleima: string | null): number | null {
	if (!aikaleima) return null;
	const ms = Date.parse(`${aikaleima.replace(' ', 'T')}Z`);
	return Number.isFinite(ms) ? ms : null;
}

function kulunut(aikaleima: string | null): number {
	const ms = kannanAika(aikaleima);
	return ms === null ? 0 : Math.max(0, Math.round((Date.now() - ms) / 1000));
}

/**
 * Kuinka kauan ajo saa olla kesken ennen kuin herätys sanotaan ääneen (§B64). Mitattu tarve:
 * nukkuva isomankeli vastaa vasta minuuttien päästä, ja siihen asti chat näyttää jumilta —
 * "Gemma miettii" 3 minuutin ajan on erottamaton rikki menneestä sivusta. Kynnys on reilusti
 * yli tavallisen tekstiajon alkuviiveen, jotta hereillä oleva kone ei koskaan näytä nukkuvalta.
 */
const HERATYS_S = 25;

/**
 * Puheenvuoro virrassa. `kuvaAjo` annettuna rivi kuuluu kuva-ajoon: mallin vastaus saa luokan
 * mukaisen merkin ja **epäonnistuminen saa uudelleenajonapin** (§C8, §V49). Nappi on rivin
 * vieressä eikä sivun laidassa, koska virrassa voi olla monta kuvaa eikä "yritä uudelleen"
 * kerro yksinään mitä.
 */
function puheenvuoro(r: KeskusteluRivi, kuvaAjo?: KuvaAjonTila): string {
	const kuka = ROOLI_NIMI[r.rooli];
	const epaonnistui =
		r.rooli !== 'ihminen' && (kuvaAjo?.luokka === 'tyhja' || kuvaAjo?.luokka === 'virhe');
	// Saate ihmisen oman rivin alle: se on osa samaa lähetystä kuin kuva (§B66), ja ilman sitä
	// virrassa näkyisi pelkkä tiedostonimi vaikka ihminen kirjoitti tarkennuksen. Ei mukana
	// ajoriville tallennetussa näyttötekstissä — se on kone-kenttä (`ajot.saate`, migraatio 011).
	const saate =
		r.rooli === 'ihminen' && kuvaAjo?.saate
			? `<span class="saate">${escape(kuvaAjo.saate)}</span>`
			: '';
	const luokat = `puhe ${r.rooli}${epaonnistui ? ` epaonnistui ${kuvaAjo!.luokka}` : ''}`;
	// Nappi vain kerran per kuva-ajo: ajettu uusiksi tarkoittaa että tulos on jo jossain
	// virrassa alempana, ja toinen nappi ajaisi saman kuvan kolmannen kerran huomaamatta.
	const uudelleen =
		epaonnistui && !kuvaAjo!.uudelleenAjettu
			? `<form class="uudelleen" method="post" action="/uudelleen"><input type="hidden" name="id" value="${kuvaAjo!.id}"><button>Yritä uudelleen</button><small>Sama kuva, uusi ajo — ei uutta latausta.</small></form>`
			: '';
	// T56: onnistunut kuva-ajo päättyy **polkuun päätökseen**. Ilman linkkiä virta kertoo että
	// ehdotuksia syntyi mutta ei mihin ne menivät, ja kuvan matka loppuisi siihen (§C8).
	const kuittaa =
		r.rooli !== 'ihminen' && kuvaAjo?.luokka === 'tapahtumia'
			? `<p class="uudelleen"><a href="/ehdotukset">Kuittaa ehdotukset →</a></p>`
			: '';
	return `<div class="${luokat}">${kuka ? `<span class="kuka">${escape(kuka)}</span>` : ''}${escape(r.teksti)}${saate}${uudelleen}${kuittaa}</div>`;
}

/**
 * Kysymys **virrassa**, ei erillisenä laatikkona: se on puheenvuoro muiden joukossa ja
 * vastauskenttä on siinä missä kysymyskin. Erillinen laatikko sivun yläreunassa kysyisi
 * ihmiseltä että hän etsii mihin vastata.
 */
function vastausLomake(kysymys: { id: number; kysymys: string; vaihtoehdot?: string[] }): string {
	const vaihtoehdot = kysymys.vaihtoehdot?.length
		? `<p>${kysymys.vaihtoehdot.map((v) => `<code>${escape(v)}</code>`).join(' · ')}</p>`
		: '';
	return `<form class="kirjoita" method="post" action="/vastaus">
<input type="hidden" name="id" value="${kysymys.id}">${vaihtoehdot}
<textarea name="vastaus" rows="2" autofocus placeholder="Vastaa Gemmalle"></textarea>
<div class="rivi"><button>Vastaa</button><small>Tyhjä vastaus = en tiedä; silloin Gemma ei arvaa.</small></div>
</form>`;
}

/**
 * Kesken olevan ajon rivi. Kaksi asiaa erikseen: **mitä tehdään** (teksti vs. kuva) ja
 * **odottaako se konetta** (§B64). Herätys on se mekanismi joka saa ajon lopulta onnistumaan,
 * joten sitä ei lyhennetä eikä ohiteta — se vain sanotaan ääneen kun se alkaa maksaa aikaa.
 */
function keskenTeksti(kesken: Ajo): string {
	const s = kulunut(kesken.alkoi_at);
	const mita = kesken.kuva ? `Luen kuvaa (${s} s) — Gemma katsoo julistetta.` : `Ajo kesken (${s} s) — Gemma miettii.`;
	const herays =
		s >= HERATYS_S
			? ' Isomankeli ei vastannut heti: herätys on käynnissä ja se voi kestää pari minuuttia. Kuva on tallessa.'
			: ' Isomankeli herätetään tarvittaessa.';
	return escape(mita + herays);
}

function tilaRivi(kesken: Ajo | null, jonossa: Ajo[]): string {
	const osat: string[] = [];
	if (kesken) {
		osat.push(
			`<p class="tila kesken${kulunut(kesken.alkoi_at) >= HERATYS_S ? ' heratys' : ''}">${keskenTeksti(kesken)}</p>`,
		);
	}
	if (jonossa.length) {
		osat.push(
			`<p class="tila">Jonossa (${jonossa.length}): ${jonossa.map((a) => escape(a.teksti)).join(' · ')}</p>`,
		);
	}
	return osat.join('');
}

/**
 * Virran sisältö: puheenvuorot, ajon tila ja mahdollinen avoin kysymys. Sama merkkaus menee
 * sekä koko sivulle että poll-vastaukseen — kaksi renderöintiä samasta datasta erkanisi.
 */
function virranSisalto(db: Kanta, jono: Jono<ReturnType<typeof sivuKanava>>): { html: string; ajossa: boolean } {
	const { kesken, jonossa } = jono.tila();
	const rivit = haeKeskustelu(db, { raja: VIRTA_RAJA });
	// Luokka luetaan **ajoriviltä** (migraatio 010), ei jonon muistista: virta renderöityy myös
	// prosessin uudelleenkäynnistyksen jälkeen ja toisen selaimen pyynnöstä, ja §C8:n näkyvän
	// epäonnistumisen pitää selvitä molemmista.
	const kuvaAjot = haeKuvaAjot(db, [...new Set(rivit.map((r) => r.ajo_id).filter((id): id is number => id !== null))]);
	const kysymys = jono.kanava.avoin();
	const tyhja = rivit.length === 0 ? `<p class="tila">Ei viestejä vielä. Kirjoita esimerkiksi: ${escape(esimerkki(db))}</p>` : '';
	return {
		html:
			tyhja +
			rivit.map((r) => puheenvuoro(r, r.ajo_id === null ? undefined : kuvaAjot.get(r.ajo_id))).join('') +
			// Vastauskenttä heti kysymyksen alle, tilarivi vasta sen jälkeen: kysymyksen ja sen
			// kentän väliin ei kuulu mitään muuta.
			(kysymys ? vastausLomake(kysymys) : '') +
			tilaRivi(kesken, jonossa),
		ajossa: kesken !== null || jonossa.length > 0,
	};
}

/**
 * Poll-skripti. Vaihtaa vain `#virta`n sisällön ja **ei koske lomakkeeseen jota ihminen
 * juuri käyttää** — se oli koko syy hylätä `<meta refresh>`. Ilman JS:ää `<noscript>`-refresh
 * pitää sivun elossa: silloin kirjoittamista ei ole mitään suojeltavaa.
 */
const POLL_SKRIPTI = `<script>
(() => {
	const virta = document.getElementById('virta');
	if (!virta) return;
	const pohjalla = () => window.innerHeight + window.scrollY >= document.body.scrollHeight - 40;
	const alas = () => window.scrollTo(0, document.body.scrollHeight);
	alas();
	let kello = null;
	const paivita = async () => {
		// Ihminen kirjoittaa juuri nyt virran sisällä: ei kosketa mihinkään.
		if (virta.contains(document.activeElement)) return;
		try {
			const v = await fetch('/virta', { headers: { accept: 'text/html' } });
			if (!v.ok) return;
			const html = await v.text();
			if (html !== virta.innerHTML) {
				const oliPohjalla = pohjalla();
				// Kesken kirjoitettu vastaus säilyy vaikka kenttä ei olisi juuri nyt fokuksessa:
				// puhelimessa näppäimistön sulkeminen vie fokuksen, eikä se saa hävittää tekstiä.
				const kesken = {};
				for (const k of virta.querySelectorAll('textarea, input[type=text]')) {
					if (k.name && k.value) kesken[k.name] = k.value;
				}
				virta.innerHTML = html;
				for (const k of virta.querySelectorAll('textarea, input[type=text]')) {
					if (k.name && !k.value && kesken[k.name]) k.value = kesken[k.name];
				}
				if (oliPohjalla) alas();
			}
			if (v.headers.get('x-ajossa') !== '1' && kello) { clearInterval(kello); kello = null; }
		} catch (e) { /* V23-poikkeus: selainpuolen poll, ei kantaa. Verkkopiikki korjautuu seuraavalla kierroksella. */ }
	};
	if (virta.dataset.ajossa === '1') kello = setInterval(paivita, 3000);
	document.addEventListener('visibilitychange', () => {
		// Puhelin taskussa ei tarvitse pollata; esiin otettaessa haetaan heti tuore tila.
		if (document.visibilityState === 'visible') { paivita(); if (!kello) kello = setInterval(paivita, 3000); }
		else if (kello) { clearInterval(kello); kello = null; }
	});
})();
</script>`;

/**
 * Valitun kuvan nimi napin päälle. Ilman tätä ihminen ei näe puhelimessa valitsiko hän
 * tiedoston vai ei — ja lähettää tyhjän lomakkeen luullen lähettävänsä kuvan. Ei pakollinen
 * toiminnalle: ilman JS:ää lomake toimii, nappi vain lukee yhä "Kuva".
 */
const KUVA_SKRIPTI = `<script>
(() => {
	const kentta = document.querySelector('.kuvanappi input');
	if (!kentta) return;
	kentta.addEventListener('change', () => {
		const nimi = kentta.closest('.kuvanappi').querySelector('[data-kuvanimi]');
		nimi.textContent = kentta.files && kentta.files[0] ? kentta.files[0].name : 'Kuva';
	});
})();
</script>`;

function chatSivu(db: Kanta, jono: Jono<ReturnType<typeof sivuKanava>>, latausvirhe?: string): string {
	const { html: sisalto, ajossa } = virranSisalto(db, jono);
	const kysymysAuki = jono.kanava.avoin() !== null;
	// Uusi viesti on aina lähetettävissä, myös ajon aikana: se menee jonoon (T32).
	// `enctype` on multipart myös silloin kun ihminen lähettää pelkkää tekstiä: kaksi lomaketta
	// tarkoittaisi kahta polkua samaan kenttään, ja §C8:n mukaan kuva tulee **samasta** kentästä.
	const kirjoita = kysymysAuki
		? ''
		: `<form class="kirjoita" method="post" action="/syote" enctype="multipart/form-data">
<textarea name="teksti" rows="2" placeholder="${escape(esimerkki(db))}"></textarea>
<div class="rivi"><label class="kuvanappi">📷 <span data-kuvanimi>Kuva</span><input type="file" name="kuva" accept="image/*"></label><button>Lähetä</button><small>Ajo voi kestää minuutteja.</small></div></form>`;
	// Latausvirhe on **virran ulkopuolella**: poll vaihtaa vain `#virta`n sisällön, joten
	// bannerin pitää olla sen ulkopuolella tai se katoaisi kolmen sekunnin päästä itsestään.
	const ilmoitus = latausvirhe ? `<p class="virhe">${escape(latausvirhe)}</p>` : '';
	return sivu(
		'Chat',
		`${ilmoitus}<div class="virta" id="virta" data-ajossa="${ajossa ? '1' : '0'}">${sisalto}</div>${kirjoita}`,
		{
			polku: '/',
			otsikkoNakyy: false,
			// Ilman JS:ää sivu päivittyy silti — paitsi kun kysymys on auki: silloin refresh
			// pyyhkisi kesken kirjoitetun vastauksen (§B38:n mittaus). JS-polulla tätä rajoitusta
			// ei tarvita, koska poll ohittaa kierroksen kun kenttä on käytössä.
			paa: ajossa && !kysymysAuki ? '<noscript><meta http-equiv="refresh" content="5"></noscript>' : '',
			loppu: POLL_SKRIPTI + KUVA_SKRIPTI,
		},
	);
}

// ── Palvelin ────────────────────────────────────────────────────────────────

function lueRunko(pyynto: IncomingMessage): Promise<URLSearchParams> {
	return new Promise((resolve, reject) => {
		let data = '';
		pyynto.on('data', (osa) => {
			data += osa;
			// Sivu ottaa vastaan lauseita, ei tiedostoja: raja estää muistin täyttämisen.
			if (data.length > 100_000) reject(new Error('Runko liian suuri'));
		});
		pyynto.on('end', () => resolve(new URLSearchParams(data)));
		pyynto.on('error', reject);
	});
}

function ohjaa(vastaus: ServerResponse, polku: string): void {
	vastaus.writeHead(303, { location: polku }).end();
}

function html(vastaus: ServerResponse, runko: string, koodi = 200): void {
	vastaus.writeHead(koodi, { 'content-type': 'text/html; charset=utf-8' }).end(runko);
}

export function kaynnistaSivu(optiot: SivuOptiot = {}): Promise<Palvelin> {
	const oma = optiot.db === undefined;
	const db = optiot.db ?? avaaKanta();
	const osoite = optiot.osoite ?? process.env.KALENTERI_SIVU_HOST ?? '0.0.0.0';
	const pyydetty = optiot.portti ?? Number(process.env.KALENTERI_SIVU_PORT ?? OLETUS_PORTTI);
	const aja = optiot.aja ?? oletusAjo;
	const kanava = optiot.kanava ?? sivuKanava();

	// Jono omistaa ajon elinkaaren ja kirjaa sen kantaan; sivu vain lukee tilan ja renderöi.
	// Viimeisin yhteenveto näytetään seuraavalla sivulatauksella (POST → 303 → GET), jotta
	// selaimen päivitys ei aja viestiä uudestaan.
	const jono = luoJono({ db, aja, ajaKuva: optiot.ajaKuva, kanava });

	const server = createServer(async (pyynto, vastaus) => {
		const url = new URL(pyynto.url ?? '/', 'http://sivu');
		const polku = url.pathname;
		try {
			if (pyynto.method === 'POST' && polku === '/syote') {
				// Ajoa EI odoteta tässä pyynnössä (§C4): ajo kestää sekunneista minuutteihin ja
				// malli voi kysyä kesken ajon. Viesti on kannassa ennen kuin vastaus lähtee, joten
				// se ajetaan vaikka selain suljettaisiin heti — tai vaikka prosessi käynnistyisi
				// uudelleen (§V22).
				const erotin = boundary(pyynto.headers['content-type']);
				if (erotin === null) {
					// Vanha urlencoded-polku: `<noscript>`, curl ja vanha välimuistissa oleva
					// lomake lähettävät yhä näin. Tekstisyöte ei saa rikkoutua kuvan takia.
					const runko = await lueRunko(pyynto);
					const teksti = (runko.get('teksti') ?? '').trim();
					if (teksti) jono.lisaa(teksti);
					ohjaa(vastaus, '/');
					return;
				}

				let osat;
				try {
					osat = jasennaMultipart(await lueTavut(pyynto, KUVA_RAJA), erotin);
				} catch (e) {
					if (!(e instanceof RunkoLiianIso)) throw e;
					// §V50: raja on näkyvä virhe eikä katkaisu. Ihminen näkee bannerin, lokista
					// selviää jälkikäteen kuinka paljon yli mentiin.
					varoitus(db, 'sivu', 'Lataus ylitti rungon rajan', { data: { raja: e.raja } });
					ohjaa(vastaus, '/?virhe=iso');
					return;
				}

				const tiedosto = osat.tiedostot.find((t) => t.kentta === 'kuva' && t.tavut.length > 0);
				// Sama lomake, sama lähetys ⇒ **sama työ** (§B66). Kuvan kanssa lähetetty teksti on
				// kuvan saate eikä oma ajonsa: ihminen kirjoitti sen katsoessaan juuri sitä kuvaa,
				// ja erillisenä ajona se päätyisi tekstiputkeen ilman kuvaa ja kuva mallille ilman
				// tarkennusta. §C4 pitää yhä — yksi kuva = yksi ajo, saate ei ole toinen työ.
				const teksti = (osat.kentat.get('teksti') ?? '').trim();
				if (tiedosto) {
					try {
						// Kuva levylle **ennen** kuin vastaus lähtee selaimeen: jonossa oleva ajo
						// ilman tiedostoa olisi työ jota ei voi tehdä eikä toistaa (§V22, §V49).
						const kuva = talletaKuva(tiedosto.tavut, tiedosto.tiedostonimi, tiedosto.mimeType);
						// Näyttöteksti riville, saate omaan kenttäänsä (migraatio 011): sivu ei
						// tulkitse saatetta eikä poimi siitä mitään — malli päättää (§C2).
						jono.lisaaKuva(kuvaRivi(tiedosto.tiedostonimi, kuva.sha256), kuva, { saate: teksti });
					} catch (e) {
						if (!(e instanceof TuntematonKuvatyyppi)) throw e;
						// Tyyppi tarkistetaan ennen kirjoitusta, joten levylle ei jäänyt mitään.
						varoitus(db, 'sivu', 'Tuntematon kuvatyyppi latauksessa', {
							data: { tiedostonimi: tiedosto.tiedostonimi, mimeType: tiedosto.mimeType },
						});
						ohjaa(vastaus, '/?virhe=tyyppi');
						return;
					}
				}

				// Teksti ilman kuvaa on yhä tavallinen tekstiajo — se polku ei muutu.
				if (!tiedosto && teksti) jono.lisaa(teksti);
				ohjaa(vastaus, '/');
				return;
			}

			if (pyynto.method === 'POST' && polku === '/uudelleen') {
				// T62: sama kuva, uusi ajo. Nukkuva isomankeli on odotettu tila eikä käyttäjän
				// virhe (§V49) — uudelleenajo lukee tavut levyltä eikä vaadi uutta latausta
				// puhelimesta. Ajoa ei odoteta tässäkään pyynnössä (§C4).
				const runko = await lueRunko(pyynto);
				const id = Number(runko.get('id'));
				const ajo = Number.isInteger(id) ? haeAjo(db, id) : undefined;
				if (!ajo?.kuva) {
					ohjaa(vastaus, '/?virhe=puuttuu');
					return;
				}
				// Levyn tarkistus ennen jonoa: viite ilman tiedostoa tuottaisi jonoon ajon joka
				// epäonnistuu uudestaan samasta syystä, ja ihminen näkisi vain toisen virheen.
				if (!existsSync(kuvanPolku(ajo.kuva))) {
					varoitus(db, 'sivu', 'Uudelleenajon kuvaa ei ole levyllä', {
						ajoId: ajo.id,
						data: { polku: ajo.kuva.polku, sha256: ajo.kuva.sha256 },
					});
					ohjaa(vastaus, '/?virhe=puuttuu');
					return;
				}
				// Sama kuva **ja** sama saate (T64): ilman saatetta toisto ajaisi eri työn kuin
				// alkuperäinen — saman kuvan ilman sitä tarkennusta joka kertoi mitä lukea.
				jono.lisaaKuva(`${ajo.teksti} — uudelleen`, ajo.kuva, {
					uudelleenAjosta: ajo.id,
					saate: ajo.saate,
				});
				ohjaa(vastaus, '/');
				return;
			}

			if (pyynto.method === 'POST' && polku === '/vastaus') {
				const runko = await lueRunko(pyynto);
				// Vastaus palautuu **samaan ajoon**: kanava ratkaisee sen lupauksen jota
				// `kysy_ihmiselta` odottaa. Vanhentunut lomake (id ei täsmää) ei tee mitään.
				jono.kanava.vastaa(Number(runko.get('id')), runko.get('vastaus') ?? '');
				ohjaa(vastaus, '/');
				return;
			}

			if (pyynto.method === 'POST' && polku === '/poista') {
				const runko = await lueRunko(pyynto);
				const id = Number(runko.get('id'));
				// Tuonti ei siivoa roskaa (§B30) ⇒ poisto on sivun tehtävä, ei lisäominaisuus.
				// Poisto kulkee `poistaTapahtuma`n kautta, joka jonouttaa kalenterikopion
				// poiston ennen kannan riviä (T26) — suoraan SQL:llä poistettu rivi jättäisi
				// kalenteriin orvon.
				if (Number.isInteger(id) && poistaTapahtuma(db, id)) {
					info(db, 'sivu', `Tapahtuma ${id} poistettu sivulta`, { data: { tapahtumaId: id } });
					// Ei odoteta (§C4), mutta ei myöskään heitetä pois: `void` tarkoitti että
					// poiston jälkeinen vientivirhe katosi kokonaan (§V23).
					laukaiseVienti(db).catch((e) =>
						nielty(db, 'sivu', 'Vienti poiston jälkeen epäonnistui', e, { data: { tapahtumaId: id } }),
					);
				}
				ohjaa(vastaus, pyynto.headers.referer?.includes('/menneet') ? '/menneet' : '/tulevat');
				return;
			}

			if (pyynto.method === 'POST' && polku === '/perhe') {
				const runko = await lueRunko(pyynto);
				try {
					perheKirjoitus(db, runko);
					info(db, 'sivu', `Perhetieto: ${runko.get('toimi')}`, {
						data: Object.fromEntries(runko),
					});
					ohjaa(vastaus, '/perhe');
				} catch (e) {
					// Portti on `src/perhe.ts`:ssä ja se heittää (mallille tool-virhe). Ihmiselle
					// sama virhe kuuluu lomakkeen viereen eikä 500-sivulle josta ei pääse takaisin
					// — mutta lokirivi on se joka säilyy (§V23).
					nielty(db, 'sivu', 'Perhetiedon kirjoitus hylättiin', e, {
						data: Object.fromEntries(runko),
					});
					ohjaa(vastaus, `/perhe?virhe=${encodeURIComponent((e as Error).message)}`);
				}
				return;
			}

			if (pyynto.method === 'POST' && polku === '/ehdotus') {
				const runko = await lueRunko(pyynto);
				const id = Number(runko.get('id'));
				const toimi = runko.get('toimi');
				if (!Number.isInteger(id)) {
					ohjaa(vastaus, '/ehdotukset');
					return;
				}
				try {
					if (toimi === 'hylkaa') {
						// Hylkäys **säilyttää rivin** (VISION: korjausmuisti on arvokkain
						// yksittäinen datapiste) — sivu ei poista mitään, se siirtää tilan.
						hylkaaEhdotus(db, id);
						info(db, 'sivu', `Ehdotus ${id} hylättiin`, { data: { ehdotusId: id } });
						ohjaa(vastaus, '/ehdotukset');
						return;
					}
					const tulos = kuittaaEhdotus(db, id, kuittausMuutokset(runko));
					if (!tulos.ok) {
						// `ok:false` on **kysymys ihmiselle**, ei virhe (§C7, §V40): puuttuva päivä
						// tai rakenteeton toistosääntö palautuu samalle kortille täydennettäväksi.
						info(db, 'sivu', `Kuittaus ${id} vaatii täydennystä`, {
							data: { ehdotusId: id, syy: tulos.syy },
						});
						ohjaa(vastaus, `/ehdotukset?id=${id}&virhe=${encodeURIComponent(tulos.syy)}#e${id}`);
						return;
					}
					info(db, 'sivu', `Ehdotus ${id} kuitattiin tapahtumaksi ${tulos.tapahtuma.id}`, {
						data: { ehdotusId: id, tapahtumaId: tulos.tapahtuma.id },
					});
					// Kuittaus on kirjoitus kalenteriin ⇒ sama vientipolku kuin muillakin
					// kirjoituksilla; ei odoteta (§C4) muttei myöskään heitetä pois (§V23).
					laukaiseVienti(db).catch((e) =>
						nielty(db, 'sivu', 'Vienti kuittauksen jälkeen epäonnistui', e, {
							data: { tapahtumaId: tulos.tapahtuma.id },
						}),
					);
					ohjaa(vastaus, '/ehdotukset');
				} catch (e) {
					// Heitto on varattu mahdottomalle (tuntematon id, jo ratkaistu rivi):
					// ihmiselle se kuuluu listan viereen eikä 500-sivulle (§V23 lokirivi silti).
					nielty(db, 'sivu', 'Ehdotuksen käsittely hylättiin', e, {
						data: { ehdotusId: id, toimi },
					});
					ohjaa(vastaus, `/ehdotukset?id=${id}&virhe=${encodeURIComponent((e as Error).message)}`);
				}
				return;
			}

			if (pyynto.method === 'POST' && polku === '/vienti') {
				// Käsin laukaisu: jono ajetaan nyt eikä vasta seuraavasta kirjoituksesta.
				info(db, 'sivu', 'Vienti laukaistiin käsin');
				await laukaiseVienti(db);
				ohjaa(vastaus, '/vienti');
				return;
			}

			if (pyynto.method !== 'GET' && pyynto.method !== 'HEAD') {
				vastaus.writeHead(405, { allow: 'GET, HEAD, POST' }).end();
				return;
			}

			if (polku === '/') {
				html(vastaus, chatSivu(db, jono, LATAUSVIRHEET[url.searchParams.get('virhe') ?? '']));
				return;
			}

			// Poll-vastaus: pelkkä virran sisältö, sama merkkaus kuin kokonaisella sivulla.
			// `x-ajossa` kertoo selaimelle milloin pollaus saa loppua — ilman sitä sivu jatkaisi
			// kyselyä ikuisesti myös silloin kun mitään ei ole menossa.
			if (polku === '/virta') {
				const { html: sisalto, ajossa } = virranSisalto(db, jono);
				vastaus
					.writeHead(200, {
						'content-type': 'text/html; charset=utf-8',
						'cache-control': 'no-store',
						'x-ajossa': ajossa ? '1' : '0',
					})
					.end(sisalto);
				return;
			}

			if (polku === '/ehdotukset') {
				html(vastaus, sivu('Ehdotukset', ehdotuksetNakyma(db, url.searchParams), { polku: '/ehdotukset' }));
				return;
			}

			if (polku === '/tulevat') {
				html(vastaus, sivu('Tulevat', lista(haeRivit(db, 'tulevat')), { polku: '/tulevat' }));
				return;
			}

			if (polku === '/vienti') {
				html(vastaus, sivu('Vienti', vientiNakyma(db), { polku: '/vienti' }));
				return;
			}

			if (polku === '/menneet') {
				html(vastaus, sivu('Menneet', lista(haeRivit(db, 'menneet')), { polku: '/menneet' }));
				return;
			}

			if (polku === '/perhe') {
				html(vastaus, sivu('Perhe', perheNakyma(db, url.searchParams), { polku: '/perhe' }));
				return;
			}

			if (polku === '/loki') {
				html(vastaus, sivu('Loki', lokiNakyma(db, url.searchParams), { polku: '/loki' }));
				return;
			}

			if (polku === '/kutsut') {
				html(vastaus, sivu('Gemma-kutsut', kutsutTaulu(db), { polku: '/kutsut' }));
				return;
			}

			const ajoOsuma = /^\/ajo\/(\d+)$/.exec(polku);
			if (ajoOsuma) {
				const runko = ajoSivu(db, Number(ajoOsuma[1]));
				if (!runko) {
					html(vastaus, sivu('Ei löydy', '<p>Ajoa ei ole.</p>'), 404);
					return;
				}
				html(vastaus, runko);
				return;
			}

			const osuma = /^\/tapahtuma\/(\d+)$/.exec(polku);
			if (osuma) {
				const runko = tapahtumaSivu(db, Number(osuma[1]));
				if (!runko) {
					html(vastaus, sivu('Ei löydy', '<p>Tapahtumaa ei ole.</p>'), 404);
					return;
				}
				html(vastaus, runko);
				return;
			}

			// Selain pyytää tämän joka latauksella; 404 täyttäisi lokin ja konsolin turhalla.
			if (polku === '/favicon.ico') {
				vastaus.writeHead(204).end();
				return;
			}

			if (polku === '/kalenteri.ics') {
				vastaus
					.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-cache' })
					.end(vieIcs(db));
				return;
			}

			html(vastaus, sivu('Ei löydy', '<p>Sivua ei ole.</p>'), 404);
		} catch (e) {
			// Virhe näkyy sivulla eikä katkea hiljaa: sivu on se paikka josta vika luetaan.
			// Sivulla se näkyy kuitenkin vain sille joka sattui olemaan katsomassa — lokirivi on
			// se joka säilyy (§V23).
			nielty(db, 'sivu', 'Pyyntö kaatui', e, { data: { polku, metodi: pyynto.method } });
			html(vastaus, sivu('Virhe', `<pre>${escape((e as Error).message)}</pre>`), 500);
		}
	});

	return new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(pyydetty, osoite, () => {
			const kuuntelee = server.address();
			const portti = typeof kuuntelee === 'object' && kuuntelee ? kuuntelee.port : pyydetty;
			resolve({
				server,
				portti,
				url: `http://${osoite === '0.0.0.0' ? '127.0.0.1' : osoite}:${portti}/`,
				sulje: () =>
					new Promise<void>((valmis) => {
						server.close(() => {
							if (oma) db.close();
							valmis();
						});
					}),
			});
		});
	});
}

/**
 * Kuittausnäkymä (T56): kuvasta luetut rivit odottavat **ihmisen** päätöstä (§C3). Näkymän
 * tehtävä on näyttää kolme asiaa joita ilman päätöstä ei voi tehdä: mistä kuvasta rivi tuli,
 * mitä malli luki kenttä kentältä, ja mitkä kentät jäivät auki.
 *
 * **Sivu ei kuittaa itse**: `kuittaaEhdotus` (`src/kuittaus.ts`) on ainoa polku ehdotuksesta
 * tapahtumaksi, ja se kulkee `src/putki.ts`:n portin läpi (§V1). Tämä tiedosto purkaa lomakkeen
 * ja näyttää tuloksen.
 */
function ehdotusKortti(e: Ehdotus, perhe: { nimi: string }[], virhe?: string): string {
	const alku = e.alku ?? e.ensimmainenKerta ?? '';
	const kuva = e.kuva
		? `<span class="merkki" title="${escape(e.kuva.polku)}">🖼 ${escape(e.kuva.polku.split('/').pop() ?? '')}</span>`
		: '';
	const ajo = e.ajoId ? `<a href="/ajo/${e.ajoId}">ajo ${e.ajoId}</a>` : '';
	// §C8: duplikaatti on merkintä eikä pudotus eikä oma tilansa — rivi on avoin, ja se mihin
	// malli viittasi näkyy sellaisenaan. Ihminen näkee "tämä on jo kalenterissa" ja päättää.
	const dup = e.duplikaatti
		? `<p class="dupmerkki">⚠ Malli merkitsi tämän jo tiedossa olevaksi: ${escape(e.duplikaatti)}</p>`
		: '';
	const kysymykset = e.kysymykset.length
		? `<ul class="kysymykset">${e.kysymykset
				.map((k) => `<li>${escape(typeof k === 'string' ? k : JSON.stringify(k))}</li>`)
				.join('')}</ul>`
		: '';
	// "Mitä malli luki" kokonaisuudessaan, myös ne kentät joita kuittaus ei vie tapahtumaan:
	// `paikka` on niistä tärkein (§B72), ja piilotettuna se näyttäisi siltä ettei malli lukenut
	// sitä lainkaan.
	const luetut: [string, unknown][] = [
		['paikka', e.paikka],
		['kokopäivä', e.kokopaiva],
		['toistuu', e.toistuu],
		['viikonpäivä', e.viikonpaiva],
		['ensimmäinen kerta', e.ensimmainenKerta],
		['toiston loppu', e.toistoLoppu],
		['henkilö', e.henkilo],
	];
	const luettuTaulu = `<details class="lisaa"><summary>Mitä malli luki</summary><div class="kentat"><table>${luetut
		.map(
			([nimi, arvo]) =>
				`<tr><th>${escape(nimi)}</th><td>${arvo === null || arvo === undefined ? '<span class="tyhja">null</span>' : escape(String(arvo))}</td></tr>`,
		)
		.join('')}</table></div></details>`;

	// Henkilö on **pakollinen osa kuittausta** eikä lisätieto (§B69): saatteen nimetessä jonkun
	// kenttä jäi silti tyhjäksi 16/62 tapahtumassa, joten ihmisen on voitava lisätä hänet tässä.
	const valitut = new Set(e.henkilo ? [e.henkilo] : []);
	const henkilot = perhe
		.map(
			(h) =>
				`<label><input type="checkbox" name="henkilot" value="${escape(h.nimi)}"${valitut.has(h.nimi) ? ' checked' : ''}> ${escape(h.nimi)}</label>`,
		)
		.join('');
	const tuntematon =
		e.henkilo && !perhe.some((h) => h.nimi === e.henkilo)
			? `<p class="tyhja">Malli kirjoitti henkilöksi ${escape(e.henkilo)} — häntä ei ole perheessä.</p>`
			: '';

	// Toistokentät näkyvät vain kun malli luki sarjan. Koodi **ei** käännä mallin
	// "viikoittain"-tekstiä säännöksi (§C2, §V40): teksti näytetään ja rakenne tulee ihmiseltä.
	const toisto = e.toistuu
		? `<fieldset><legend>Toisto — malli luki: ${escape(e.toistuu)}${e.viikonpaiva ? ` (${escape(e.viikonpaiva)})` : ''}</legend>
<div class="rivilomake">
<label class="kentta">Taajuus<select name="taajuus"><option value="">— ei toistoa —</option>${(['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as Taajuus[])
				.map((t) => `<option value="${t}"${t === 'WEEKLY' ? ' selected' : ''}>${t}</option>`)
				.join('')}</select></label>
<label class="kentta">Väli<input type="number" name="vali" min="1" value="1"></label>
</div>
<div class="henkilovalinta">${VIIKONPAIVAT.map(
				(v) => `<label><input type="checkbox" name="viikonpaivat" value="${v}"> ${v}</label>`,
			).join('')}</div>
<div class="rivilomake">
<label class="kentta">Loppuehto<select name="loppuehto"><option value="pvm">päivään asti</option><option value="kertoja">kertaa</option><option value="kuukausia">kuukautta</option></select></label>
<label class="kentta">Arvo<input name="loppuarvo" value="${escape(e.toistoLoppu ?? '')}" placeholder="2026-12-31 tai 10"></label>
</div></fieldset>`
		: '';

	const virheruutu = virhe ? `<p class="virhe">${escape(virhe)}</p>` : '';

	return `<li class="kortti${e.duplikaatti ? ' dup' : ''}" id="e${e.id}">
<div class="paa"><b>${escape(e.otsikko)}</b>${alku ? `<span class="aika">${escape(alku)}</span>` : '<span class="merkki">ei päivää</span>'}${kuva}${ajo}</div>
${dup}${kysymykset}${luettuTaulu}${virheruutu}
<form method="post" action="/ehdotus"><input type="hidden" name="toimi" value="kuittaa"><input type="hidden" name="id" value="${e.id}">
<div class="rivilomake">
<label class="kentta">Otsikko<input name="otsikko" value="${escape(e.otsikko)}" required></label>
<label class="kentta">Alku<input name="alku" value="${escape(alku)}" placeholder="2026-09-26T15:30" required></label>
<label class="kentta">Loppu<input name="loppu" value="${escape(e.loppu ?? '')}" placeholder="tyhjä = ei loppuaikaa"></label>
</div>
<div class="henkilovalinta">${henkilot}</div>${tuntematon}
<div class="rivilomake"><label class="kentta">Kuvaus<input name="kuvaus" value="" placeholder="vapaa lisätieto"></label></div>
${toisto}
<div class="rivilomake"><button>Kuittaa kalenteriin</button></div></form>
<form method="post" action="/ehdotus"><input type="hidden" name="toimi" value="hylkaa"><input type="hidden" name="id" value="${e.id}">
<button class="poista" title="Hylkää — rivi jää talteen">🗑 Hylkää</button></form>
</li>`;
}

/** Ratkaistu rivi yhtenä rivinä: mitä siitä tuli ja milloin. */
function ratkaistuRivi(e: Ehdotus): string {
	const tila =
		e.tila === 'kuitattu'
			? `<a href="/tapahtuma/${e.tapahtumaId}">kuitattu → tapahtuma ${e.tapahtumaId}</a>`
			: 'hylätty';
	return `<li><span class="otsikko">${escape(e.otsikko)}</span><span class="aika">${escape(e.alku ?? '—')}</span><span class="merkki">${tila}</span></li>`;
}

function ehdotuksetNakyma(db: Kanta, haku: URLSearchParams): string {
	const avoimet = haeAvoimet(db);
	const ratkaistut = haeRatkaistut(db, 30);
	const perhe = haePerhe(db).henkilot.map((h) => ({ nimi: h.nimi }));
	const virheId = Number(haku.get('id'));
	const virhe = haku.get('virhe') ?? undefined;
	const lista = avoimet.length
		? `<ul class="kortit">${avoimet
				.map((e) => ehdotusKortti(e, perhe, e.id === virheId ? virhe : undefined))
				.join('')}</ul>`
		: '<p class="tyhja">Ei avoimia ehdotuksia. Lähetä kuva chatissa.</p>';
	// Hylätty rivi **jää näkyviin**: korjausmuisti on arvokkain yksittäinen datapiste, eikä se
	// ole muistia jos se on vain kannassa.
	const historia = ratkaistut.length
		? `<h2>Ratkaistut</h2><ul class="tapahtumat">${ratkaistut.map(ratkaistuRivi).join('')}</ul>`
		: '';
	return `<p class="tyhja">Kuvasta ei synny tapahtumaa vaan ehdotus — kuittaus on se hetki jolloin rivi menee kalenteriin.</p>${lista}${historia}`;
}

/**
 * Lomake → `KuittausMuutokset`. Sivu **ei tulkitse** mallin kenttiä: jokainen arvo tulee
 * ihmiseltä, myös toistosääntö (§V40). Tyhjä kenttä on tyhjä eikä poissa — `loppu: null`
 * tarkoittaa "ei loppuaikaa", ei "älä koske".
 */
function kuittausMuutokset(runko: URLSearchParams): KuittausMuutokset {
	const teksti = (nimi: string) => (runko.get(nimi) ?? '').trim();
	const muutokset: KuittausMuutokset = {
		otsikko: teksti('otsikko'),
		alku: teksti('alku'),
		loppu: teksti('loppu') || null,
		henkilot: runko.getAll('henkilot').filter((h) => h.trim() !== ''),
		kuvaus: teksti('kuvaus') || null,
	};
	const taajuus = teksti('taajuus') as Taajuus | '';
	if (taajuus) {
		const arvo = teksti('loppuarvo');
		const laji = teksti('loppuehto');
		const loppuehto: Loppuehto =
			laji === 'kertoja'
				? { laji: 'kertoja', kertoja: Number(arvo) }
				: laji === 'kuukausia'
					? { laji: 'kuukausia', kuukausia: Number(arvo) }
					: { laji: 'pvm', pvm: arvo };
		muutokset.toisto = {
			saanto: {
				taajuus,
				viikonpaivat: runko.getAll('viikonpaivat') as Viikonpaiva[],
				vali: Number(teksti('vali')) || 1,
			},
			loppuehto,
		};
	}
	return muutokset;
}

/**
 * §V16 ihmisen silmin: mikä on viety, mikä odottaa ja mikä on virheessä. Kalenteri joka kertoo
 * mitä puuttuu on parempi kuin kalenteri joka näyttää melkein kaiken — ja tämä on se sivu jolta
 * puuttuva luetaan.
 */
function vientiNakyma(db: Kanta): string {
	const jono = jonossa(db);
	const poistot = poistoJonossa(db);
	const viedyt = db
		.prepare(
			`SELECT COUNT(*) c FROM kalenteri_synkka WHERE backend = ? AND viety_at IS NOT NULL AND virhe IS NULL`,
		)
		.get(BACKEND) as { c: number };
	const kaikki = db.prepare('SELECT COUNT(*) c FROM tapahtumat').get() as { c: number };
	const kohde = process.env.GOOGLE_TARGET_CALENDAR_ID;

	const rivi = (otsikko: string, alku: string, virhe: string | null) =>
		`<li><strong>${escape(otsikko)}</strong> <span class="pvm">${escape(alku)}</span>` +
		(virhe ? `<div class="virhe">${escape(virhe)}</div>` : '<div class="virhe">odottaa vientiä</div>') +
		'</li>';

	return [
		`<p>${viedyt.c} / ${kaikki.c} tapahtumaa viety kalenteriin.` +
			(kohde ? ` Kohde: <code>${escape(kohde.split('@')[0].slice(0, 12))}…</code>` : ' <em>Kohdekalenteria ei ole asetettu (GOOGLE_TARGET_CALENDAR_ID).</em>') +
			'</p>',
		'<form method="post" action="/vienti"><button>Aja vienti nyt</button></form>',
		jono.length ? `<h2>Jonossa (${jono.length})</h2><ul>${jono.map((r) => rivi(r.otsikko, r.alku, r.virhe)).join('')}</ul>` : '<p>Vientijono on tyhjä.</p>',
		poistot.length
			? `<h2>Poistoja odottamassa (${poistot.length})</h2><ul>${poistot
					.map((r) => rivi(r.otsikko ?? r.ulkoinenId, 'poistettu kannasta', r.virhe))
					.join('')}</ul>`
			: '',
	].join('\n');
}

function kutsutTaulu(db: Kanta): string {
	const rivit = db
		.prepare(
			`SELECT id, rooli, kesto_ms, prompt_tokenit, completion_tokenit, yritykset, ok, virhe, kutsuttu_at
			   FROM gemma_kutsut ORDER BY id DESC LIMIT 50`,
		)
		.all() as Record<string, unknown>[];
	if (rivit.length === 0) return '<p>Ei kutsuja vielä.</p>';
	const solut = rivit
		.map(
			(r) => `<tr><td>${escape(r.kutsuttu_at)}</td><td>${escape(r.rooli)}</td>
<td>${r.ok ? 'ok' : `<strong>fail</strong> ${escape(r.virhe)}`}</td>
<td>${escape(Math.round(Number(r.kesto_ms ?? 0) / 100) / 10)} s</td>
<td>${escape(r.prompt_tokenit)}/${escape(r.completion_tokenit)}</td>
<td>${escape(r.yritykset)}</td></tr>`,
		)
		.join('');
	return `<div class="vieritin"><table><tr><th>aika</th><th>rooli</th><th>tulos</th><th>kesto</th><th>tokenit</th><th>yrit.</th></tr>${solut}</table></div>`;
}


// ── Loki (T34) ──────────────────────────────────────────────────────────────

/** Näytettävä siivu kerrallaan. Loki kasvaa rajatta (§B39); puhelin ei jaksa koko historiaa. */
const LOKI_RAJA = 200;

const TASOT: Taso[] = ['debug', 'info', 'varoitus', 'virhe'];

const TASO_MERKKI: Record<Taso, string> = {
	debug: '·',
	info: 'i',
	varoitus: '!',
	virhe: '✕',
};

/** Suodatin lomakkeena eikä JS:nä: `GET`-lomake on jaettava linkki ja toimii ilman skriptiä. */
function lokiSuodatin(db: Kanta, taso: string, lahde: string, ajoId: number | null): string {
	const valinnat = (nimi: string, arvot: string[], valittu: string, tyhja: string) =>
		`<label>${escape(nimi)} <select name="${escape(nimi)}">` +
		`<option value="">${escape(tyhja)}</option>` +
		arvot
			.map((a) => `<option value="${escape(a)}"${a === valittu ? ' selected' : ''}>${escape(a)}</option>`)
			.join('') +
		'</select></label>';
	const ajo = ajoId === null ? '' : `<input type="hidden" name="ajo" value="${ajoId}">`;
	return `<form class="suodatin" method="get" action="/loki">
${valinnat('taso', TASOT, taso, 'kaikki tasot')}
${valinnat('lahde', lokinLahteet(db), lahde, 'kaikki lähteet')}
${ajo}<button>Suodata</button>${ajoId === null ? '' : ` <a href="/loki">Poista ajorajaus #${ajoId}</a>`}
</form>`;
}

function lokiRivi(r: LokiRivi): string {
	// Rakenteinen data on lokin syy olla kantataulu (§C3), mutta **suljettuna**: mitattu 390 px:llä
	// että avoin `data_json` (stack trace mukana) vei yhdeltä riviltä koko ruudun, jolloin lokista
	// ei näe mitä juuri tapahtui — sama vika kuin §R91:n murskattu sarake, eri suunnasta.
	const data =
		r.data === null || r.data === undefined
			? ''
			: `<details class="lokidata"><summary>data</summary><code>${escape(JSON.stringify(r.data, null, 1))}</code></details>`;
	const ajo = r.ajo_id === null ? '—' : `<a href="/ajo/${r.ajo_id}">#${r.ajo_id}</a>`;
	return `<tr class="taso-${escape(r.taso)}"><td class="aika">${escape(r.aika)}</td>
<td><span class="merkki">${escape(TASO_MERKKI[r.taso] ?? '?')} ${escape(r.taso)}</span></td>
<td class="lahde">${escape(r.lahde)}</td><td>${escape(r.viesti)}${data}</td><td>${ajo}</td></tr>`;
}

/** `/loki`: uusin ensin, suodatus tasolla ja lähteellä, ajo-id linkittää keskusteluun. */
function lokiNakyma(db: Kanta, haku: URLSearchParams): string {
	const taso = TASOT.includes(haku.get('taso') as Taso) ? (haku.get('taso') as Taso) : '';
	const lahde = haku.get('lahde') ?? '';
	const ajoRaaka = Number(haku.get('ajo'));
	const ajoId = Number.isInteger(ajoRaaka) && ajoRaaka > 0 ? ajoRaaka : null;

	const rivit = haeLoki(db, {
		...(taso ? { taso: taso as Taso } : {}),
		...(lahde ? { lahde } : {}),
		...(ajoId === null ? {} : { ajoId }),
		raja: LOKI_RAJA,
	});
	const suodatin = lokiSuodatin(db, taso, lahde, ajoId);
	if (rivit.length === 0) return `${suodatin}<p>Ei lokirivejä näillä ehdoilla.</p>`;
	return `${suodatin}<div class="vieritin"><table>
<tr><th>aika</th><th>taso</th><th>lähde</th><th>viesti</th><th>ajo</th></tr>
${rivit.map(lokiRivi).join('')}</table></div>
<p class="tila">${rivit.length} riviä (enintään ${LOKI_RAJA}).</p>`;
}

/**
 * Kuka rivin kirjasi (§C6). Tämä on `/perhe`n olemassaolon syy: ilman sitä ei näe mitä malli on
 * itse oppinut ja mitä ihminen on syöttänyt, koska molemmat päätyvät samaan tauluun (§R98).
 */
const KIRJAAJA_MERKKI: Record<string, string> = { siemen: '🌱', kasin: '🧍', agentti: '🤖' };

function kirjaaja(arvo: string, lahde?: string): string {
	const merkki = KIRJAAJA_MERKKI[arvo] ?? '?';
	const selite = lahde === undefined ? arvo : `${arvo} · ${lahde}`;
	return `<span class="merkki" title="${escape(selite)}">${escape(merkki)} ${escape(arvo)}</span>`;
}

/** Poistonappi yhdelle riville. Kaikki `/perhe`n kirjoitukset ovat POSTeja samaan polkuun. */
function perheNappi(toimi: string, kentat: Record<string, string | number>, teksti: string, otsikko: string): string {
	const piilo = Object.entries(kentat)
		.map(([k, v]) => `<input type="hidden" name="${escape(k)}" value="${escape(v)}">`)
		.join('');
	return `<form method="post" action="/perhe" style="display:contents"><input type="hidden" name="toimi" value="${escape(toimi)}">${piilo}<button class="poista" title="${escape(otsikko)}">${escape(teksti)}</button></form>`;
}

function piirreValinta(): string {
	return `<select name="laji" aria-label="piirteen laji">${PIIRRE_LAJIT.map(
		(l) => `<option value="${escape(l)}">${escape(l)}</option>`,
	).join('')}</select>`;
}

function henkiloKortti(h: HenkiloRivi): string {
	const aliakset =
		h.aliakset.length === 0
			? '<span class="tyhja">ei nimimuotoja</span>'
			: h.aliakset
					.map(
						(a) =>
							`<span class="palanen">${escape(a.alias)} <span class="laji">${escape(a.laji)}</span> ${kirjaaja(a.kirjaaja, a.lahde)} ${perheNappi('poista-alias', { id: a.id }, '✕', `Poista nimimuoto ${a.alias}`)}</span>`,
					)
					.join('');
	const piirteet =
		h.piirteet.length === 0
			? '<span class="tyhja">ei piirteitä</span>'
			: h.piirteet
					.map(
						(p) =>
							`<span class="palanen"><span class="laji">${escape(p.laji)}</span> ${escape(p.arvo)} ${kirjaaja(p.kirjaaja, p.lahde)} ${perheNappi('poista-piirre', { id: p.id }, '✕', `Poista piirre ${p.arvo}`)}</span>`,
					)
					.join('');
	// Poistettu henkilö herätetään samalla `lisaaHenkilo`lla joka loi hänet (nimi on UNIQUE):
	// oma "palauta"-polku olisi toinen kirjoitustapa samaan riviin (§V24).
	const toiminto = h.aktiivinen
		? perheNappi('poista-henkilo', { id: h.id }, '🗑', `Poista ${h.nimi}`)
		: perheNappi('lisaa-henkilo', { nimi: h.nimi, rooli: h.rooli }, '↩', `Palauta ${h.nimi}`);
	return `<li class="kortti${h.aktiivinen ? '' : ' poistettu'}">
<div class="paa"><b>${escape(h.nimi)}</b><span class="merkki">${escape(h.rooli)}</span>${kirjaaja(h.kirjaaja)}${h.aktiivinen ? '' : '<span class="merkki">poistettu</span>'}${toiminto}</div>
<div class="palaset">${aliakset}</div>
<div class="palaset">${piirteet}</div>
<details class="lisaa"><summary>Muokkaa, lisää nimimuoto tai piirre</summary>
<form class="rivilomake" method="post" action="/perhe"><input type="hidden" name="toimi" value="muokkaa-henkilo"><input type="hidden" name="id" value="${h.id}">
<input name="nimi" value="${escape(h.nimi)}" aria-label="nimi" required>
<select name="rooli" aria-label="rooli"><option value="lapsi"${h.rooli === 'lapsi' ? ' selected' : ''}>lapsi</option><option value="aikuinen"${h.rooli === 'aikuinen' ? ' selected' : ''}>aikuinen</option></select>
<button>Tallenna nimi ja rooli</button></form>
<form class="rivilomake" method="post" action="/perhe"><input type="hidden" name="toimi" value="lisaa-alias"><input type="hidden" name="henkilo" value="${escape(h.nimi)}">
<input name="muoto" placeholder="nimimuoto tai taivutus" aria-label="nimimuoto" required>
<select name="laji" aria-label="nimimuodon laji"><option value="lempinimi">lempinimi</option><option value="taivutus">taivutus</option><option value="kirjoitusvirhe">kirjoitusvirhe</option></select>
<button>Lisää nimimuoto</button></form>
<form class="rivilomake" method="post" action="/perhe"><input type="hidden" name="toimi" value="lisaa-piirre"><input type="hidden" name="henkilo" value="${escape(h.nimi)}">
${piirreValinta()}<input name="arvo" placeholder="piirteen arvo" aria-label="piirteen arvo" required>
<button>Lisää piirre</button></form>
</details></li>`;
}

function paikkaKortti(p: PaikkaRivi): string {
	const aliakset =
		p.aliakset.length === 0
			? '<span class="tyhja">ei aliaksia</span>'
			: p.aliakset
					.map(
						(a) =>
							`<span class="palanen">${escape(a.alias)} ${kirjaaja(a.kirjaaja)} ${perheNappi('poista-paikka-alias', { id: a.id }, '✕', `Poista alias ${a.alias}`)}</span>`,
					)
					.join('');
	const toiminto = p.aktiivinen
		? perheNappi('poista-paikka', { id: p.id }, '🗑', `Poista ${p.nimi}`)
		: perheNappi('lisaa-paikka', { nimi: p.nimi, laji: p.laji ?? '' }, '↩', `Palauta ${p.nimi}`);
	return `<li class="kortti${p.aktiivinen ? '' : ' poistettu'}">
<div class="paa"><b>${escape(p.nimi)}</b>${p.laji ? `<span class="merkki">${escape(p.laji)}</span>` : ''}${kirjaaja(p.kirjaaja)}${p.aktiivinen ? '' : '<span class="merkki">poistettu</span>'}${toiminto}</div>
<div class="palaset">${aliakset}</div>
<details class="lisaa"><summary>Muokkaa tai lisää alias</summary>
<form class="rivilomake" method="post" action="/perhe"><input type="hidden" name="toimi" value="muokkaa-paikka"><input type="hidden" name="id" value="${p.id}">
<input name="nimi" value="${escape(p.nimi)}" aria-label="nimi" required>
<input name="laji" value="${escape(p.laji ?? '')}" placeholder="laji (valinnainen)" aria-label="laji">
<button>Tallenna nimi ja laji</button></form>
<form class="rivilomake" method="post" action="/perhe"><input type="hidden" name="toimi" value="lisaa-paikka-alias"><input type="hidden" name="id" value="${p.id}">
<input name="alias" placeholder="paikan alias tai taivutus" aria-label="paikan alias" required>
<button>Lisää alias</button></form></details></li>`;
}

/**
 * `/perhe`: perhetieto sellaisena kuin se kannassa on — myös poistetut rivit, koska poisto on
 * pehmeä (§R99) ja ihmisen pitää nähdä mitä hän poisti.
 *
 * Sivu ei kirjoita itse mitään: jokainen lomake menee `src/perhe.ts`:n funktioon, samaan johon
 * mallin toolit menevät (§C1, §V24). Ainoa ero on `kirjaaja='kasin'`.
 */
function perheNakyma(db: Kanta, haku: URLSearchParams): string {
	const { henkilot, paikat } = haePerheHallinta(db);
	const virhe = haku.get('virhe');
	const ilmoitus = virhe ? `<p class="virhe">${escape(virhe)}</p>` : '';
	return `${ilmoitus}<h2>Henkilöt</h2>
<ul class="kortit">${henkilot.map(henkiloKortti).join('')}</ul>
${henkilot.length === 0 ? '<p class="tyhja">Ei henkilöitä. Aja <code>npm run kylva</code> tai lisää alta.</p>' : ''}
<form class="rivilomake" method="post" action="/perhe"><input type="hidden" name="toimi" value="lisaa-henkilo">
<input name="nimi" placeholder="uuden henkilön nimi" aria-label="henkilön nimi" required>
<select name="rooli" aria-label="rooli"><option value="lapsi">lapsi</option><option value="aikuinen">aikuinen</option></select>
<button>Lisää henkilö</button></form>

<h2>Paikat</h2>
<ul class="kortit">${paikat.map(paikkaKortti).join('')}</ul>
${paikat.length === 0 ? '<p class="tyhja">Ei paikkoja.</p>' : ''}
<form class="rivilomake" method="post" action="/perhe"><input type="hidden" name="toimi" value="lisaa-paikka">
<input name="nimi" placeholder="uuden paikan nimi" aria-label="paikan nimi" required>
<input name="laji" placeholder="laji (valinnainen)" aria-label="paikan laji">
<button>Lisää paikka</button></form>
<p class="tila">🌱 siemen · 🧍 käsin · 🤖 malli. Poisto on pehmeä: poistettu rivi jää tapahtumiin.</p>`;
}

/**
 * Kaikki `/perhe`n kirjoitukset. Sivu vain purkaa lomakkeen ja kutsuu `src/perhe.ts`:ää —
 * validointi, idempotenssi ja lähdemerkintä ovat siellä, koska mallin toolit käyttävät samoja
 * funktioita (§C1). Sivulla oma tarkistus tarkoittaisi kahta eri käytöstä samalle syötteelle.
 */
function perheKirjoitus(db: Kanta, runko: URLSearchParams): void {
	const teksti = (nimi: string): string => runko.get(nimi) ?? '';
	const id = Number(runko.get('id'));
	switch (runko.get('toimi')) {
		case 'lisaa-henkilo':
			lisaaHenkilo(db, teksti('nimi'), teksti('rooli') === 'aikuinen' ? 'aikuinen' : 'lapsi', 'kasin');
			return;
		// Muokkaus on olemassa siksi ettei kirjoitusvirheen korjaus vaadi poistoa ja uutta riviä:
		// poistettu rivi jää tapahtumiin kiinni (§R99), joten kirjoitusvirheen korjaus poistamalla
		// jättäisi väärin kirjoitetun nimen menneisiin tapahtumiin. Muokkaus muuttaa saman rivin, jolloin historia korjautuu mukana.
		case 'muokkaa-henkilo':
			muokkaaHenkilo(db, id, {
				nimi: teksti('nimi'),
				rooli: teksti('rooli') === 'aikuinen' ? 'aikuinen' : 'lapsi',
			});
			return;
		case 'muokkaa-paikka':
			muokkaaPaikka(db, id, { nimi: teksti('nimi'), laji: teksti('laji') === '' ? null : teksti('laji') });
			return;
		case 'poista-henkilo':
			poistaHenkilo(db, id);
			return;
		case 'lisaa-alias':
			lisaaNimimuoto(
				db,
				teksti('henkilo'),
				teksti('muoto'),
				teksti('laji') as 'lempinimi' | 'taivutus' | 'kirjoitusvirhe',
				'korjaus',
				'kasin',
			);
			return;
		case 'poista-alias':
			poistaNimimuoto(db, id);
			return;
		case 'lisaa-piirre':
			lisaaPiirre(db, teksti('henkilo'), teksti('laji') as PiirreLaji, teksti('arvo'), 'korjaus', 'kasin');
			return;
		case 'poista-piirre':
			poistaPiirre(db, id);
			return;
		case 'lisaa-paikka':
			lisaaPaikka(db, teksti('nimi'), teksti('laji') === '' ? null : teksti('laji'), 'kasin');
			return;
		case 'poista-paikka':
			poistaPaikka(db, id);
			return;
		case 'lisaa-paikka-alias':
			lisaaPaikkaAlias(db, id, teksti('alias'), 'kasin');
			return;
		case 'poista-paikka-alias':
			poistaPaikkaAlias(db, id);
			return;
		default:
			throw new Error(`Tuntematon perhetoimi "${runko.get('toimi')}".`);
	}
}

/**
 * `/ajo/:id`: yhden ajon keskustelu ja sen konejälki vierekkäin. Tämä on se kysymys johon
 * `/loki`n ajo-linkki vastaa — "mitä minulle sanottiin" ja "mitä koneessa tapahtui" ovat sama
 * hetki kahdesta suunnasta, eikä chatin virrasta (kaikkien ajojen sekoitus) erota kumpaakaan.
 */
function ajoSivu(db: Kanta, id: number): string | null {
	const ajo = haeAjo(db, id);
	if (!ajo) return null;
	const kesto =
		kannanAika(ajo.alkoi_at) !== null && kannanAika(ajo.paattyi_at) !== null
			? `${Math.round((kannanAika(ajo.paattyi_at)! - kannanAika(ajo.alkoi_at)!) / 100) / 10} s`
			: '—';
	const kentat: [string, unknown][] = [
		['tila', ajo.tila],
		['luotu', ajo.luotu_at],
		['alkoi', ajo.alkoi_at ?? '—'],
		['päättyi', ajo.paattyi_at ?? '—'],
		['kesto', kesto],
		['luokka', ajo.luokka ?? '—'],
		['uudelleenajo ajosta', ajo.uudelleenAjosta === null ? '—' : `#${ajo.uudelleenAjosta}`],
		['virhe', ajo.virhe ?? '—'],
	];
	const taulu = kentat.map(([k, v]) => `<tr><th>${escape(k)}</th><td>${escape(v)}</td></tr>`).join('');
	const puheet = haeKeskustelu(db, { ajoId: id });
	// Sama renderöinti kuin chatissa: kuva-ajon luokka ja uudelleenajonappi kuuluvat myös tänne,
	// koska tämä on se sivu jolta epäonnistumista tullaan katsomaan jälkikäteen (§C8).
	const kuvaAjo = haeKuvaAjot(db, [id]).get(id);
	const lokit = haeLoki(db, { ajoId: id, raja: LOKI_RAJA });
	const lokiOsa = lokit.length
		? `<div class="vieritin"><table><tr><th>aika</th><th>taso</th><th>lähde</th><th>viesti</th><th>ajo</th></tr>
${lokit.map(lokiRivi).join('')}</table></div>`
		: '<p>Ei lokirivejä tälle ajolle.</p>';
	return sivu(
		`Ajo #${id}`,
		`<div class="vieritin kentat"><table>${taulu}</table></div>
<h2>Keskustelu</h2><div class="virta">${puheet.map((r) => puheenvuoro(r, kuvaAjo)).join('') || '<p>Ei puheenvuoroja.</p>'}</div>
<h2>Koneen jälki</h2>${lokiOsa}`,
		{ polku: '/loki' },
	);
}

/** "Miksi tämä tapahtuma on tässä" — vastattavissa kannasta, ei lokeja kaivamalla. */
function tapahtumaSivu(db: Kanta, id: number): string | null {
	const r = db
		.prepare(
			`SELECT t.*, (SELECT group_concat(h.nimi, ', ') FROM tapahtuma_henkilot th
			   JOIN henkilot h ON h.id = th.henkilo_id WHERE th.tapahtuma_id = t.id) AS henkilot,
			   s.teksti AS syote, g.rooli AS kutsu_rooli, g.vastaus AS kutsu_vastaus
			 FROM tapahtumat t
			 LEFT JOIN syotteet s ON s.id = t.syote_id
			 LEFT JOIN gemma_kutsut g ON g.id = t.gemma_kutsu_id
			 WHERE t.id = ?`,
		)
		.get(id) as Record<string, unknown> | undefined;
	if (!r) return null;

	const kentat: [string, unknown][] = [
		['alku', r.alku],
		['loppu', r.loppu],
		['laji', r.laji],
		['henkilöt', r.henkilot ?? '—'],
		['lähde', r.lahde],
		['toisto', r.toisto_saanto ? `${r.toisto_saanto} → ${r.toisto_loppu_pvm ?? `${r.toisto_kerrat} kertaa`}` : '—'],
		['kuvaus', r.kuvaus ?? '—'],
		['luotu', r.luotu_at],
		['muokattu', r.muokattu_at ?? '—'],
	];
	const taulu = kentat.map(([k, v]) => `<tr><th>${escape(k)}</th><td>${escape(v)}</td></tr>`).join('');
	const alkupera = r.syote
		? `<h2>Syöte josta tämä syntyi</h2><pre>${escape(r.syote)}</pre>`
		: '<h2>Alkuperä</h2><p>Ei syötettä — rivi on tuotu tai luotu käsin.</p>';
	const vastaus = r.kutsu_vastaus ? `<h2>Gemman vastaus</h2><pre>${escape(r.kutsu_vastaus)}</pre>` : '';
	return sivu(String(r.otsikko), `<div class="vieritin kentat"><table>${taulu}</table></div>${alkupera}${vastaus}`);
}

/**
 * Oletusajo: sama `ajaViesti` jota CLI käyttää. Ladataan vasta kutsuttaessa, jotta sivun
 * testaaminen ei vedä mallikerrosta mukaan.
 */
async function oletusAjo(teksti: string, db: Kanta, kanava: Kanava): Promise<AjoYhteenveto> {
	const { ajaViesti } = await import('./cli.ts');
	const tulos = await ajaViesti({ teksti, db, lahde: 'sivu', kanava });
	return {
		ok: tulos.ok,
		teksti: tulos.teksti,
		luodut: tulos.luodut,
		siirretyt: tulos.siirretyt,
		kestoMs: tulos.kestoMs,
	};
}
