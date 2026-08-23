// Kuittaus: ehdotuksesta tulee kalenteritotuus (SPEC V6, T55, §C3).
//
// Tämä on se raja jossa kuvasta luettu rivi muuttuu tapahtumaksi — **ihmisen päätöksellä**, ei
// mallin vastauksella. Siihen asti rivi asuu `ehdotukset`-taulussa jota ICS-vienti ja
// tapahtumamuisti eivät näe (§V37, §V52): ehdotus ei ole tapahtuma jolla on lippu, vaan eri
// taulu, ja siksi kuittaamaton rivi ei voi vuotaa feediin unohtuneen `WHERE`:n takia.
//
// **Miksi tulkinta tehdään täällä eikä talletuksessa.** `ehdotukset` tallettaa mallin kentät
// sellaisenaan (`kokopaiva`, `toistuu`, `viikonpaiva`, …) eikä kalenterin kenttiä. Kalenterin
// muotoon kääntäminen on tulkintaa, ja tulkinta tehdään siinä hetkessä jossa **ihminen on
// paikalla korjaamassa sitä** — ei kirjoituspolun keskellä ennen kuin kukaan on nähnyt riviä.
//
// Kirjoitus kulkee `src/putki.ts`:n portin läpi (§V1). Tämä ei ole toinen kirjoituspolku vaan
// kolmas kutsuja: putki, toolit ja kuittaus kirjoittavat kaikki `luoTapahtumaPortista`n kautta.
import type { avaaKanta } from './kanta.ts';
import {
	haeEhdotus,
	merkitseHylatyksi,
	merkitseKuitatuksi,
	type Ehdotus,
} from './ehdotukset.ts';
import { luoTapahtumaPortista, type Tapahtuma } from './putki.ts';
import type { Loppuehto, Toisto } from './toisto.ts';

type Kanta = ReturnType<typeof avaaKanta>;

/**
 * Mitä ihminen muutti kuitatessaan. Jokainen kenttä ohittaa sen mitä malli luki — kuittaus ei
 * ole "hyväksy sellaisenaan" vaan "tämä on oikein, näin korjattuna".
 *
 * `henkilot` on erikseen mainitsemisen arvoinen (§B69): saatteen nimetessä henkilön kenttä jäi
 * silti tyhjäksi 16/62 tapahtumassa, joten kuittaus **ei saa lukita mallin valintaan** — ihmisen
 * on voitava lisätä tai vaihtaa henkilö tässä hetkessä.
 */
export type KuittausMuutokset = {
	otsikko?: string;
	alku?: string;
	loppu?: string | null;
	henkilot?: string[];
	kuvaus?: string | null;
	/**
	 * Toistosääntö rakenteisena. Ei johdeta mallin `toistuu`-tekstistä koodilla: "joka toinen
	 * keskiviikko" → `{FREQ:WEEKLY, INTERVAL:2, BYDAY:WE}` on tulkinta, ja tässä repossa sen
	 * tekee malli rakenteisena (`luo_toistuva_tapahtuma`n argumentit) tai ihminen — ei
	 * suomenkielinen regex kirjoituspolun sisällä (§C2).
	 */
	toisto?: { saanto: Toisto; loppuehto: Loppuehto };
};

export type KuittausTulos =
	| { ok: true; ehdotus: Ehdotus; tapahtuma: Tapahtuma }
	| { ok: false; syy: string };

/**
 * Kalenterin `alku`/`loppu` mallin kentistä. Kaksi sääntöä, molemmat mekaanisia:
 *
 * 1. Toistuvan sarjan alku on `ensimmainen_kerta` jos `alku` puuttuu — malli kirjoittaa
 *    kausisarjan ensimmäisen kerran siihen kenttään (T57:n mitattu muoto).
 * 2. `kokopaiva: true` ⇒ kellonaika pudotetaan. `luoTapahtumaPortista` johtaa lajin siitä
 *    onko alussa `T` (ajallinen) vai ei (koko päivä / monipäiväinen), joten koko päivän
 *    tapahtuma jolla on kellonaika mukana päätyisi väärään lajiin.
 */
function aika(e: Ehdotus, m: KuittausMuutokset): { alku: string | null; loppu: string | null } {
	const raakaAlku = m.alku ?? e.alku ?? e.ensimmainenKerta;
	const raakaLoppu = m.loppu !== undefined ? m.loppu : e.loppu;
	if (!raakaAlku) return { alku: null, loppu: null };
	// Ihmisen antama arvo voittaa myös lajin: jos hän kirjoitti kellonajan, tapahtuma on
	// ajallinen vaikka malli olisi lukenut julisteesta koko päivän.
	const kokopaiva = m.alku ? !m.alku.includes('T') : e.kokopaiva === true;
	const paiva = (s: string) => s.slice(0, 10);
	return kokopaiva
		? { alku: paiva(raakaAlku), loppu: raakaLoppu ? paiva(raakaLoppu) : null }
		: { alku: raakaAlku, loppu: raakaLoppu ?? null };
}

