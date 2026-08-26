// Ainoa Gemma-kutsupolku (SPEC §V2). Jokainen kuluttaja — CLI, evalajuri, myöhemmät agentit —
// kutsuu `kutsuGemma()`:aa, koska vain täältä saa kolme asiaa jotka eivät saa jäädä
// kutsupaikan muistin varaan:
//
//   1. auditointi `gemma_kutsut`-tauluun (§C8): rooli, prompt, vastaus, tokenit, kesto,
//      yritykset, ok/fail — myös silloin kun kutsu kaatui,
//   2. WoL-toipuminen (§R1): isomankeli nukkuu, ja yhteysvirhe on normaali tila eikä bugi,
//   3. rakenteinen tulos: JSON poimitaan aidasta (§R4) ja validoidaan valibot-skeemalla, joten
//      kutsupaikka ei koskaan näe muotoa jota se ei odottanut.
//
// Mallikutsu itse kulkee Fluen mallikerroksen läpi (§C5b) — tämä moduuli ei tunne HTTP:tä.
// `status: 'unclear'` on ONNISTUMINEN (§C4, §V5): se on mallin kelvollinen vastaus, ei virhe,
// ja se auditoituu `ok = 1`:llä. Vain jäsentymätön, skeeman rikkova tai kaatunut kutsu on fail.
import { createHash } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { init, observe } from '@flue/runtime';
import * as v from 'valibot';
import { avaaKanta } from './kanta.ts';
import { varoitus } from './loki.ts';
import type { Kuvaliite } from './kuva.ts';
import { LLAMA_URL } from './provider.ts';
import { ihmisenOdotusMs } from './konteksti.ts';

/**
 * Kannan tyyppi johdetaan `avaaKanta()`:sta eikä importata `node:sqlite`:stä. §V6 tarkistetaan
 * grepillä, joten pelkkä tyyppi-importti näyttäisi rikkoneelta invariantilta vaikka kukaan ei avaa
 * kantaa ohi `src/kanta.ts`:n — ja invariantti jonka pitää selittää poikkeuksiaan lakkaa toimimasta.
 */
type Kanta = ReturnType<typeof avaaKanta>;

/** Fluen agenttifunktio. Ei tyypitetä tarkemmin — `init()` ottaa funktioarvon sellaisenaan. */
type Agentti = (...args: never[]) => string;

/**
 * Henkilötunnistuksen vastausmuoto (roles/tunnista-henkilo-*.md). Skeema asuu koodissa, prompti
 * roolitiedostossa (§C7) — skeema on kutsupaikan sopimus, ei mallin ohje.
 */
export const TunnistusSkeema = v.object({
	henkilot: v.array(v.string()),
	status: v.picklist(['ok', 'unclear']),
	kysymys: v.optional(v.string()),
});
export type Tunnistus = v.InferOutput<typeof TunnistusSkeema>;

/**
 * Julisteesta poimitun tapahtuman muoto (roles/poimi-juliste.md). `looseObject`, koska prompti
 * sallii mallin lisätä kenttiä joita tämä sopimus ei vielä tunne — tiukka `object` **pudottaisi**
 * ne hiljaa ja tekisi mittaamattomasta kentästä näkymättömän.
 *
 * Jokainen aidosti puuttuva kenttä on `nullable` eikä vain `optional`: §V44 vaatii että puute
 * kirjoitetaan `null`:iksi, ja skeema joka hylkäisi `null`:in pakottaisi mallin takaisin siihen
 * poisjättämiseen josta T57:n vika johtui (§R158).
 */
export const JulisteTapahtumaSkeema = v.looseObject({
	otsikko: v.string(),
	alku: v.optional(v.nullable(v.string())),
	loppu: v.optional(v.nullable(v.string())),
	paikka: v.optional(v.nullable(v.string())),
	kokopaiva: v.optional(v.nullable(v.boolean())),
	toistuu: v.optional(v.nullable(v.string())),
	viikonpaiva: v.optional(v.nullable(v.string())),
	ensimmainen_kerta: v.optional(v.nullable(v.string())),
	toisto_loppu: v.optional(v.nullable(v.string())),
	/**
	 * Kenelle tapahtuma kuuluu (T68, §B66). Tulee **ihmisen saatteesta**, ei julisteesta: juliste
	 * ei kerro kenelle se on. `null` on oletus ja oikea vastaus aina kun saate ei nimeä ketään
	 * tai nimeää jonkun jota perheessä ei ole — väärä henkilö on pahempi kuin tyhjä, koska
	 * tyhjän ihminen korjaa ja väärän hän uskoo.
	 */
	henkilo: v.optional(v.nullable(v.string())),
	/**
	 * Onko tämä rivi jo tiedossa (T70, §C4). Mallin päätös `kalenteri_hae_muisti`-toolin
	 * aineistosta, ei koodin otsikkovertailu — ja **rivi jää listaan**: duplikaatti on näkyvä
	 * merkintä ihmiselle ("tämä on jo kalenterissa"), ei hiljainen pudotus (§C8). Hiljainen
	 * pudotus olisi erottamaton siitä ettei mallia kiinnostanut lukea riviä lainkaan.
	 *
	 * Sallii merkkijonon ja olion samasta syystä kuin `kysymykset`: viittaus voi tulla joko
	 * muodossa `"tapahtuma 12"` tai rakenteisena, eikä muoto ole se asia jota mitataan.
	 */
	duplikaatti: v.optional(v.nullable(v.union([v.string(), v.looseObject({})]))),
});

