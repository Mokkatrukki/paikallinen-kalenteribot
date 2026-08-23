// Kuva-ajo omana vaiheenaan (SPEC V6, T60): kuvaliite sisään → **luokiteltu** lopputulos ulos.
//
// Miksi oma moduuli eikä osa sivua tai jonoa: §V47 vaatii että ajon lopputulos on täsmälleen
// yksi kolmesta näkyvästä luokasta (`tapahtumia` | `tyhja` | `virhe`) ja että **luokka syntyy
// ajokerroksessa**, ei renderöinnissä. Renderöinnissä syntyvää luokkaa ei voi testata ilman
// selainta eikä lukea muualta — ja §C8:n koko pointti on ettei hiljaista tyhjää ole.
//
// Luokittelu katsoo vain **rakennetta**: tuliko vastaus, jäsentyikö se, tuliko rivejä, oliko
// riveissä mitään. Se ei arvostele mallin tulkintaa (§C2) — otsikon järkevyys, päivän
// uskottavuus ja kysymysten aiheellisuus ovat mallin päätöksiä ja mitattavia asioita (T63),
// eivät koodiportin asia.
//
// Kalenteriin **ei kirjoiteta mitään** (§C3): kuvasta syntyy ehdotus, ja ehdotustila on T55.
// Tässä vaiheessa tulos vain palautetaan kutsujalle.
import { LLAMA_URL } from './provider.ts';
import type { avaaKanta } from './kanta.ts';
import { PoimiJuliste } from './agents/poimi-juliste.ts';
import { JulisteSkeema, kutsuGemma, stubiPaalla, type JulisteTulos, type Vikatyyppi } from './gemma.ts';
import { lueKuva, type Kuvaliite } from './kuva.ts';
import { debug, varoitus } from './loki.ts';

type Kanta = ReturnType<typeof avaaKanta>;

/**
 * Kolme näkyvää lopputulosta (§C8). `tyhja` ei ole virhe vaan mallin rehellinen vastaus —
 * mutta se **on eri asia kuin onnistunut ajo jolla ei vain ole rivejä**, ja juuri siksi se on
 * oma luokkansa eikä pelkkä tyhjä lista.
 */
export type KuvaLuokka = 'tapahtumia' | 'tyhja' | 'virhe';

export type KuvaAjoTulos = {
	/** `false` vain `virhe`-luokassa: `tyhja` on kelvollinen lopputulos (§V10). */
	ok: boolean;
	luokka: KuvaLuokka;
	/** Yksi rivi ihmiselle. Kutsuja näyttää tämän sellaisenaan — se ei ole lokia (§C8). */
	teksti: string;
	/** Mallin poimimat tapahtumaehdotukset. Ei kirjoiteta kalenteriin (§C3). */
	ehdotukset: JulisteTulos['tapahtumat'];
	/** Mallin kysymykset `null`-kentistä (§C7). Kysymys ei tee ajosta epäonnistunutta. */
	kysymykset: JulisteTulos['kysymykset'];
	/** Kuva tunnistettavassa muodossa — **ei koskaan tavuja** (§V46). */
	kuva: { tiedostonimi: string; sha256: string; tavuja: number };
	kutsuId: number | null;
	kestoMs: number;
	/** Vain `virhe`-luokassa: koneellinen syy sen päälle mitä `teksti` kertoo ihmiselle. */
	syy?: Vikatyyppi | 'luku';
	/** Alkuperäinen virheteksti debuggausta varten; ei näytettäväksi sellaisenaan. */
	virhe?: string;
	// ── `AjoYhteenveto`-yhteensopivuus (`src/ajojono.ts`) ──
	// Kuvasta ei synny kalenteririviä ennen kuittausta (§C3, §V37), joten nämä ovat aina
	// tyhjiä. Ne ovat mukana jotta jono ja sivu voivat käsitellä kuva-ajon samalla koodilla
	// kuin tekstiajon — luokka on lisätieto, ei eri muoto.
	luodut: never[];
	siirretyt: never[];
};