/**
 * Kuittaus: yksi ehdotus → **täsmälleen yksi** tapahtuma, ja `tapahtuma_id` takaisin
 * ehdotukselle. Ehdotus ei katoa: se jää riviksi joka kertoo mistä kuvasta tämä tapahtuma tuli.
 *
 * Hylkäys palautuu syynä eikä heittona samasta syystä kuin portilla (§C4): puuttuva päivä tai
 * jäsentymätön toisto on tieto jonka perusteella kuittausnäkymä (T56) kysyy ihmiseltä, ei
 * häiriö. Heitto on varattu mahdottomalle: tuntematon id, jo ratkaistu ehdotus.
 */
export function kuittaaEhdotus(
	db: Kanta,
	id: number,
	muutokset: KuittausMuutokset = {},
	viite: Date = new Date(),
): KuittausTulos {
	const e = haeEhdotus(db, id);
	if (!e) throw new Error(`Ehdotusta ${id} ei ole`);
	if (e.tila !== 'avoin') throw new Error(`Ehdotus ${id} on jo ${e.tila}`);

	const otsikko = (muutokset.otsikko ?? e.otsikko).trim();
	if (!otsikko) return { ok: false, syy: 'Tapahtuma tarvitsee otsikon.' };

	const { alku, loppu } = aika(e, muutokset);
	if (!alku) {
		// §C7: puuttuva päivä on kysymys eikä arvaus. Malli jätti sen `null`:iksi tarkoituksella
		// (T57: 0/72 keksittyä), eikä kuittaus saa keksiä sitä sen puolesta.
		return { ok: false, syy: 'Ehdotukselta puuttuu alkuaika — kysy se ihmiseltä ennen kuittausta.' };
	}

	// §V40: toistuva sarja ilman loppupäivää kysytään, ei arvata. Mallin `toistuu` on vapaata
	// tekstiä ("viikoittain", "joka toinen ke") — sen kääntäminen säännöksi on tulkinta jota
	// koodi ei tee (§C2). Rakenne tulee ihmiseltä kuittausnäkymässä tai mallilta rakenteisena.
	if (!muutokset.toisto && e.toistuu) {
		return {
			ok: false,
			syy: `Ehdotus on toistuva ("${e.toistuu}") mutta toistosääntö ja loppuehto puuttuvat. Anna ne kuittauksen yhteydessä — ikuisesti toistuva tapahtuma on pahempi kuin puuttuva.`,
		};
	}

	const henkilot = muutokset.henkilot ?? (e.henkilo ? [e.henkilo] : []);

	db.exec('BEGIN');
	try {
		const tulos = luoTapahtumaPortista(
			db,
			{
				otsikko,
				alku,
				loppu,
				henkilot,
				kuvaus: muutokset.kuvaus ?? null,
				...(muutokset.toisto ? { toisto: muutokset.toisto } : {}),
			},
			viite,
			// Auditjälki seuraa mukana: "miksi tämä tapahtuma on tässä" vastattavissa kannasta
			// aina siihen kuvakutsuun asti josta ehdotus luettiin.
			e.gemmaKutsuId === null ? {} : { kutsuId: e.gemmaKutsuId },
		);
		if (!tulos.ok) {
			db.exec('ROLLBACK');
			return { ok: false, syy: tulos.syy };
		}
		// Sama transaktio: tapahtuma jonka ehdotus ei tiedä syntyneensä olisi juuri se rivi jonka
		// ihminen kuittaisi toisen kerran, ja saisi kaksi.
		merkitseKuitatuksi(db, id, tulos.tapahtuma.id);
		db.exec('COMMIT');
		return { ok: true, ehdotus: haeEhdotus(db, id)!, tapahtuma: tulos.tapahtuma };
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
}

/**
 * Hylkäys: rivi **säilyy**. VISION sanoo korjausmuistin olevan arvokkain yksittäinen datapiste
 * sovelluksessa — hylätty ehdotus on tallessa se aineisto josta näkyy mitä malli luki väärin, ja
 * ilman sitä promptia korjattaisiin muistikuvien perusteella. Kalenteriin ei kirjoiteta mitään.
 */
export function hylkaaEhdotus(db: Kanta, id: number): Ehdotus {
	return merkitseHylatyksi(db, id);
}