/**
 * Koko vastaus. `kysymykset` sallii sekä merkkijonon että olion: T57 mittasi molemmat muodot,
 * ja voittaja tuottaa merkkijonoja — mutta rakenteinen muoto on yhä kelvollinen vastaus eikä
 * skeeman kuulu hylätä sitä muotovirheenä (§C4: epävarmuus on tulos, ei vika).
 */
export const JulisteSkeema = v.looseObject({
	tapahtumat: v.array(JulisteTapahtumaSkeema),
	kysymykset: v.array(v.union([v.string(), v.looseObject({})])),
});
export type JulisteTulos = v.InferOutput<typeof JulisteSkeema>;

export type Vikatyyppi = 'ei-jasentynyt' | 'skeema' | 'virhe';

export type GemmaTulos<T> =
	| { ok: true; data: T; kutsuId: number; yritykset: number; kestoMs: number; raaka: string }
	| {
			ok: false;
			syy: Vikatyyppi;
			virhe: string;
			kutsuId: number;
			yritykset: number;
			kestoMs: number;
			raaka: string;
	  };

export type KutsuOptiot<T> = {
	/** Fluen agentti joka rakentaa systempromptin roolitiedostosta. */
	agentti: Agentti;
	/** Auditointiin kirjattava rooli, esim. `tunnista-henkilo-b`. */
	rooli: string;
	/** Käyttäjäviesti (se teksti josta tapahtuma yritetään tunnistaa). */
	viesti: string;
	/**
	 * Kuvaliitteet samassa viestissä (`lueKuva()`). Vaatii mallilta `input: ['text','image']` —
	 * ilman sitä Flue ei lähetä liitettä eikä virhettä, vaan kuva katoaa hiljaa.
	 */
	kuvat?: Kuvaliite[];
	/** Vastauksen muoto. Rikkinäinen vastaus on `skeema`-vika, ei hiljainen läpimeno. */
	skeema: v.BaseSchema<unknown, T, v.BaseIssue<unknown>>;
	/** Kannassa oleva syöterivi, jos kutsu syntyi sellaisesta. */
	syoteId?: number;
	/** Avoin kanta. Ilman tätä moduuli avaa ja sulkee oman yhteytensä per kutsu. */
	db?: Kanta;
	/** Fluen instanssitunnus; oletuksena satunnainen, jotta kutsut eivät jaa kontekstia. */
	id?: string;
	/** Kuinka monta yritystä yhteensä (ei "lisäyritystä"). Oletus 2. */
	yritykset?: number;
};

// ─────────────────────────────── Stubi (§C6) ───────────────────────────────

/**
 * `GEMMA_STUB=true` katkaisee koko malliverkon: testit ajavat ilman isomankelia (§V3), mutta
 * kulkevat muuten SAMAN polun läpi — sama JSON-poiminta, sama skeemavalidointi, sama
 * auditointirivi. Stubi joka ohittaisi nämä testaisi eri koodia kuin tuotanto ajaa.
 *
 * Paluuarvo saa olla lupaus: oikea malli tekee kutsun aikana tooli-kutsuja, joten myös stubin
 * pitää voida ajaa niitä (asynkronisia) sivuvaikutuksia — muuten silmukan testaaminen vaatisi
 * eri polun kuin tuotanto käyttää.
 */
export type Stubi = (rooli: string, viesti: string, kuvat?: Kuvaliite[]) => string | Promise<string>;

const OLETUSSTUBI: Stubi = () =>
	'```json\n{"henkilot": [], "status": "unclear", "kysymys": "Kenen tapahtuma tämä on?"}\n```';

let stubi: Stubi = OLETUSSTUBI;

export function stubiPaalla(env: NodeJS.ProcessEnv = process.env): boolean {
	return env.GEMMA_STUB === 'true';
}

/** Asettaa stubivastauksen ja palauttaa palautusfunktion (`afterEach`-ystävällinen). */
export function asetaStubi(uusi: Stubi): () => void {
	const vanha = stubi;
	stubi = uusi;
	return () => {
		stubi = vanha;
	};
}

// ─────────────────────────── JSON aidan sisältä (§R4) ───────────────────────────

/**
 * Malli aitaa JSONin ```json-lohkoon ja saattaa selittää sen ympärille. Muu teksti ei ole virhe
 * eikä sitä yritetä ymmärtää.
 *
 * Kaksi vaihetta, koska uloin `{…}` yksin ei riitä: **malli voi palauttaa useita lohkoja
 * peräkkäin.** Mitattu T6:ssa 2026-08-18 — monitapahtumaisessa viestissä (gold-viesti 29, 4
 * tapahtumaa) malli tuotti neljä kelvollista JSON-lohkoa, ja uloin-strategia liitti ne yhdeksi
 * rikkinäiseksi merkkijonoksi. Tulos kirjautui `ei-jasentynyt`-vikana, vaikka vika oli meidän:
 * malli teki juuri sen mitä viesti edellytti. Siksi toinen vaihe poimii **ensimmäisen
 * tasapainoisen lohkon**.
 */
