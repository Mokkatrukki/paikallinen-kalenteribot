// T32: ajojono. Viesti ei katoa eikä jää roikkumaan.
//
// Ennen tätä sivu piti ajon tilan muuttujassa: ajon aikana lähetetty viesti päätyi paikalliseen
// muuttujaan eikä ajanut koskaan (§R86c), ja prosessin kuollessa kesken ajon koko tieto siitä
// että jotain oli menossa katosi (§R84). Molemmat ovat sama vika: **tila oli muistissa vaikka
// sen pitää olla kannassa** (§C5).
//
// Jono ei muuta sitä *mitä* ajo tekee (§C1) — se on yhä sama `ajaViesti` jota CLI ajaa.
// Jono päättää vain milloin ajo alkaa ja kirjaa mitä sille tapahtui.
//
// **Yksi ajo kerrallaan.** Kanava ja ajon kantakahva ovat prosessinlaajuisia, ja malli on yksi
// resurssi: rinnakkaiset ajot sekoittaisivat toistensa kysymykset. Uutta tässä on että
// rajoitus tuottaa *jonon* eikä hylkäystä.
import type { avaaKanta } from './kanta.ts';
import type { Kanava } from './kanava.ts';
import {
	aloitaAjo,
	haeAjo,
	keskenOleva,
	lisaaKeskustelu,
	luoAjo,
	merkitseKatkenneet,
	merkitseLuokka,
	paataAjo,
	seuraavaJonosta,
	type Ajo,
	type AjonLisat,
	type Kuvaviite,
} from './ajot.ts';
import { luoEhdotukset } from './ehdotukset.ts';
import type { KuvaAjoTulos } from './kuva-ajo.ts';
import { debug, info, nielty, varoitus } from './loki.ts';
import { laukaiseVienti } from './vienti.ts';

type Kanta = ReturnType<typeof avaaKanta>;

export type AjoYhteenveto = {
	ok: boolean;
	teksti: string;
	/**
	 * Kuva-ajon näkyvä luokka (§V47). Vain kuva-ajossa; tekstiajo jättää tämän pois. Luokka
	 * syntyy ajokerroksessa (`src/kuva-ajo.ts`) ja kulkee tästä läpi koskemattomana — jono ei
	 * luokittele mitään itse, mutta se ei myöskään saa hukata luokkaa matkalla renderöintiin.
	 */
	luokka?: 'tapahtumia' | 'tyhja' | 'virhe';
	/**
	 * Mallin lukemat tapahtumaehdotukset ja niistä avoimeksi jääneet kysymykset (T55). Vain
	 * kuva-ajossa. Nämä eivät ole `luodut`: kuvasta ei synny kalenteririviä vaan **ehdotus**,
	 * joka odottaa ihmisen kuittausta (§C3, §V37). Jono tallettaa ne `ehdotukset`-tauluun — ei
	 * `tapahtumat`iin.
	 */
	ehdotukset?: KuvaAjoTulos['ehdotukset'];
	kysymykset?: KuvaAjoTulos['kysymykset'];
	/** Auditrivin id: ehdotus kantaa viitteen siihen kutsuun josta se luettiin. */
	kutsuId?: number | null;
	luodut: { id: number; otsikko: string; alku: string }[];
	siirretyt: { id: number; otsikko: string; alku: string }[];
	kestoMs: number;
};

export type Ajaja = (teksti: string, db: Kanta, kanava: Kanava) => Promise<AjoYhteenveto>;

/**
 * Kuva-ajo. Eri allekirjoitus kuin `Ajaja`, koska kuva-ajo ei ota tekstiä eikä kanavaa: se ei
 * kysy ihmiseltä kesken ajon vaan palauttaa kysymykset tuloksessaan (§C7). Polku **ja saate**
 * luetaan ajoriviltä (`ajot.kuva_polku`, `ajot.saate`), ei muistista — jonossa odottava kuva
 * ajetaan saatteineen vaikka prosessi olisi käynnistynyt välissä uudelleen (§V22).
 */
export type KuvaAjaja = (polku: string, db: Kanta, saate?: string | null) => Promise<AjoYhteenveto>;

export type JonoTila = {
	/** Ajo joka on juuri nyt menossa, kannan mukaan. */
	kesken: Ajo | null;
	/** Odottavat, vanhin ensin. */
	jonossa: Ajo[];
};