export type KuvaAjoOptiot = {
	/** Avoin kanta auditointia varten. Ilman tätä `kutsuGemma` avaa ja sulkee omansa. */
	db?: Kanta;
	/** Kannassa oleva syöterivi, jos kuva tuli sellaisesta. */
	syoteId?: number;
	/**
	 * Ihmisen saateteksti kuvalle (T66, §B66) — se mitä hän kirjoitti samaan lähetykseen kuvan
	 * kanssa. Menee mallille **sellaisenaan**: koodi ei poimi siitä nimiä, päivämääriä eikä
	 * avainsanoja (§C2). Malli päättää mitä siitä käyttää; jos se ei käytä, korjaus on prompti.
	 */
	saate?: string | null;
	/** Flue-runtimen käynnistys. Oletus: käynnistetään ellei stubi ole päällä (§C6). */
	kaynnistaFlue?: boolean;
	/**
	 * Yrityksiä yhteensä (`kutsuGemma`n oletus 2). Tuotannossa oletus on oikea: yhteysvirheen
	 * jälkeen kutsukerros herättää isomankelin ja yrittää uudelleen. Testit asettavat 1, koska
	 * herätys odottaa konetta jota ei ole.
	 */
	yritykset?: number;
};

/** Kentät jotka voivat aidosti puuttua (§V44). Tyhjyys mitataan näistä, ei skeemasta. */
const KENTAT = [
	'alku',
	'loppu',
	'paikka',
	'kokopaiva',
	'toistuu',
	'viikonpaiva',
	'ensimmainen_kerta',
	'toisto_loppu',
] as const;

/** Yhteysvirheen tuntomerkit: nukkuva isomankeli näyttää täsmälleen tältä (§R151). */
const YHTEYSVIRHE = /connection error|econnrefused|fetch failed|etimedout|enotfound|ehostunreach|socket hang up/i;

/**
 * Kuva tiedostopolusta ajoon. Erillinen `ajaKuva`sta koska **tiedoston lukeminen voi epäonnistua
 * ennen kuin mallia on edes kutsuttu** (tuntematon kuvatyyppi, poistettu tiedosto) — ja se on
 * §C8:n mukaan yhtä lailla näkyvä `virhe`, ei heitto joka jää kutsujan siivottavaksi.
 */
export async function ajaKuvatiedosto(polku: string, optiot: KuvaAjoOptiot = {}): Promise<KuvaAjoTulos> {
	const alkoiMs = Date.now();
	let kuva: Kuvaliite;
	try {
		kuva = lueKuva(polku);
	} catch (e) {
		const virhe = e instanceof Error ? e.message : String(e);
		if (optiot.db) varoitus(optiot.db, 'kuva-ajo', `Kuvaa ei voitu lukea: ${virhe}`, { data: { polku } });
		return {
			ok: false,
			luokka: 'virhe',
			teksti: /tuntematon kuvatyyppi/.test(virhe)
				? 'En osaa lukea tämän tyyppistä tiedostoa. Lähetä JPEG, PNG tai WebP.'
				: 'Kuvatiedostoa ei saatu luettua.',
			ehdotukset: [],
			kysymykset: [],
			// Tiedostonimi on tiedossa vaikka tavut eivät: ihmisen pitää nähdä *mikä* kuva kaatui.
			kuva: { tiedostonimi: polku.split('/').pop() ?? polku, sha256: '', tavuja: 0 },
			kutsuId: null,
			kestoMs: Date.now() - alkoiMs,
			syy: 'luku',
			virhe,
			luodut: [],
			siirretyt: [],
		};
	}
	return await ajaKuva(kuva, optiot);
}

/**
 * Yksi kuva → yksi ajo (§C4). Prompti tulee `roles/poimi-juliste.md`:stä agentin kautta eikä
 * sitä kosketa täällä (§C7): se on T57:n mitattu voittaja, ja sen kaksi mitattua ominaisuutta
 * (puuttuva kenttä `null`:iksi, kysymykset johdetaan `null`-kentistä) hajoavat jos promptiin
 * lisätään sanaakaan kutsupaikasta.
 */
