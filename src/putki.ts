// Portti ja kirjoituspolku (T6, T15, T7): **ainoa polku joka kirjoittaa `tapahtumat`-tauluun**
// (§V1). Kutsujana on silmukka-agentin toolikerros (`src/tools/tapahtuma.ts`, porras A6) — koodi
// ei enää päätä järjestystä eikä aja omaa tunnistusputkeaan.
//
// T7 poisti `kasitteleViesti`n: se oli A1/A5:n yhden kutsun putki (koodi normalisoi ajan, kutsui
// mallia kerran, kirjoitti tuloksen), ja sen rinnalla eläminen olisi tarkoittanut kahta eri
// käytöstä samalle syötteelle (§B17). Jäljelle jää se osa jota mikään porras ei siirrä mallille:
//
//   - koodi estää mahdottoman (`portti`) — se ei arvostele tulkintaa (§C3),
//   - koodi kirjoittaa rivin yhdessä paikassa (`kirjoitaTapahtuma`) — portin jälkeen (§V1),
//   - koodi tarjoilee perheen ja kalenterin raakana malliin (`rakennaViesti`).
//
// Portin hylkäys ei ole virhe vaan mallille luettava syy: siitä oikea reaktio on kysyä ihmiseltä
// (§C4, §V10), ei arvata puuttuvaa tietoa.
import type { Ajanjakso } from './aika.ts';
import type { avaaKanta } from './kanta.ts';
import { info, varoitus } from './loki.ts';
import { haePerhe, norm, type Henkilo } from './perhe.ts';
import { haeTapahtuma, siirraTapahtuma } from './tapahtumat.ts';
import {
	poikkeuksenSyy,
	saannoksi,
	tallennettavaLoppu,
	type Loppuehto,
	type TallennettuLoppu,
	type Toisto,
} from './toisto.ts';
import { merkitseJonoon } from './vienti.ts';

type Kanta = ReturnType<typeof avaaKanta>;

/**
 * Portille annettava ehdotus. Ei enää mallin JSON-vastaus vaan se **mitä portille väitetään**:
 * uusi tapahtuma tai muutos olemassa olevaan. Toolikerros rakentaa tämän tool-argumenteista,
 * joten kentät ovat samat mutta lähde on eri (T7).
 *
 * `status: 'unclear'` ja `toiminto: 'kysy'` säilyvät, koska portin pitää kyetä hylkäämään myös
 * epävarmuus (§V5) riippumatta siitä kuka sen sille kertoo.
 */
export type TapahtumaEhdotus = {
	toiminto?: 'uusi' | 'muutos' | 'kysy';
	tapahtuma_id?: number;
	otsikko?: string;
	henkilot?: string[];
	status: 'ok' | 'unclear';
	kysymys?: string;
};

export type Tapahtuma = {
	id: number;
	otsikko: string;
	laji: 'ajallinen' | 'koko_paiva' | 'monipaivainen';
	alku: string;
	loppu: string | null;
	henkilot: string[];
	/**
	 * Vapaa lisätieto tapahtumasta: varusteohjeet, säävaraukset, "muista uimapuku".
	 *
	 * Käyttäjän päätös 2026-08-19: **ohje ei koskaan saa omaa kalenteririviä** vaan menee sen
	 * tapahtuman sisään jota se koskee. Ilman tätä kenttää mallilla ei ole paikkaa mihin panna
	 * ohje, ja se tekee siitä oman tapahtuman — täsmälleen vanhan botin vika (§R15).
	 */
	kuvaus?: string | null;
};

// ─────────────────────────── Portin verdiktien tarkkailu ───────────────────────────

/** Mitä portti päätti yhdestä kirjoitusyrityksestä. `syy: null` = päästi läpi. */
export type PorttiHavainto = { kohde: 'luonti' | 'siirto'; syy: string | null };

/**
 * VISION vaatii että jokainen tunnistus kirjaa **portin verdiktin** muiden vaiheiden rinnalla:
 * "portti hylkäsi %" on oma mittarinsa, koska hylkäys ja mallin epävarmuus ovat eri vikoja
 * (hylkäys = malli tarjosi mahdotonta, `unclear` = malli tiesi ettei tiedä).
 *
 * Hylkäys ei kirjaudu kantaan vaan palautuu mallille tool-vastauksena, joten ilman tätä
 * tarkkailijaa lopputilaa lukeva evalajuri näkee hylätyn kirjoituksen samana kuin kysymyksen —
 * kummassakin kalenteri on tyhjä. Tarkkailija on **prosessin sisäinen ja oletuksena pois**:
 * tuotantopolku ei muutu, ja mittaus näkee vaiheen jota kanta ei säilytä.
 */