export function poimiJson(teksti: string): unknown | null {
	const alku = teksti.indexOf('{');
	const loppu = teksti.lastIndexOf('}');
	if (alku === -1 || loppu <= alku) return null;
	try {
		return JSON.parse(teksti.slice(alku, loppu + 1));
	} catch {
		// V23-poikkeus: jäsentymätön vastaus ei ole nielty virhe vaan **mallin tulos**. Kutsuja
		// merkitsee sen syyksi `ei-jasentynyt`, kirjaa `gemma_kutsut`iin ja `auditoi` nostaa
		// epäonnistuneesta kutsusta lokirivin. Tässä lokitus toistaisi saman tiedon per yritys.
		const ensimmainen = ensimmainenLohko(teksti, alku);
		if (ensimmainen === null) return null;
		try {
			return JSON.parse(ensimmainen);
		} catch {
			return null; // V23-poikkeus: sama kuin yllä — tulos on `null`, ja syyn kirjaa kutsuja.
		}
	}
}

/** Ensimmäinen sulkeutuva `{…}` merkkijonot huomioiden — lainausmerkin sisällä oleva aalto ei laske. */
function ensimmainenLohko(teksti: string, alku: number): string | null {
	let syvyys = 0;
	let jonossa = false;
	let pakomerkki = false;
	for (let i = alku; i < teksti.length; i++) {
		const merkki = teksti[i];
		if (jonossa) {
			if (pakomerkki) pakomerkki = false;
			else if (merkki === '\\') pakomerkki = true;
			else if (merkki === '"') jonossa = false;
			continue;
		}
		if (merkki === '"') jonossa = true;
		else if (merkki === '{') syvyys++;
		else if (merkki === '}') {
			syvyys--;
			if (syvyys === 0) return teksti.slice(alku, i + 1);
		}
	}
	return null;
}

// ─────────────────────────── Isomankelin herätys (§R1) ───────────────────────────

// Kohteen MAC ja lähiverkon broadcast tulevat ympäristöstä, eivät koodista (§V29): repo on
// julkinen, ja laitteen MAC on laitetunniste. Ilman `ISOMANKELI_MAC`:ia herätystä ei yritetä —
// se on oikea käytös vieraalla koneella, jossa isomankelia ei ole.
export const ISOMANKELI_MAC = process.env.ISOMANKELI_MAC ?? '';
export const WOL_BROADCAST = process.env.WOL_BROADCAST ?? '255.255.255.255';
const WOL_PORTIT = [7, 9];

/**
 * Yhteysvirhe EI ole bugi vaan isomankelin normaali nukkumatila (CLAUDE.md: "isomankeli
 * nukkuu"). Erotellaan se mallin virheistä, koska vain tämä luokka ansaitsee WoL-herätyksen —
 * skeemavirheen uudelleenyritys herätyksen kera vain hukkaisi kolme minuuttia.
 */
export function onYhteysvirhe(e: unknown): boolean {
	const teksti = kokoVirhe(e).toLowerCase();
	return (
		teksti.includes('econnrefused') ||
		teksti.includes('ehostunreach') ||
		teksti.includes('enetunreach') ||
		teksti.includes('econnreset') ||
		teksti.includes('etimedout') ||
		teksti.includes('fetch failed') ||
		teksti.includes('socket hang up') ||
		// Fluen agenttipolku ei päästä alkuperäistä virhettä läpi: se kääriytyy
		// `OperationFailedError`iin jonka ainoa jäljelle jäävä jälki nukkuvasta koneesta on
		// `meta.reason: 'Connection error.'` (§B8). Ilman tätä riviä nukkuva isomankeli näytti
		// mallivirheeltä eikä herätystä koskaan yritetty.
		teksti.includes('connection error')
	);
}

/**
 * Virheteksti syineen. `message` + `cause`-ketju ei riitä: Fluen `OperationFailedError` kertoo
 * varsinaisen syyn **rakenteisissa kentissä** (`meta.reason`, `details`, `type`) ja jättää
 * `cause`n tyhjäksi, joten pelkkä ketjukävely tuotti `"[flue] Agent run failed (…) | [object
 * Object]"` — tekstin josta `onYhteysvirhe()` ei voinut tunnistaa nukkuvaa konetta (§B8).
 *
 * Siksi jokaisesta solmusta luetaan myös nämä kentät, ja tuntematon olio serialisoidaan JSONiksi
 * `String()`in sijaan. Luokittelu on merkkijonopohjainen, joten sen ainoa vaatimus on että syy
 * **päätyy merkkijonoon** — mitä leveämmin syy kerätään, sitä harvemmin luokittelu putoaa
 * hiljaa väärään haaraan.
 */
function kokoVirhe(e: unknown): string {
	const osat: string[] = [];
	let nyt: unknown = e;
	for (let i = 0; i < 5 && nyt != null; i++) {
		if (nyt instanceof Error) {
			osat.push(nyt.message, ...lisakentat(nyt));
			nyt = nyt.cause;
		} else if (typeof nyt === 'object') {
			osat.push(turvallinenJson(nyt));
			break;
		} else {
			osat.push(String(nyt));
			break;
		}
	}
	return osat.filter(Boolean).join(' | ');
}