export async function ajaKuva(kuva: Kuvaliite, optiot: KuvaAjoOptiot = {}): Promise<KuvaAjoTulos> {
	const alkoiMs = Date.now();
	const tunniste = { tiedostonimi: kuva.tiedostonimi, sha256: kuva.sha256, tavuja: kuva.tavuja };
	if (optiot.db) {
		debug(optiot.db, 'kuva-ajo', 'Kuva-ajo alkoi', {
			data: { ...tunniste, syoteId: optiot.syoteId, saate: optiot.saate ?? null },
		});
	}

	const kaynnistaFlue = optiot.kaynnistaFlue ?? !stubiPaalla();
	const flue = kaynnistaFlue ? await kaynnista() : null;
	try {
		const vastaus = await kutsuGemma({
			agentti: PoimiJuliste,
			rooli: 'poimi-juliste',
			viesti: kutsuViesti(optiot.saate),
			kuvat: [kuva],
			skeema: JulisteSkeema,
			syoteId: optiot.syoteId,
			db: optiot.db,
			yritykset: optiot.yritykset,
		});
		const kestoMs = Date.now() - alkoiMs;

		if (!vastaus.ok) {
			const teksti = await virheteksti(vastaus.syy, vastaus.virhe);
			if (optiot.db) {
				varoitus(optiot.db, 'kuva-ajo', `Kuva-ajo epäonnistui: ${vastaus.syy}`, {
					data: { ...tunniste, kutsuId: vastaus.kutsuId, virhe: vastaus.virhe },
				});
			}
			return {
				ok: false,
				luokka: 'virhe',
				teksti,
				ehdotukset: [],
				kysymykset: [],
				kuva: tunniste,
				kutsuId: vastaus.kutsuId,
				kestoMs,
				syy: vastaus.syy,
				virhe: vastaus.virhe,
				luodut: [],
				siirretyt: [],
			};
		}

		const ehdotukset = vastaus.data.tapahtumat.filter((t) => !tyhjaEhdotus(t));
		const kysymykset = vastaus.data.kysymykset;
		const luokka: KuvaLuokka = ehdotukset.length > 0 ? 'tapahtumia' : 'tyhja';
		if (optiot.db) {
			debug(optiot.db, 'kuva-ajo', 'Kuva-ajo päättyi', {
				data: {
					...tunniste,
					kutsuId: vastaus.kutsuId,
					luokka,
					ehdotuksia: ehdotukset.length,
					// Mallin palauttamien rivien määrä erikseen: ero näihin on juuri se
					// rakenteellinen tyhjyys jonka T63 mittaa.
					rivejaVastauksessa: vastaus.data.tapahtumat.length,
					kysymyksia: kysymykset.length,
					kestoMs,
				},
			});
		}
		return {
			ok: true,
			luokka,
			teksti: yhteenveto(luokka, ehdotukset.length, kysymykset.length),
			ehdotukset,
			kysymykset,
			kuva: tunniste,
			kutsuId: vastaus.kutsuId,
			kestoMs,
			luodut: [],
			siirretyt: [],
		};
	} finally {
		await flue?.stop?.();
	}
}

/**
 * Kutsun käyttäjäviesti. Ilman saatetta täsmälleen entinen rivi — saatteeton kuvapolku ei saa
 * muuttua lainkaan (regressiomittaus, vrt. R164). Saatteen kanssa se merkitään **ihmisen**
 * saatteeksi ja annetaan sellaisenaan: merkintä kertoo mallille mistä teksti on peräisin, mutta
 * tekstiä ei tulkita, karsita eikä normalisoida (§C2). Roolipromptti ei muutu tässä (§C7,
 * T57:n voittaja) — saatteen sääntö promptissa on T68 ja se mitataan erikseen.
 */
export function kutsuViesti(saate?: string | null): string {
	const perus = 'Poimi tämän kuvan tapahtumat.';
	const teksti = saate?.trim();
	return teksti ? `${perus}\n\nIhminen kirjoitti kuvan mukana:\n${teksti}` : perus;
}