export type Jono<K extends Kanava = Kanava> = {
	/** Ihmisen viesti jonoon. Palauttaa rivin: kutsuja voi kertoa oliko se heti vuorossa. */
	lisaa(teksti: string): Ajo;
	/**
	 * Kuva jonoon. `teksti` on se mitä ihminen näkee virrassa, `kuva` se mitä jono ajaa.
	 * Kuva on jo levyllä kun tämä kutsutaan: jono ei tallenna mitään (§V22 — työn pitää olla
	 * ajettavissa siitä hetkestä kun selain saa vastauksen).
	 *
	 * `lisat.uudelleenAjosta` sitoo rivin siihen ajoon jonka uusinta tämä on (T62). Sama kuva,
	 * **uusi ajo** (§C4): epäonnistunutta ajoa ei herätetä henkiin, vaan sen tulos jää historiaan
	 * sen viereen mitä uusi yritys tuotti. `lisat.saate` on ihmisen tarkennus kuvalle (§B66) — ja
	 * uudelleenajo kantaa sen mukanaan, tai toisto ajaisi eri työn kuin alkuperäinen.
	 */
	lisaaKuva(teksti: string, kuva: Kuvaviite, lisat?: AjonLisat): Ajo;
	tila(): JonoTila;
	/** Kanava jonka kysymykset ja vastaukset päätyvät keskusteluun. Sivu käyttää tätä. */
	readonly kanava: K;
	/** Viimeisimmän valmistuneen ajon yhteenveto kuittia varten; luku nollaa sen. */
	otaViimeisin(): AjoYhteenveto | undefined;
	/** Odottaa kunnes jono on tyhjä. Testejä varten — tuotantopolku ei odota mitään (§C4). */
	tyhjenee(aikakatkaisuMs?: number): Promise<void>;
};

/**
 * Kanava joka kirjaa kysymyksen ja vastauksen keskusteluun. Kääre eikä kanavan sisäinen
 * ominaisuus, koska kanavia on monta (CLI, sivu, myöhemmin Telegram) eikä yksikään niistä saa
 * joutua tietämään kannasta.
 */
export function kirjaavaKanava<K extends Kanava>(db: Kanta, kanava: K, ajoId: () => number | null): K {
	return {
		...kanava,
		async kysy(pyynto: Parameters<Kanava['kysy']>[0], signal?: AbortSignal) {
			lisaaKeskustelu(db, { ajoId: ajoId(), rooli: 'kysymys', teksti: pyynto.kysymys });
			const kysyttiin = Date.now();
			debug(db, 'kanava', 'Malli kysyi ihmiseltä', {
				ajoId: ajoId(),
				data: { kanava: kanava.nimi, kysymys: pyynto.kysymys, vaihtoehdot: pyynto.vaihtoehdot },
			});
			const vastaus = await kanava.kysy(pyynto, signal);
			// Vastaamatta jäänyt kysymys on kelvollinen lopputulos (§V10) mutta **ei näkymätön**:
			// aikakatkaisu ajon puolivälissä on juuri se tapaus jossa ihminen kysyy jälkikäteen
			// "miksi tämä ei tehnyt mitään". Odotusaika on tässä ainoa paikka jossa se mitataan.
			if (!vastaus.vastattiin) {
				varoitus(db, 'kanava', `Kysymykseen ei saatu vastausta: ${vastaus.syy}`, {
					ajoId: ajoId(),
					data: { syy: vastaus.syy, kanava: kanava.nimi, odotettiinMs: Date.now() - kysyttiin },
				});
			}
			lisaaKeskustelu(db, {
				ajoId: ajoId(),
				rooli: 'vastaus',
				// Vastaamatta jättäminen on kelvollinen lopputulos (§V10) ja se pitää näkyä
				// keskustelussa sellaisena — ei tyhjänä rivinä jota kukaan ei osaa lukea.
				teksti: vastaus.vastattiin ? vastaus.vastaus : `(ei vastausta: ${vastaus.syy})`,
			});
			return vastaus;
		},
	} as K;
}