/** Virheolion ei-standardit kentät joihin kehykset piilottavat varsinaisen syyn. */
function lisakentat(e: Error): string[] {
	const olio = e as unknown as Record<string, unknown>;
	const osat: string[] = [];
	for (const avain of ['type', 'code', 'details', 'reason']) {
		const arvo = olio[avain];
		if (typeof arvo === 'string' && arvo) osat.push(`${avain}=${arvo}`);
	}
	if (olio.meta && typeof olio.meta === 'object') osat.push(turvallinenJson(olio.meta));
	return osat;
}

/** Serialisointi ei saa kaataa virheen käsittelyä — syklinen olio on mahdollinen. */
function turvallinenJson(x: unknown): string {
	try {
		return JSON.stringify(x) ?? String(x);
	} catch {
		// V23-poikkeus: syklinen olio ei ole vika vaan serialisoinnin raja, ja tämä funktio on
		// nimenomaan se joka saa virheen kirjattavaan muotoon. Lokitus täältä olisi kehä.
		return String(x);
	}
}

/**
 * WoL-magic-paketti: 6 × 0xFF + kohteen MAC 16 kertaa. Exportattu jotta muoto on testattavissa
 * ilman että isomankeli pitää sammuttaa — herätys on polku jota ei voi harjoitella tuotannossa.
 */
export function magicPacket(mac: string): Buffer {
	const tavut = mac.split(/[:-]/).map((o) => Number.parseInt(o, 16));
	if (tavut.length !== 6 || tavut.some((t) => !Number.isInteger(t) || t < 0 || t > 255)) {
		throw new Error(`Kelvoton MAC: ${mac}`);
	}
	return Buffer.concat([Buffer.alloc(6, 0xff), Buffer.from(Array(16).fill(tavut).flat())]);
}

/** Lähettää magic-paketin. Ei odota mitään — herääminen todetaan `odotaGemmaa()`:lla. */
export async function lahetaWol(mac = ISOMANKELI_MAC, osoite = WOL_BROADCAST): Promise<boolean> {
	// Konfiguroimaton herätys ei ole virhe vaan "ei kohdetta" — kutsupolku jatkaa odottamiseen.
	// Paluuarvo kertoo **yritettiinkö herätystä**, ei heräsikö kone: ilman tätä eroa puuttuva
	// MAC näytti kutsupolulla täsmälleen samalta kuin nukkuva kone joka ei herännyt (§R211).
	if (!mac) return false;
	const paketti = magicPacket(mac);
	const soketti = createSocket('udp4');
	await new Promise<void>((resolve, reject) => {
		soketti.bind(() => {
			soketti.setBroadcast(true);
			let jaljella = WOL_PORTIT.length;
			for (const portti of WOL_PORTIT) {
				soketti.send(paketti, portti, osoite, (err) => {
					if (err) return reject(err);
					if (--jaljella === 0) resolve();
				});
			}
		});
	}).finally(() => soketti.close());
	return true;
}

/** Kysyy `/models`-päätepistettä kunnes malli vastaa tai aika loppuu. */
export async function odotaGemmaa(timeoutMs = 180_000, valiMs = 5_000): Promise<boolean> {
	const takaraja = Date.now() + timeoutMs;
	while (Date.now() < takaraja) {
		try {
			const vastaus = await fetch(`${LLAMA_URL}/models`, {
				signal: AbortSignal.timeout(4_000),
			});
			if (vastaus.ok) return true;
		} catch {
			// V23-poikkeus: nukkuva isomankeli on odotettu tila herätyksen aikana (§R1), ei virhe.
			// Lopputulos (heräsikö) palautuu kutsujalle, joka kirjaa sen.
		}
		await new Promise((r) => setTimeout(r, valiMs));
	}
	return false;
}

export type Heratys = {
	/** Lähtikö magic-paketti oikeasti. `false` = `ISOMANKELI_MAC` puuttuu, herätystä ei yritetty. */
	yritettiin: boolean;
	/** Vastasiko Gemma odotusajan sisällä. */
	herasi: boolean;
};

/**
 * WoL + odotus.
 *
 * Palauttaa **kaksi** tietoa, ei yhtä (§V55): yritettiinkö herätystä ja heräsikö kone. Pelkkä
 * `heräsi: false` oli R211:n hiljainen katkos — `.env`:stä puuttui `ISOMANKELI_MAC`, `lahetaWol()`
 * palasi heti, `odotaGemmaa()` odotti kolme minuuttia tyhjää ja kutsupolku kirjasi saman
 * "ei vastannut" -tuloksen kuin oikeasti nukkuvasta koneesta. Herätys oli kuollut kuukauden
 * ilman että yksikään lokirivi kertoi siitä.
 */
export async function heratäIsomankeli(timeoutMs = 180_000, mac = ISOMANKELI_MAC): Promise<Heratys> {
	const yritettiin = await lahetaWol(mac);
	// Ilman kohdetta ei ole mitään syytä odottaa kolmea minuuttia: kukaan ei ole heräämässä.
	if (!yritettiin) return { yritettiin, herasi: false };
	return { yritettiin, herasi: await odotaGemmaa(timeoutMs) };
}

/**
 * Herätysyritys lokiin. Puuttuva MAC on **konfiguraatiovika**, ei koneen tila — se ansaitsee
 * varoituksen, koska muuten se näyttää nukkuvalta koneelta (§V55). Ei heitä eikä estä
 * uudelleenyritystä: vastaanotto ei saa vaatia Gemmaa ollakseen hengissä (CLAUDE.md).
 */
