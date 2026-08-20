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
	paataAjo,
	seuraavaJonosta,
	type Ajo,
} from './ajot.ts';
import { debug, info, nielty, varoitus } from './loki.ts';
import { laukaiseVienti } from './vienti.ts';

type Kanta = ReturnType<typeof avaaKanta>;

export type AjoYhteenveto = {
	ok: boolean;
	teksti: string;
	luodut: { id: number; otsikko: string; alku: string }[];
	siirretyt: { id: number; otsikko: string; alku: string }[];
	kestoMs: number;
};

export type Ajaja = (teksti: string, db: Kanta, kanava: Kanava) => Promise<AjoYhteenveto>;

export type JonoTila = {
	/** Ajo joka on juuri nyt menossa, kannan mukaan. */
	kesken: Ajo | null;
	/** Odottavat, vanhin ensin. */
	jonossa: Ajo[];
};

export type Jono<K extends Kanava = Kanava> = {
	/** Ihmisen viesti jonoon. Palauttaa rivin: kutsuja voi kertoa oliko se heti vuorossa. */
	lisaa(teksti: string): Ajo;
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
	kanava: K;
	/** Käynnistyssiivous päälle/pois. Testi voi ohittaa sen tutkiakseen jäänyttä tilaa. */
	siivoaKaynnistyksessa?: boolean;
}): Jono<K> {
	const { db, aja } = optiot;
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
			const tulos = await aja(ajo.teksti, db, kanava);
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
					kestoMs: Date.now() - alkoi,
					luodut: tulos.luodut.length,
					siirretyt: tulos.siirretyt.length,
				},
			});
		} catch (e) {
			const syy = e instanceof Error ? e.message : String(e);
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