export function luoJono<K extends Kanava>(optiot: {
	db: Kanta;
	aja: Ajaja;
	/** Kuva-ajo. Oletus: `src/kuva-ajo.ts`:n `ajaKuvatiedosto`. Injektoitu testejä varten. */
	ajaKuva?: KuvaAjaja;
	kanava: K;
	/** Käynnistyssiivous päälle/pois. Testi voi ohittaa sen tutkiakseen jäänyttä tilaa. */
	siivoaKaynnistyksessa?: boolean;
}): Jono<K> {
	const { db, aja } = optiot;
	const ajaKuva = optiot.ajaKuva ?? oletusKuvaAjo;
	let nykyinen: number | null = null;
	let kaynnissa: Promise<void> | null = null;
	let viimeisin: AjoYhteenveto | undefined;

	const kanava = kirjaavaKanava(db, optiot.kanava, () => nykyinen);

	if (optiot.siivoaKaynnistyksessa !== false) siivoaKatkenneet(db);

	function tila(): JonoTila {
		return {
			kesken: keskenOleva(db) ?? null,
			jonossa: db
				.prepare("SELECT id FROM ajot WHERE tila = 'jonossa' ORDER BY id")
				.all()
				.map((r) => haeAjo(db, Number(r.id))!)
				.filter(Boolean),
		};
	}

	async function suorita(ajo: Ajo): Promise<void> {
		const alkoi = Date.now();
		info(db, 'ajojono', 'Ajo alkoi', { ajoId: ajo.id, data: { teksti: ajo.teksti } });
		try {
			// Sama polku kuin CLI:llä. Jono ei tulkitse tekstiä eikä koske tulokseen (§C1).
			// Kuva-ajo on eri funktio muttei eri elinkaari: sama `ajot`-rivi, sama keskustelurivi,
			// sama lopputila. Valinta tehdään **kannan rivistä**, ei kutsuhetken muuttujasta —
			// muuten uudelleenkäynnistyksen jälkeen jono ei tietäisi kumpi työ on kyseessä.
			const tulos = ajo.kuva ? await ajaKuva(ajo.kuva.polku, db, ajo.saate) : await aja(ajo.teksti, db, kanava);
			// Luokka kantaan ennen keskustelua: virta lukee sen ajoriviltä eikä prosessimuistista,
			// joten se on oltava tallessa siinä hetkessä kun ihmisen selain voi ensi kerran nähdä
			// vastauksen (§V47, §C8).
			if (ajo.kuva) merkitseLuokka(db, ajo.id, tulos.luokka ?? 'virhe');
			// Ehdotukset kantaan **ennen** kuin ihminen voi nähdä vastauksen, samasta syystä kuin
			// luokka (§V51): virta lupaa "3 tapahtumaa", ja lupauksen pitää olla katettu rivillä
			// jonka toinen selain ja restartin jälkeinen sivu näkevät. `ehdotukset`-tauluun eikä
			// `tapahtumat`iin — kuvasta syntyy ehdotus, ei kalenteritotuutta (§C3, §V37).
			if (ajo.kuva && tulos.luokka === 'tapahtumia' && tulos.ehdotukset?.length) {
				const luodut = luoEhdotukset(db, tulos.ehdotukset, {
					ajoId: ajo.id,
					kuva: ajo.kuva,
					gemmaKutsuId: tulos.kutsuId ?? null,
					kysymykset: tulos.kysymykset,
				});
				info(db, 'ajojono', `${luodut.length} ehdotusta odottaa kuittausta`, {
					ajoId: ajo.id,
					data: { ehdotukset: luodut.map((e) => e.id) },
				});
			}
			lisaaKeskustelu(db, {
				ajoId: ajo.id,
				rooli: 'malli',
				teksti: tulos.teksti.trim() || (tulos.ok ? 'Valmis.' : 'Ajo ei tuottanut vastausta.'),
			});
			// `valmis` = ajo kulki loppuun. `tulos.ok === false` on **mallin** lopputulos, ei ajon
			// kaatuminen: tieto siitä on keskustelussa ja lokissa, ei ajon tilassa.
			paataAjo(db, ajo.id, 'valmis');
			viimeisin = tulos;
			info(db, 'ajojono', 'Ajo valmis', {
				ajoId: ajo.id,
				data: {
					ok: tulos.ok,
					luokka: tulos.luokka,
					kestoMs: Date.now() - alkoi,
					luodut: tulos.luodut.length,
					siirretyt: tulos.siirretyt.length,
				},
			});
		} catch (e) {
			const syy = e instanceof Error ? e.message : String(e);
			// Heitto kuva-ajossa on §V47:n `virhe`-luokka: kaatunut ajo on yhtä lailla yksi
			// kolmesta näkyvästä lopputuloksesta, ja ilman merkintää virta tarjoaisi
			// uudelleenajon vain "siististi" epäonnistuneille.
			if (ajo.kuva) merkitseLuokka(db, ajo.id, 'virhe');
			paataAjo(db, ajo.id, 'kaatui', syy);
			lisaaKeskustelu(db, { ajoId: ajo.id, rooli: 'jarjestelma', teksti: `Ajo kaatui: ${syy}` });
			nielty(db, 'ajojono', 'Ajo kaatui', e, { ajoId: ajo.id });
			viimeisin = {
				ok: false,
				teksti: `Ajo kaatui: ${syy}`,
				luodut: [],
				siirretyt: [],
				kestoMs: Date.now() - alkoi,
			};
		} finally {
			// Vienti laukeaa kirjoituksesta mutta ei ole osa ajoa: ajo on jo päätetty ja
			// tapahtumat kannassa, vaikka kalenteri olisi alhaalla (§V16).
			try {
				await laukaiseVienti(db);
			} catch (e) {
				nielty(db, 'ajojono', 'Vienti ajon jälkeen epäonnistui', e, { ajoId: ajo.id });
			}
		}
	}

	function pumppaa(): void {
		if (kaynnissa) return;
		const seuraava = seuraavaJonosta(db);
		if (!seuraava) return;
		// Toisen prosessin kesken oleva ajo: odotetaan, ei ajeta päälle. Malli on yksi resurssi.
		const muuKesken = keskenOleva(db);
		if (muuKesken) {
			varoitus(db, 'ajojono', 'Jono odottaa: toinen ajo on kesken', {
				ajoId: muuKesken.id,
				data: { odottavia: 1 },
			});
			return;
		}
		if (!aloitaAjo(db, seuraava.id)) return;

		nykyinen = seuraava.id;
		kaynnissa = suorita({ ...seuraava, tila: 'kesken' }).finally(() => {
			nykyinen = null;
			kaynnissa = null;
			// Seuraava vasta kun edellinen on päätetty: jono etenee itsestään ilman ajastinta.
			pumppaa();
		});
	}

	// Käynnistyksessä jonossa olevat ajot jatkavat siitä mihin jäätiin (§C5).
	pumppaa();

	return {
		kanava,
		lisaa(teksti: string): Ajo {
			const ajo = luoAjo(db, teksti);
			info(db, 'ajojono', 'Viesti jonoon', { ajoId: ajo.id, data: { teksti } });
			pumppaa();
			return haeAjo(db, ajo.id)!;
		},
		lisaaKuva(teksti: string, kuva: Kuvaviite, lisat: AjonLisat = {}): Ajo {
			const ajo = luoAjo(db, teksti, kuva, lisat);
			// Lokiin viite, ei tavuja (§V48) — sama muoto kuin auditoinnissa (§V46).
			info(db, 'ajojono', lisat.uudelleenAjosta ? 'Kuva uudelleen jonoon' : 'Kuva jonoon', {
				ajoId: ajo.id,
				data: { teksti, ...kuva, uudelleenAjosta: lisat.uudelleenAjosta, saate: ajo.saate },
			});
			pumppaa();
			return haeAjo(db, ajo.id)!;
		},
		tila,
		otaViimeisin() {
			const t = viimeisin;
			viimeisin = undefined;
			return t;
		},
		async tyhjenee(aikakatkaisuMs = 5000) {
			const loppu = Date.now() + aikakatkaisuMs;
			while (kaynnissa || seuraavaJonosta(db)) {
				if (Date.now() > loppu) throw new Error('Jono ei tyhjentynyt ajoissa');
				await kaynnissa?.catch(() => {});
				await new Promise((r) => setTimeout(r, 5));
			}
		},
	};
}