let porttiTarkkailija: ((h: PorttiHavainto) => void) | null = null;

/** Palauttaa purkufunktion — evalajuri ei saa jättää tarkkailijaa roikkumaan seuraavaan ajoon. */
export function asetaPorttiTarkkailija(f: (h: PorttiHavainto) => void): () => void {
	porttiTarkkailija = f;
	return () => {
		porttiTarkkailija = null;
	};
}

function kirjaaVerdikti(kohde: PorttiHavainto['kohde'], syy: string | null): void {
	porttiTarkkailija?.({ kohde, syy });
}

// ─────────────────────────────── Kevyt portti (§C3, §V1) ───────────────────────────────

/** Portin verdikti: `null` = läpi, merkkijono = syy hylkäykseen. */
export type Verdikti = string | null;

const VUOSI_MS = 365 * 24 * 60 * 60 * 1000;
const VUOROKAUSI_MS = 24 * 60 * 60 * 1000;

/**
 * Portti estää **mahdottoman**, ei epätodennäköistä. Se ei kysy "onko tämä oikea henkilö" vaan
 * "osoittaako tämä olemassa olevaan riviin"; ei "onko tämä järkevä tapahtuma" vaan "onko tämä
 * päivä olemassa". Ero on koko projektin ydin: portti joka arvostelee tulkintaa on koodiin
 * siirrettyä älyä, ja silloin mallin parantaminen ei enää näy tuloksessa.
 *
 * Hylkäys ei ole virhe vaan `unclear` (§C4) — putki kysyy ihmiseltä.
 */
export function portti(
	ehdotus: TapahtumaEhdotus,
	aika: Ajanjakso | null,
	perhe: Henkilo[],
	viite: Date,
	/** Muutospolulla: onko `tapahtuma_id` olemassa kannassa. Uudella polulla ei käytetä. */
	tapahtumaOlemassa?: (id: number) => boolean,
): Verdikti {
	if (ehdotus.status === 'unclear' || ehdotus.toiminto === 'kysy') return 'malli ei ollut varma';

	const muutos = ehdotus.toiminto === 'muutos';

	// 1. Viittaus osoittaa olemassa olevaan riviin — sekä henkilö että muutettava tapahtuma.
	//    Keksitty nimi tai keksitty id ei ole tulkintakysymys vaan mahdottomuus.
	const tunnetut = new Map(perhe.map((h) => [norm(h.nimi), h]));
	const tuntemattomat = (ehdotus.henkilot ?? []).filter((n) => !tunnetut.has(norm(n)));
	if (tuntemattomat.length > 0) return `tuntematon henkilö: ${tuntemattomat.join(', ')}`;

	if (muutos) {
		const id = ehdotus.tapahtuma_id;
		if (id === undefined) return 'muutos ilman tapahtuma_id:tä';
		if (tapahtumaOlemassa && !tapahtumaOlemassa(id)) return `tuntematon tapahtuma: ${id}`;
		// Muutos perii otsikon ja henkilöt siitä rivistä johon se osoittaa — vain aika on uusi.
		if (!aika?.alku) return 'aikaa ei tunnistettu';
		return aikaVerdikti(aika, viite);
	}

	// 2. Otsikko on pakollinen kentän takia (`tapahtumat.otsikko NOT NULL`), ei laadun takia.
	const otsikko = ehdotus.otsikko?.trim() ?? '';
	if (otsikko === '') return 'otsikko puuttuu';

	// 3. Ilman aikaa ei ole kalenteritapahtumaa. Koodi ei keksi puuttuvaa aikaa (§V10).
	if (!aika?.alku) return 'aikaa ei tunnistettu';

	return aikaVerdikti(aika, viite);
}