/** Rakenteellisesti tyhjä rivi: ei otsikkoa eikä yhtään täytettyä kenttää. */
function tyhjaEhdotus(t: JulisteTulos['tapahtumat'][number]): boolean {
	const otsikko = typeof t.otsikko === 'string' ? t.otsikko.trim() : '';
	if (otsikko !== '') return false;
	return KENTAT.every((k) => {
		const arvo = (t as Record<string, unknown>)[k];
		return arvo === null || arvo === undefined || arvo === '';
	});
}

function yhteenveto(luokka: KuvaLuokka, ehdotuksia: number, kysymyksia: number): string {
	if (luokka === 'tyhja') {
		// Sanamuoto on tarkoituksella mallin puolella eikä ihmisen: kuva saattoi olla juliste
		// jota malli ei osannut lukea, tai se ei ollut juliste lainkaan. Kumpaakaan ei tiedetä
		// tässä, eikä koodi arvaa (§C2).
		return 'En saanut tästä kuvasta yhtään tapahtumaa irti.';
	}
	const rivit = `Luin kuvasta ${ehdotuksia} ${ehdotuksia === 1 ? 'tapahtuman' : 'tapahtumaa'}.`;
	if (kysymyksia === 0) return rivit;
	return `${rivit} ${kysymyksia === 1 ? 'Yksi kohta jäi auki' : `${kysymyksia} kohtaa jäi auki`}.`;
}

/**
 * Virheen syy ihmisen kielellä. Nukkuva isomankeli on **odotettu tila**, ei käyttäjän virhe
 * (§V49) — ja se pitää erottaa rikkinäisestä tiedostosta ja siitä ettei palvelin ota kuvia
 * vastaan, koska ne johtavat eri tekoon.
 */
async function virheteksti(syy: Vikatyyppi, virhe: string): Promise<string> {
	if (YHTEYSVIRHE.test(virhe)) {
		return 'En saanut yhteyttä malliin — isomankeli voi nukkua. Kuva on tallessa, yritä uudelleen hetken päästä.';
	}
	// Vision-tarkistus vasta virhepolulla: se on ylimääräinen verkkokutsu, ja sen ainoa arvo on
	// tehdä syystä oikea silloin kun palvelin vastaa muttei ota kuvia vastaan (§R148:n tila
	// ennen `--mmproj`:ia).
	if ((await visioPaalla()) === false) {
		return 'Malli ei ota kuvia vastaan juuri nyt (vision pois päältä palvelimella).';
	}
	if (syy === 'ei-jasentynyt') return 'Malli vastasi jotain jota en saanut luettua. Yritä uudelleen.';
	if (syy === 'skeema') return 'Mallin vastaus ei ollut odotetussa muodossa. Yritä uudelleen.';
	return 'Kuvan ajo ei onnistunut. Yritä uudelleen.';
}

/**
 * `GET /props` → `modalities.vision`. `null` jos palvelin ei vastaa tai kertoo jotain muuta:
 * tuntematon on eri asia kuin `false`, eikä arvausta kirjoiteta ihmiselle näkyväksi syyksi.
 */
export async function visioPaalla(): Promise<boolean | null> {
	if (stubiPaalla()) return null;
	try {
		const juuri = LLAMA_URL.replace(/\/v1\/?$/, '');
		const vastaus = await fetch(`${juuri}/props`, { signal: AbortSignal.timeout(3000) });
		if (!vastaus.ok) return null;
		const data = (await vastaus.json()) as { modalities?: { vision?: boolean } };
		return typeof data.modalities?.vision === 'boolean' ? data.modalities.vision : null;
	} catch {
		// V23-poikkeus: tämä on virhepolun tarkennusyritys, ei itse ajo. Epäonnistuessaan se
		// palauttaa `null` ja kutsuja käyttää yleisempää sanamuotoa — lokirivi tästä toistaisi
		// vain sen mitä varsinaisesta virheestä on jo kirjattu.
		return null;
	}
}

/** Flue-runtimen käynnistys. Erillään jotta testit ajavat stubilla ilman runtimea (§C6). */
async function kaynnista() {
	const { start } = await import('@flue/runtime/node');
	return await start({ agents: [PoimiJuliste] });
}