export async function heratäJaKirjaa(
	db: ReturnType<typeof avaaKanta>,
	rooli: string,
): Promise<Heratys> {
	const tulos = await heratäIsomankeli();
	if (!tulos.yritettiin) {
		varoitus(
			db,
			'gemma',
			'Yhteysvirhe mutta herätystä ei yritetty: ISOMANKELI_MAC puuttuu ympäristöstä. ' +
				'Wake-on-LAN on pois päältä — nukkuva mallipalvelin ei herää itsestään.',
			{ data: { rooli, wolBroadcast: WOL_BROADCAST } },
		);
	}
	return tulos;
}

// ─────────────────────────── Tokenit ja prompt tapahtumavirrasta ───────────────────────────

type Havainto = {
	prompt?: string;
	promptTokenit?: number;
	completionTokenit?: number;
};

const havainnot = new Map<string, Havainto>();
let tarkkailijaPaalla = false;

/**
 * Tokenit ja *todella lähetetty* systemprompt luetaan Fluen tapahtumavirrasta, ei arvaamalla:
 * `turn_request` on ainoa paikka joka kantaa systempromptin, ja `turn.response.usage` ainoa
 * joka kantaa oikeat tokenimäärät. Ilman tätä auditointi kirjaisi sen mitä *luulimme*
 * lähettävämme (§C8: "prompt, vastaus, tokenit" — tarkoittaa lähetettyä, ei aiottua).
 *
 * Tarkkailija rekisteröidään täältä eikä `app.ts`:stä, koska `flue run` lataa vain
 * kohdeagentin — sama sijoituskaveat kuin `setProvider()`illa.
 */
function varmistaTarkkailija(): void {
	if (tarkkailijaPaalla) return;
	tarkkailijaPaalla = true;
	observe((tapahtuma: any) => {
		// `instanceId` on se tunnus jonka `init()`:lle annoimme; `conversationId` on Fluen oma
		// generoima. Mitattu 2026-08-18: molemmat ovat tapahtumassa, ja vain edellinen on meidän
		// avaimemme — pelkkä `conversationId ?? instanceId` ei koskaan osunut karttaan.
		const h = havainnot.get(tapahtuma.instanceId) ?? havainnot.get(tapahtuma.conversationId);
		if (!h) return;
		if (tapahtuma.type === 'turn_request') {
			const syote = tapahtuma.request?.input;
			if (syote) h.prompt = kokoaPrompt(syote);
		} else if (tapahtuma.type === 'turn' && tapahtuma.response?.usage) {
			// Summataan yli turnien: yksi kutsu voi tuottaa useamman turnin.
			// Välimuistista luetut tokenit ovat osa promptia: ilman niitä auditointi näyttäisi
			// promptin kutistuvan aina kun llama.cpp osuu prefix-välimuistiin.
			const kaytto = tapahtuma.response.usage;
			h.promptTokenit = (h.promptTokenit ?? 0) + (kaytto.input ?? 0) + (kaytto.cacheRead ?? 0);
			h.completionTokenit = (h.completionTokenit ?? 0) + (kaytto.output ?? 0);
		}
	});
}

/**
 * Auditointiin kirjoitettava promptin muoto. Exportattu koska se **on** §C8:n sopimus: mitä
 * `gemma_kutsut.prompt` sisältää on tarkistettavissa testillä eikä silmämääräisesti kannasta.
 */
export function kokoaPrompt(syote: { systemPrompt?: string; messages?: unknown[] }): string {
	const osat: string[] = [];
	if (syote.systemPrompt) osat.push(syote.systemPrompt);
	for (const viesti of syote.messages ?? []) osat.push(JSON.stringify(viesti, riisuKuvadata));
	return osat.join('\n---\n');
}

/**
 * `JSON.stringify`-replacer joka korvaa kuvan base64-tavut tiivisteellä. Ilman tätä yksi
 * julistekutsu kirjoittaisi satoja kilotavuja `gemma_kutsut.prompt`-sarakkeeseen ja tekisi
 * `/kutsut`-näkymästä käyttökelvottoman — auditoinnin arvo on siinä että sitä *luetaan*.
 *
 * Korvaus on tiiviste eikä `‹kuva›`, koska §C8:n mielekäs muoto on "mitä lähetettiin":
 * sha256 sitoo rivin niihin tavuihin jotka oikeasti menivät mallille (§R146).
 */
function riisuKuvadata(avain: string, arvo: unknown): unknown {
	if (avain !== 'data' || typeof arvo !== 'string' || arvo.length < 512) return arvo;
	const tiiviste = createHash('sha256').update(Buffer.from(arvo, 'base64')).digest('hex');
	return `‹binääri riisuttu: ${arvo.length} b64-merkkiä, sha256:${tiiviste}›`;
}

// ─────────────────────────── Auditointi (§C8) ───────────────────────────

type Auditrivi = {
	syoteId?: number;
	rooli: string;
	prompt: string;
	vastaus: string | null;
	promptTokenit: number | null;
	completionTokenit: number | null;
	kestoMs: number;
	yritykset: number;
	ok: boolean;
	virhe: string | null;
};