/** Ajan kelvollisuus. Sama sekä uudelle että muutetulle tapahtumalle — siirto ei ole poikkeus. */
function aikaVerdikti(aika: Ajanjakso & { alku?: string }, viite: Date): Verdikti {
	if (!aika.alku) return 'aikaa ei tunnistettu';
	const alku = new Date(aika.alku);
	if (Number.isNaN(alku.getTime())) return `kelvoton alkuaika: ${aika.alku}`;

	// 4. Kelvollinen päivä on eri asia kuin uskottava päivä. Raja on väljä tarkoituksella:
	//    se torjuu vuosiluvun kirjoitusvirheen (2062), ei epätavallista suunnittelua.
	const etaisyys = alku.getTime() - viite.getTime();
	if (etaisyys > 2 * VUOSI_MS) return `alku yli 2 vuotta tulevaisuudessa: ${aika.alku}`;
	if (etaisyys < -VUOSI_MS) return `alku yli vuoden menneisyydessä: ${aika.alku}`;

	if (aika.loppu) {
		const loppu = new Date(aika.loppu);
		if (Number.isNaN(loppu.getTime())) return `kelvoton loppuaika: ${aika.loppu}`;
		if (loppu <= alku) return 'loppu ei ole alun jälkeen';
		// Monipäiväinen saa kestää päiviä; yhden päivän tapahtuma ei saa kestää yli vuorokautta.
		if (!aika.monipaivainen && loppu.getTime() - alku.getTime() > VUOROKAUSI_MS) {
			return 'kesto yli vuorokauden ilman monipäiväisyyttä';
		}
	}

	return null;
}

function lajiAjasta(aika: Ajanjakso): Tapahtuma['laji'] {
	if (aika.monipaivainen) return 'monipaivainen';
	return aika.kokopaiva ? 'koko_paiva' : 'ajallinen';
}

/**
 * Perhe + kalenteri viestin mukana. Data kulkee **putkelta mallille**, ei agentin omasta
 * kantayhteydestä: agentti joka avaa kannan itse näkee eri kannan kuin kutsuja, ja se vika on
 * hiljainen — malli vastaa järkevästi väärään dataan (mitattu 2026-08-18: skenaariot 2/8).
 */
export function rakennaViesti(
	perhe: Henkilo[],
	tapahtumat: string,
	teksti: string,
	tanaan?: string,
): string {
	const perheTeksti = perhe
		.map((h) => {
			const piirteet = h.piirteet.map((p) => `${p.laji}: ${p.arvo}`).join(', ');
			return `- ${h.nimi} (${h.rooli})${piirteet ? ` — ${piirteet}` : ''}`;
		})
		.join('\n');

	return [
		...(tanaan ? [`Tänään on ${tanaan}.`, ''] : []),
		'Perhe piirteineen:',
		perheTeksti,
		'',
		'Kalenterissa jo olevat tapahtumat:',
		tapahtumat,
		'',
		'Viesti:',
		teksti,
	].join('\n');
}

/**
 * Ainoa tapahtumarivin kirjoitus koko koodipohjassa (§V1). Kutsuttavissa vain portin jälkeen —
 * siksi se ei ole exportattu putken ulkopuolelle.
 */
function kirjoitaTapahtuma(
	db: Kanta,
	tapahtuma: Omit<Tapahtuma, 'id'>,
	perhe: Henkilo[],
	syoteId: number | null,
	kutsuId: number | null,
	toisto: { saanto: string | null; loppu: TallennettuLoppu | null } = { saanto: null, loppu: null },
	poikkeus: { sarjaId: number; kerta: string; peruttu: boolean } | null = null,
): number {
	const id = Number(
		db
			.prepare(
				`INSERT INTO tapahtumat
				 (otsikko, laji, alku, loppu, kuvaus, syote_id, gemma_kutsu_id, toisto_saanto, toisto_loppu_pvm, toisto_kerrat,
				  sarja_id, poikkeus_pvm, peruttu)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.run(
				tapahtuma.otsikko,
				tapahtuma.laji,
				tapahtuma.alku,
				tapahtuma.loppu,
				tapahtuma.kuvaus ?? null,
				syoteId,
				kutsuId,
				toisto.saanto,
				toisto.loppu?.loppuPvm ?? null,
				toisto.loppu?.kerrat ?? null,
				poikkeus?.sarjaId ?? null,
				poikkeus?.kerta ?? null,
				poikkeus?.peruttu ? 1 : 0,
			)
			.lastInsertRowid,
	);

	// Kirjoitus kantaan on se hetki jonka jälkeen tapahtuma on totuus (§C2) — se on lokin
	// tärkein rivi: `/loki` vastaa "milloin tämä rivi syntyi ja minkä ajon aikana".
	info(db, 'putki', `Tapahtuma kirjoitettu #${id}`, {
		data: {
			tapahtumaId: id,
			otsikko: tapahtuma.otsikko,
			alku: tapahtuma.alku,
			laji: tapahtuma.laji,
			toisto: toisto.saanto,
			poikkeus: poikkeus ? { sarjaId: poikkeus.sarjaId, kerta: poikkeus.kerta, peruttu: poikkeus.peruttu } : null,
			syoteId,
			kutsuId,
		},
	});

	// T26: uusi tapahtuma menee vientijonoon heti. Merkintä on pelkkä kantarivi — ei verkkoa,
	// ei odotusta: kirjoitus ei saa riippua siitä että kalenteri on pystyssä (§V16).
	merkitseJonoon(db, id);

	const linkita = db.prepare(
		'INSERT INTO tapahtuma_henkilot (tapahtuma_id, henkilo_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
	);
	const tunnetut = new Map(perhe.map((h) => [norm(h.nimi), h.id]));
	for (const nimi of tapahtuma.henkilot) {
		const henkiloId = tunnetut.get(norm(nimi));
		// Portti on jo todennut nimen tunnetuksi; tämä on vain tyyppitason varmistus.
		if (henkiloId !== undefined) linkita.run(id, henkiloId);
	}
	return id;
}