/**
 * Kuva-ajon oletuspolku. Dynaaminen import kuten `oletusAjo` sivulla: `src/kuva-ajo.ts` vetää
 * mukanaan provider- ja agenttimoduulit, eikä testi joka injektoi oman ajajan saa maksaa niistä.
 */
async function oletusKuvaAjo(polku: string, db: Kanta, saate?: string | null): Promise<AjoYhteenveto> {
	const { ajaKuvatiedosto } = await import('./kuva-ajo.ts');
	const { kuvanPolku } = await import('./kuvatalletus.ts');
	// Kannassa polku on repojuureen suhteellinen (migraatio 009); levylle mennään absoluuttisena.
	// Saate tulee samalta ajoriviltä (migraatio 011) ja menee mallille sellaisenaan (§C2).
	return await ajaKuvatiedosto(kuvanPolku({ polku }), { db, saate });
}

/**
 * Käynnistyssiivous: prosessin kuollessa `kesken`-tilaan jääneet ajot merkitään katkenneiksi.
 * Hiljainen ikuinen "kesken" on pahempi kuin näkyvä katkos (§V16) — ilman tätä jono seisoisi
 * eikä mikään kertoisi miksi.
 */
export function siivoaKatkenneet(db: Kanta, syy = 'Prosessi käynnistyi uudelleen kesken ajon'): number {
	const katkenneet = db.prepare("SELECT id FROM ajot WHERE tila = 'kesken'").all().map((r) => Number(r.id));
	if (katkenneet.length === 0) return 0;
	merkitseKatkenneet(db, syy);
	for (const id of katkenneet) {
		lisaaKeskustelu(db, { ajoId: id, rooli: 'jarjestelma', teksti: `Ajo katkesi: ${syy}` });
	}
	varoitus(db, 'ajojono', `${katkenneet.length} ajoa katkesi uudelleenkäynnistyksessä`, {
		data: { ajot: katkenneet, syy },
	});
	return katkenneet.length;
}