/**
 * Liiterivi auditointiin. **Fluen tapahtumavirta ei kerro liitteestä sitä mitä §V46 vaatii**:
 * havaittu viesti sisältää vain Fluen oman liite-id:n ja mimetyypin, ja kuvadata on korvattu
 * merkinnällä `[image data omitted from event]` ennen kuin `riisuKuvadata` ehtii nähdä sen
 * (mitattu T60:ssa oikealla kuvakutsulla — §R165:n "tiedostonimi jää näkyviin" ei pitänyt).
 * Tiedostonimi ja tiiviste ovat vain kutsupaikan tiedossa, joten ne liitetään auditriviin
 * täältä ja **erikseen merkittynä**: rivi ei väitä olevansa osa mallille lähtenyttä promptia.
 */
function liiterivi(kuvat: Kuvaliite[] | undefined): string {
	if (!kuvat || kuvat.length === 0) return '';
	const rivit = kuvat.map((k) => `${k.tiedostonimi} ${k.mimeType} ${k.tavuja} tavua sha256:${k.sha256}`);
	return `\n---\nliitteet (auditointi, ei osa promptia):\n${rivit.join('\n')}`;
}

/** Kirjaa yhden kutsun. Erillinen funktio, jotta testi voi lukea sen mitä tuotanto kirjoittaa. */
export function auditoi(db: Kanta, rivi: Auditrivi): number {
	const tulos = db
		.prepare(
			`INSERT INTO gemma_kutsut
			 (syote_id, rooli, prompt, vastaus, prompt_tokenit, completion_tokenit, kesto_ms, yritykset, ok, virhe)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		)
		.run(
			rivi.syoteId ?? null,
			rivi.rooli,
			rivi.prompt,
			rivi.vastaus,
			rivi.promptTokenit,
			rivi.completionTokenit,
			rivi.kestoMs,
			rivi.yritykset,
			rivi.ok ? 1 : 0,
			rivi.virhe,
		);
	const id = Number(tulos.lastInsertRowid);
	// Epäonnistunut kutsu on jo `gemma_kutsut`issa, mutta se taulu on oma näkymänsä (`/kutsut`):
	// yksi rivi lokiin tarkoittaa että "mikä meni pieleen tänään" on **yksi** kysely eikä kaksi.
	// Onnistunut kutsu ei kirjaa mitään — se olisi lokin suurin yksittäinen kasvaja (§B39).
	if (!rivi.ok) {
		varoitus(db, 'gemma', `Gemma-kutsu epäonnistui (${rivi.rooli})`, {
			data: { kutsuId: id, rooli: rivi.rooli, yritykset: rivi.yritykset, virhe: rivi.virhe, kestoMs: rivi.kestoMs },
		});
	}
	return id;
}

// ─────────────────────────── Kutsu ───────────────────────────

/**
 * Yksi rakenteinen Gemma-kutsu: viesti sisään, validoitu olio ulos, auditrivi kantaan.
 *
 * Uudelleenyritys kattaa kaksi eri vikaa eri syystä: yhteysvirhe → isomankeli nukkuu, herätä ja
 * yritä (§R1); jäsentymätön tai skeeman rikkova vastaus → malli tuotti muotovirheen, ja sama
 * prompti tuottaa usein toisella kerralla kelvollisen. Kumpaakaan ei korjata koodilla eikä
 * arvaamalla: virheellinen vastaus ei koskaan muutu `unclear`iksi (§C4 vs. mittarin
 * `ei-jasentynyt`), koska silloin mittaus näyttäisi parhaalta juuri kun se on rikki.
 */
export async function kutsuGemma<T>(optiot: KutsuOptiot<T>): Promise<GemmaTulos<T>> {
	const maxYritykset = Math.max(1, optiot.yritykset ?? 2);
	const id = optiot.id ?? `${optiot.rooli}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	const oma = optiot.db === undefined;
	const db = optiot.db ?? avaaKanta();
	const alkoi = Date.now();

	let raaka = '';
	let syy: Vikatyyppi | null = null;
	let virhe = '';
	let yritys = 0;
	let data: T | null = null;
	const havainto: Havainto = {};

	try {
		while (yritys < maxYritykset) {
			yritys++;
			syy = null;
			virhe = '';
			raaka = '';
			try {
				raaka = await yksiKutsu(optiot, `${id}-${yritys}`, havainto);
			} catch (e) {
				// V23-poikkeus: virhe säilyy `syy`/`virhe`-muuttujissa ja päätyy `auditoi`n kautta
				// sekä `gemma_kutsut`iin että lokiin (varoitus, kun kutsu päättyy ok:false).
				// Rivi per uudelleenyritys olisi kohinaa eikä uutta havaintoa.
				syy = 'virhe';
				virhe = kokoVirhe(e);
				if (onYhteysvirhe(e) && yritys < maxYritykset) {
					// Nukkuva isomankeli ei ole vika jonka kutsupaikan pitäisi nähdä — mutta
					// konfiguroimaton herätys on, ja se kirjataan (§V55).
					await heratäJaKirjaa(db, optiot.rooli);
					continue;
				}
				break;
			}

			const json = poimiJson(raaka);
			if (json === null) {
				syy = 'ei-jasentynyt';
				virhe = 'vastauksesta ei löytynyt JSON-lohkoa';
				continue;
			}

			const jasennetty = v.safeParse(optiot.skeema, json);
			if (!jasennetty.success) {
				syy = 'skeema';
				virhe = jasennetty.issues.map((i) => `${i.path?.map((p) => p.key).join('.') ?? ''}: ${i.message}`).join('; ');
				continue;
			}

			data = jasennetty.output;
			break;
		}

		const kestoMs = Date.now() - alkoi;
		const onnistui = data !== null && syy === null;
		const kutsuId = auditoi(db, {
			syoteId: optiot.syoteId,
			rooli: optiot.rooli,
			prompt: (havainto.prompt ?? optiot.viesti) + liiterivi(optiot.kuvat),
			vastaus: raaka || null,
			promptTokenit: havainto.promptTokenit ?? null,
			completionTokenit: havainto.completionTokenit ?? null,
			kestoMs,
			yritykset: yritys,
			ok: onnistui,
			virhe: onnistui ? null : `${syy}: ${virhe}`,
		});

		if (onnistui) return { ok: true, data: data as T, kutsuId, yritykset: yritys, kestoMs, raaka };
		return { ok: false, syy: syy ?? 'virhe', virhe, kutsuId, yritykset: yritys, kestoMs, raaka };
	} finally {
		if (oma) db.close();
	}
}

/** Yksi mallikierros: stubi tai Fluen mallikerros. Heittää yhteysvirheen sellaisenaan. */
async function yksiKutsu(
	optiot: KutsuOptiot<unknown>,
	id: string,
	havainto: Havainto,
): Promise<string> {
	if (stubiPaalla()) return stubi(optiot.rooli, optiot.viesti, optiot.kuvat);

	varmistaTarkkailija();
	havainnot.set(id, havainto);
	try {
		const kahva = init(optiot.agentti as never, { id });
		// Kuvaton kutsu lähtee paljaana merkkijonona kuten ennenkin — se on Fluen oma lyhenne
		// `{ kind: 'user', body }`:lle, ja sen säilyttäminen pitää tekstipolun tavu tavulta
		// samana kuin ennen tätä muutosta (§T58: tekstipolku ei saa regressoida).
		const viesti =
			optiot.kuvat && optiot.kuvat.length > 0
				? {
						kind: 'user' as const,
						body: optiot.viesti,
						attachments: optiot.kuvat.map((k) => ({
							type: 'image' as const,
							data: k.data,
							mimeType: k.mimeType,
							filename: k.tiedostonimi,
						})),
					}
				: optiot.viesti;
		const kuitti = await kahva.dispatch({ message: viesti });
		const vastaus = await kahva.read(kuitti);
		return vastaus.text ?? '';
	} finally {
		havainnot.delete(id);
	}
}

// ─────────────────────── Toolivetoinen ajo (T13, porras A6) ───────────────────────

export type AgenttiOptiot = {
	agentti: Agentti;
	rooli: string;
	viesti: string;
	/** Kuvaliitteet, ks. `KutsuOptiot.kuvat`. Toolivetoinen ajo lähettää ne samalla tavalla. */
	kuvat?: Kuvaliite[];
	syoteId?: number;
	db?: Kanta;
	id?: string;
	yritykset?: number;
	/**
	 * Yhden yrityksen aikaraja. Toolivetoinen ajo voi jäädä silmukkaan — mitattu T9:ssä: yksi
	 * gold-viesti kasvatti kontekstin 12 500 tokeniin eikä päättynyt lainkaan, ja ilman rajaa se
	 * jumitti koko ajon. Vastaanotto ei saa jäädä yhden viestin varaan (CLAUDE.md), joten raja on
	 * oletuksena päällä eikä valinnainen lisä.
	 */
	aikakatkaisuMs?: number;
};

export const AGENTTI_AIKAKATKAISU_MS = Number(process.env.GEMMA_AIKAKATKAISU_MS ?? 180_000);

export type AgenttiTulos = {
	ok: boolean;
	teksti: string;
	kutsuId: number;
	kestoMs: number;
	syy: Vikatyyppi | null;
	virhe: string;
};

/**
 * Monivaiheinen, toolivetoinen ajo: agentti tekee työn tooleilla ja palauttaa proosaa, ei JSONia.
 *
 * Erillinen `kutsuGemma`sta koska skeemapakko on siellä ominaisuus eikä muotoseikka: rakenteinen
 * kutsu, joka ei jäsenny, on vika. Täällä lopputulos EI ole vastausteksti vaan ne sivuvaikutukset
 * jotka toolit tekivät, joten jäsennettävää ei ole eikä `unclear`ia ole mielekästä etsiä tekstistä.
 *
 * Yhteinen osa säilyy: auditointi (§C8) ja WoL-toipuminen (§R1) kulkevat molemmilla poluilla
 * saman koodin kautta, koska §V2 sanoo "∀ Gemma-kutsu", ei "∀ rakenteinen Gemma-kutsu".
 */
export async function kutsuAgentti(optiot: AgenttiOptiot): Promise<AgenttiTulos> {
	const maxYritykset = Math.max(1, optiot.yritykset ?? 2);
	const id = optiot.id ?? `${optiot.rooli}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
	const oma = optiot.db === undefined;
	const db = optiot.db ?? avaaKanta();
	const alkoi = Date.now();

	let teksti = '';
	let syy: Vikatyyppi | null = null;
	let virhe = '';
	let yritys = 0;
	let onnistui = false;
	const havainto: Havainto = {};

	try {
		while (yritys < maxYritykset) {
			yritys++;
			syy = null;
			virhe = '';
			try {
				teksti = await yksiAgenttiKutsu(optiot, `${id}-${yritys}`, havainto);
				onnistui = true;
				break;
			} catch (e) {
				// V23-poikkeus: virhe säilyy `syy`/`virhe`-muuttujissa ja päätyy `auditoi`n kautta
				// sekä `gemma_kutsut`iin että lokiin (varoitus, kun kutsu päättyy ok:false).
				// Rivi per uudelleenyritys olisi kohinaa eikä uutta havaintoa.
				syy = 'virhe';
				virhe = kokoVirhe(e);
				if (onYhteysvirhe(e) && yritys < maxYritykset) {
					await heratäJaKirjaa(db, optiot.rooli);
					continue;
				}
				break;
			}
		}

		const kestoMs = Date.now() - alkoi;
		const kutsuId = auditoi(db, {
			syoteId: optiot.syoteId,
			rooli: optiot.rooli,
			prompt: (havainto.prompt ?? optiot.viesti) + liiterivi(optiot.kuvat),
			vastaus: teksti || null,
			promptTokenit: havainto.promptTokenit ?? null,
			completionTokenit: havainto.completionTokenit ?? null,
			kestoMs,
			yritykset: yritys,
			ok: onnistui,
			virhe: onnistui ? null : virhe,
		});
		return { ok: onnistui, teksti, kutsuId, kestoMs, syy, virhe };
	} finally {
		if (oma) db.close();
	}
}

async function yksiAgenttiKutsu(
	optiot: AgenttiOptiot,
	id: string,
	havainto: Havainto,
): Promise<string> {
	if (stubiPaalla()) return stubi(optiot.rooli, optiot.viesti, optiot.kuvat);

	varmistaTarkkailija();
	havainnot.set(id, havainto);
	try {
		const kahva = init(optiot.agentti as never, { id });
		// Kuvaton kutsu lähtee paljaana merkkijonona kuten ennenkin — se on Fluen oma lyhenne
		// `{ kind: 'user', body }`:lle, ja sen säilyttäminen pitää tekstipolun tavu tavulta
		// samana kuin ennen tätä muutosta (§T58: tekstipolku ei saa regressoida).
		const viesti =
			optiot.kuvat && optiot.kuvat.length > 0
				? {
						kind: 'user' as const,
						body: optiot.viesti,
						attachments: optiot.kuvat.map((k) => ({
							type: 'image' as const,
							data: k.data,
							mimeType: k.mimeType,
							filename: k.tiedostonimi,
						})),
					}
				: optiot.viesti;
		const kuitti = await kahva.dispatch({ message: viesti });

		// Aikaraja koko ajolle, ei yksittäiselle mallikutsulle: silmukkaan jäänyt agentti tekee
		// pelkkiä onnistuneita kutsuja, joten kutsukohtainen raja ei laukeaisi koskaan.
		//
		// **Odottamisen lopettaminen ei riitä — ajo on keskeytettävä.** Mitattu T19:ssä: pelkkä
		// `Promise.race` jätti agentin elämään taustalle, ja sen myöhemmät toolikutsut
		// kirjoittivat SEURAAVAN ajon kantaan (`asetaKanta` oli jo vaihtunut). Skenaariomittaus
		// näytti mallin siirtäneen väärän tapahtuman, vaikka kirjoitus tuli edellisestä ajosta.
		// Hylätty ajo ei ole hiljainen, se on hitaasti kirjoittava.
		//
		// Raja mittaa **koneen** työtä: ihmiseltä kysyminen (T28:n sivukanava) voi odottaa
		// minuutteja, eikä se ole silmukka. Siksi vahti tarkistaa kellon uudestaan ja siirtää
		// rajaa sen verran kuin ihmistä on odotettu (`ihmisenOdotusMs`). Mitattu 2026-08-19:
		// ilman tätä sivun kautta kysytty ajo kaatui rajaan sekunteja vastauksen jälkeen.
		const raja = optiot.aikakatkaisuMs ?? AGENTTI_AIKAKATKAISU_MS;
		const alkoi = Date.now();
		let ajastin: ReturnType<typeof setTimeout> | undefined;
		try {
			const vastaus = await Promise.race([
				kahva.read(kuitti),
				new Promise<never>((_, hylkaa) => {
					const vahdi = () => {
						const konetyo = Date.now() - alkoi - ihmisenOdotusMs();
						if (konetyo >= raja) {
							hylkaa(new Error(`agenttiajo ylitti aikarajan ${raja} ms`));
							return;
						}
						ajastin = setTimeout(vahdi, raja - konetyo);
						ajastin.unref();
					};
					vahdi();
				}),
			]);
			return vastaus.text ?? '';
		} catch (e) {
			// `abort()` on durable: se pysäyttää myös keskeneräiset toolikutsut. Epäonnistuva
			// abort ei saa peittää alkuperäistä virhettä, joten se niellään erikseen.
			await kahva.abort().catch(() => {});
			throw e;
		} finally {
			clearTimeout(ajastin);
		}
	} finally {
		havainnot.delete(id);
	}
}