// ─────────────────────────── Toolipolku (T13, porras A6) ───────────────────────────

export type LuontiPyynto = {
	otsikko: string;
	/** ISO-alku `YYYY-MM-DDTHH:mm` tai `YYYY-MM-DD` (koko päivä). */
	alku: string;
	loppu?: string | null;
	henkilot?: string[];
	/** Varusteohjeet ja muut lisätiedot — ks. `Tapahtuma.kuvaus`. */
	kuvaus?: string | null;
	/**
	 * Toistuvuus. **Loppuehto on pakollinen aina kun `toisto` on annettu** — tyyppi vaatii sen,
	 * kannan trigger vaatii sen, ja kumpikin on tarkoituksellinen: toistuva ilman loppua on
	 * ikuinen tapahtuma, ja se on pahempi virhe kuin kysyminen (§V10).
	 */
	toisto?: { saanto: Toisto; loppuehto: Loppuehto };
};

export type LuontiTulos =
	| { ok: true; tapahtuma: Tapahtuma }
	| { ok: false; syy: string };

/**
 * Tapahtuman luonti silloin kun **malli** päättää järjestyksen (A6), ei putki.
 *
 * Sama portti ja sama ainoa tapahtumarivin kirjoitus kuin `kasitteleViesti`illa (§V1) — tämä on
 * toinen kutsuja, ei toinen kirjoituspolku. Ero on vain siinä kuka päättää *milloin* kutsutaan:
 * putkessa koodi, täällä malli tooli-kutsulla.
 *
 * Hylkäys palautuu syynä eikä heittona: portin verdikti on mallille luettavaa tietoa jonka
 * perusteella se voi kysyä ihmiseltä (§C4), ei häiriö josta pitäisi toipua.
 */
export function luoTapahtumaPortista(
	db: Kanta,
	pyynto: LuontiPyynto,
	viite: Date = new Date(),
	optiot: { syoteId?: number; kutsuId?: number; kirjoita?: boolean } = {},
): LuontiTulos {
	const perhe = haePerhe(db).henkilot;
	// Laji johdetaan siitä mitä malli antoi, ei erillisestä lippukentästä jota se voisi unohtaa:
	// kellonaika ⇒ ajallinen, eri päivä lopussa ⇒ monipäiväinen, muuten koko päivä. Portti
	// tarkistaa silti keston erikseen — tämä on tulkinta annetusta, ei sen hyväksyntä.
	const kokopaiva = !pyynto.alku.includes('T');
	const eriPaiva = Boolean(pyynto.loppu && pyynto.loppu.slice(0, 10) !== pyynto.alku.slice(0, 10));
	const aika: Ajanjakso = {
		alku: pyynto.alku,
		...(pyynto.loppu ? { loppu: pyynto.loppu } : {}),
		kokopaiva,
		monipaivainen: kokopaiva && eriPaiva,
	};
	const ehdotus: TapahtumaEhdotus = {
		toiminto: 'uusi',
		otsikko: pyynto.otsikko,
		henkilot: pyynto.henkilot ?? [],
		status: 'ok',
	};

	const verdikti = portti(ehdotus, aika, perhe, viite);
	kirjaaVerdikti('luonti', verdikti);
	if (verdikti !== null) return { ok: false, syy: verdikti };

	// Toistosääntö ja loppuehto muodostetaan ennen kirjoitusta, jotta kelvoton ehto (menneisyyteen
	// osuva loppupäivä, nolla kertaa) palautuu syynä eikä kaadu kannan triggeriin. Portti estää
	// mahdottoman; tämä on saman portin toistuvuusosa, ei erillinen arvostelu.
	let toistoSaanto: string | null = null;
	let toistoLoppu: TallennettuLoppu | null = null;
	if (pyynto.toisto) {
		try {
			toistoSaanto = saannoksi(pyynto.toisto.saanto, pyynto.alku);
			toistoLoppu = tallennettavaLoppu(pyynto.toisto.loppuehto, pyynto.alku);
		} catch (e) {
			// Kelvoton toistosääntö palautuu mallille syynä. Ilman lokiriviä syy näkyisi vain
			// mallin kontekstissa eikä missään jälkikäteen luettavassa (§V23).
			varoitus(db, 'putki', 'Toistosääntöä ei voitu muodostaa', {
				data: { otsikko: pyynto.otsikko, alku: pyynto.alku, virhe: (e as Error).message },
			});
			return { ok: false, syy: (e as Error).message };
		}
	}

	const tapahtuma: Omit<Tapahtuma, 'id'> = {
		otsikko: pyynto.otsikko.trim(),
		laji: lajiAjasta(aika),
		alku: aika.alku!,
		loppu: aika.loppu ?? null,
		henkilot: pyynto.henkilot ?? [],
		kuvaus: pyynto.kuvaus?.trim() || null,
	};
	if (optiot.kirjoita === false) return { ok: true, tapahtuma: { id: 0, ...tapahtuma } };

	const id = kirjoitaTapahtuma(db, tapahtuma, perhe, optiot.syoteId ?? null, optiot.kutsuId ?? null, {
		saanto: toistoSaanto,
		loppu: toistoLoppu,
	});
	return { ok: true, tapahtuma: { id, ...tapahtuma } };
}

export type SiirtoPyynto = {
	/** Sen rivin id jonka malli valitsi kalenterilistasta (`tapahtumatTekstina`). */
	id: number;
	/** Uusi alku `YYYY-MM-DDTHH:mm` tai `YYYY-MM-DD`. */
	alku: string;
	loppu?: string | null;
};

/**
 * Olemassa olevan tapahtuman siirto silloin kun **malli** päättää (A5 toolina, T7).
 *
 * Aiemmin tämä oli `kasitteleViesti`n muutoshaara, jossa koodi normalisoi ajan ja malli valitsi
 * vain rivin. Nyt uusi aika tulee mallilta suoraan — siirtoviestissä on usein kaksi päivämäärää
 * ("X:n 9.10 tapahtuma siirtyy 15.10"), ja se kumpi niistä on uusi aika, on tulkintaa jonka
 * koodi teki väärin (mitattu 2026-08-18, skenaario `henkilo-ja-paiva`).
 *
 * Portti pysyy kevyenä: **id on olemassa** ja uusi aika on kelvollinen (§T15). Se ei arvioi
 * oliko siirto mielestämme oikea. Otsikko ja henkilöt periytyvät riviltä — siirto ei ole
 * uudelleentunnistus, ja siksi rivi päivittyy eikä uutta synny (§R15).
 */
export function siirraTapahtumaPortista(
	db: Kanta,
	pyynto: SiirtoPyynto,
	viite: Date = new Date(),
	optiot: { kirjoita?: boolean } = {},
): LuontiTulos & { edellinenAlku?: string } {
	const nykyinen = haeTapahtuma(db, pyynto.id);
	const kokopaiva = !pyynto.alku.includes('T');
	const eriPaiva = Boolean(pyynto.loppu && pyynto.loppu.slice(0, 10) !== pyynto.alku.slice(0, 10));
	const aika: Ajanjakso = {
		alku: pyynto.alku,
		...(pyynto.loppu ? { loppu: pyynto.loppu } : {}),
		kokopaiva,
		monipaivainen: kokopaiva && eriPaiva,
	};

	const verdikti = portti(
		{ toiminto: 'muutos', tapahtuma_id: pyynto.id, status: 'ok' },
		aika,
		haePerhe(db).henkilot,
		viite,
		(id) => haeTapahtuma(db, id) !== null,
	);
	kirjaaVerdikti('siirto', verdikti);
	if (verdikti !== null) return { ok: false, syy: verdikti };

	// Portti päästi läpi ⇒ rivi on olemassa; tarkistus on jo tehty eikä sitä toisteta arvaten.
	const ennen = nykyinen!;
	const siirretty: Tapahtuma = {
		...ennen,
		alku: aika.alku!,
		loppu: aika.loppu ?? null,
		laji: lajiAjasta(aika),
	};
	if (optiot.kirjoita === false) return { ok: true, tapahtuma: siirretty, edellinenAlku: ennen.alku };

	siirraTapahtuma(db, pyynto.id, { alku: siirretty.alku, loppu: siirretty.loppu, laji: siirretty.laji });
	return { ok: true, tapahtuma: siirretty, edellinenAlku: ennen.alku };
}

// ─────────────────────── Toistuvan sarjan yhden kerran poikkeus (T19) ───────────────────────

export type PoikkeusPyynto = {
	/** Sarjan rivin id kalenterilistasta. */
	sarjaId: number;
	/** Se **alkuperäinen** kerta jota muutos koskee (`YYYY-MM-DD` tai `YYYY-MM-DDTHH:mm`). */
	kerta: string;
	/** Uusi aika. `null` = kerta perutaan kokonaan (`EXDATE`). */
	alku: string | null;
	loppu?: string | null;
};

/**
 * Siirtää tai peruu **yhden kerran** toistuvasta sarjasta — ei koko sarjaa.
 *
 * Ero `siirraTapahtumaPortista`an on koko T19:n sisältö: sarjan rivin `alku`n siirtäminen
 * siirtäisi jokaisen kerran, mikä on eri asia kuin "ensi lauantain tanssi siirtyy sunnuntaille"
 * (§B18). Siksi tämä ei kosketa sarjariviä lainkaan vaan kirjoittaa **poikkeusrivin** joka
 * viittaa siihen; sarja säilyy ennallaan ja poikkeus korvaa siitä yhden esiintymän.
 *
 * Portti pysyy kevyenä (§C3): se tarkistaa että sarja on olemassa ja toistuva, että kerta voisi
 * kuulua sarjaan (`poikkeuksenSyy`) ja että uusi aika on kelvollinen — ei sitä oliko muutos
 * mielestämme oikea. Se ei myöskään päätä mallin puolesta koskeeko pyyntö sarjaa vai yhtä kertaa:
 * sen valinnan tekee malli valitsemalla työkalun, ja epäselvässä tapauksessa kysymällä (§C4).
 */
export function poikkeaSarjastaPortista(
	db: Kanta,
	pyynto: PoikkeusPyynto,
	viite: Date = new Date(),
	optiot: { syoteId?: number; kutsuId?: number; kirjoita?: boolean } = {},
): LuontiTulos {
	const sarja = haeTapahtuma(db, pyynto.sarjaId);
	if (sarja === null) return hylkaa('luonti', `tapahtumaa ${pyynto.sarjaId} ei ole kalenterissa`);
	if (sarja.toisto === null) {
		// Kertatapahtumalla ei ole "yhtä kertaa" josta poiketa — siihen oikea työkalu on siirto.
		return hylkaa('luonti', `tapahtuma ${pyynto.sarjaId} ei ole toistuva — käytä tavallista siirtoa`);
	}

	const rivi = db
		.prepare('SELECT toisto_saanto, toisto_loppu_pvm, toisto_kerrat FROM tapahtumat WHERE id = ?')
		.get(pyynto.sarjaId) as { toisto_saanto: string; toisto_loppu_pvm: string | null; toisto_kerrat: number | null };
	const loppu: TallennettuLoppu =
		rivi.toisto_kerrat !== null
			? { loppuPvm: null, kerrat: rivi.toisto_kerrat }
			: { loppuPvm: rivi.toisto_loppu_pvm!, kerrat: null };

	const syy = poikkeuksenSyy(rivi.toisto_saanto, sarja.alku, loppu, pyynto.kerta);
	if (syy !== null) return hylkaa('luonti', syy);

	// **Esiintymä normalisoidaan sarjan muotoon.** Malli antaa kerran milloin päivänä
	// (`2026-03-18`), milloin kellonajan kanssa (`2026-03-18T17:00`), ja kumpikin tarkoittaa samaa
	// esiintymää. Ilman normalisointia kannan uniikkirajoite ei osu: mitattu T19:ssä, että sama
	// kerta päätyi yhtä aikaa siirretyksi JA perutuksi — tila jota ei ole olemassa, ja jonka ICS
	// esittäisi sekä `RECURRENCE-ID`:nä että `EXDATE`na samalle hetkelle.
	const kerta = sarja.alku.includes('T') && !pyynto.kerta.includes('T')
		? `${pyynto.kerta.slice(0, 10)}T${sarja.alku.slice(11, 16)}`
		: pyynto.kerta;

	// Siirto omaan aikaansa ei ole siirto. Malli tuottaa tämän silloin kun se tarkoittaa
	// perumista muttei löydä sille työkalua — vastaus kertoo oikean työkalun nimeltä eikä vain
	// hylkää, koska portin hylkäys on mallille luettava ohje (§C4).
	if (pyynto.alku !== null && pyynto.alku === kerta) {
		return hylkaa(
			'luonti',
			`kerta ${kerta} siirrettäisiin omaan aikaansa — jos kerta jää väliin, käytä peru_yksi_kerta-työkalua`,
		);
	}

	// Peruttu kerta perii sarjan ajan: `alku` on se esiintymä joka poistuu, ei uusi aika.
	const uusiAlku = pyynto.alku ?? kerta;
	const kokopaiva = !uusiAlku.includes('T');
	const uusiLoppu = pyynto.alku === null ? null : (pyynto.loppu ?? null);
	const aika: Ajanjakso = {
		alku: uusiAlku,
		...(uusiLoppu ? { loppu: uusiLoppu } : {}),
		kokopaiva,
		monipaivainen: kokopaiva && Boolean(uusiLoppu && uusiLoppu.slice(0, 10) !== uusiAlku.slice(0, 10)),
	};
	const verdikti = portti(
		{ toiminto: 'uusi', otsikko: sarja.otsikko, henkilot: [], status: 'ok' },
		aika,
		haePerhe(db).henkilot,
		viite,
	);
	kirjaaVerdikti('luonti', verdikti);
	if (verdikti !== null) return { ok: false, syy: verdikti };

	// Otsikko ja henkilöt peritään sarjalta: poikkeus on sama asia eri aikaan, eikä mallin
	// tarvitse toistaa niitä (toisto olisi tilaisuus kirjoittaa ne eri tavalla).
	const tapahtuma: Omit<Tapahtuma, 'id'> = {
		otsikko: sarja.otsikko,
		laji: lajiAjasta(aika),
		alku: aika.alku!,
		loppu: aika.loppu ?? null,
		henkilot: sarja.henkilot,
	};
	if (optiot.kirjoita === false) return { ok: true, tapahtuma: { id: 0, ...tapahtuma } };

	try {
		const id = kirjoitaTapahtuma(
			db,
			tapahtuma,
			haePerhe(db).henkilot,
			optiot.syoteId ?? null,
			optiot.kutsuId ?? null,
			{ saanto: null, loppu: null },
			{ sarjaId: pyynto.sarjaId, kerta, peruttu: pyynto.alku === null },
		);
		return { ok: true, tapahtuma: { id, ...tapahtuma } };
	} catch (e) {
		// Kannan uniikkirajoite (migraatio 004): sama kerta on jo poikkeus. Tämä on syy mallille
		// eikä kaatuminen — toistettu pyyntö on idempotenssikysymys, ei virhe ihmiselle.
		varoitus(db, 'putki', 'Poikkeusrivin kirjoitus hylättiin', {
			data: { sarjaId: pyynto.sarjaId, kerta, virhe: (e as Error).message },
		});
		return hylkaa('luonti', `kerralle ${kerta} on jo poikkeus: ${(e as Error).message}`);
	}
}

/** Hylkäys joka kirjautuu tarkkailijalle samalla tavalla kuin portin oma verdikti. */
function hylkaa(kohde: PorttiHavainto['kohde'], syy: string): LuontiTulos {
	kirjaaVerdikti(kohde, syy);
	return { ok: false, syy };
}
