// Deterministinen ajan normalisointi (T5). Muuttaa suomenkielisen ajanilmauksen ISO-muotoon
// suhteessa viitepäivään — ei enempää.
//
// **Tämä moduuli on A1:n väliaikaisratkaisu, ei lopputila.** VISION:n porras A4 siirtää ajan
// päättelyn mallille. Siksi tässä ei ole tilaa, ei kantaa eikä Gemmaa: yksi puhdas funktio
// (`ilmaus, viite) → Ajanjakso | null`, joka on kytkettävissä pois ja verrattavissa mallin
// tulokseen (`scripts/aika-vertailu.mjs`). Jos tämä alkaa kasvaa kohti "ymmärtää viestin",
// se on merkki siitä että työ kuuluu mallille eikä tänne.
//
// Mitä tämä EI tee: ei etsi ajanilmauksia vapaasta tekstistä eikä päätä mikä niistä on
// tapahtuma. Molemmat ovat tulkintaa (§C3) ja kuuluvat mallille — viesti 26 mainitsee kolme
// päivättyä asiaa joista vain yksi on tapahtuma (§R18), eikä sitä eroa näe ajanilmauksesta.

/** Normalisoitu ajanjakso. `alku`/`loppu` ovat `YYYY-MM-DD` tai `YYYY-MM-DDTHH:MM`. */
export type Ajanjakso = {
	/** Puuttuu vain kun tiedossa on pelkkä viikkonumero — päivää ei keksitä sen tilalle. */
	alku?: string;
	loppu?: string;
	/** Ei kellonaikaa ⇒ koko päivä. */
	kokopaiva?: boolean;
	monipaivainen?: boolean;
	/** Viikkonumero ilman päivää ("viikolla 9") — kalenterivienti päättää mitä sillä tekee. */
	viikko?: number;
};

const VIIKONPAIVAT: Record<string, number> = {
	// ISO-numerointi 1 = maanantai. Taivutus katetaan etuliitteellä: `alkaaJollain` alla
	// hyväksyy `maanantai`, `maanantaina`, `maanantaisin`, `ma`.
	maanantai: 1,
	tiistai: 2,
	keskiviikko: 3,
	torstai: 4,
	perjantai: 5,
	lauantai: 6,
	sunnuntai: 7,
};
const LYHENTEET: Record<string, number> = { ma: 1, ti: 2, ke: 3, to: 4, pe: 5, la: 6, su: 7 };

export function viitePaiva(viite: Date | string): Date {
	const d = typeof viite === 'string' ? new Date(viite.replace(' ', 'T')) : new Date(viite);
	if (Number.isNaN(d.getTime())) throw new Error(`Kelvoton viitepäivä: ${String(viite)}`);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function iso(d: Date): string {
	const p = (n: number) => String(n).padStart(2, '0');
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function lisaaPaivia(d: Date, n: number): Date {
	const uusi = new Date(d);
	uusi.setDate(uusi.getDate() + n);
	return uusi;
}

/** ISO-viikonpäivä 1–7 (maanantai = 1), toisin kuin `getDay()` jossa sunnuntai = 0. */
function isoViikonpaiva(d: Date): number {
	return d.getDay() === 0 ? 7 : d.getDay();
}

// ─────────────────────────────── Kellonajat ───────────────────────────────

type Kello = { tunti: number; minuutti: number };

/**
 * Reunaehdot (`(?<![\d.])` / `(?![\d.])`) eivät ole kosmetiikkaa: ilman niitä `11.2.2025`
 * tuottaa "kellon" 2:20 keskeltä vuosilukua. Mitattu taulukkotestissä 2026-08-18.
 */
const AIKAVALI = /(?<![\d.])(?:klo\.?\s*)?(\d{1,2})(?:[.:](\d{2}))?\s*[-–]\s*(\d{1,2})(?:[.:](\d{2}))?(?![\d.])/;
const YKSI_KELLO = /(?<![\d.])(\d{1,2})[.:](\d{2})(?![\d.])/g;
/** Päiväyksen loppupiste on valinnainen: aidoissa viesteissä on sekä `10.4.` että `16.4`. */
const PAIVAYS = /(?<![\d.])(\d{1,2})\.(\d{1,2})\.?(\d{4})?(?![\d])/g;

function kelvollinenKello(tunti: number, minuutti: number): boolean {
	return tunti >= 0 && tunti <= 23 && minuutti >= 0 && minuutti <= 59;
}

function kelvollinenPaivays(paiva: number, kuukausi: number): boolean {
	return paiva >= 1 && paiva <= 31 && kuukausi >= 1 && kuukausi <= 12;
}

/**
 * `8.15-9.15`, `12.00-14.00`, `16-17`, `klo 11.30 - 18.30`, `klo 18`, `15.30`.
 *
 * Kahden pisteellisen luvun erottaminen päiväyksestä on tämän moduulin ainoa oikeasti
 * hankala kohta: `9.9` on päiväys, `9.15` on kello. Ratkaisu on kelvollisuus, ei arvaus —
 * `9.15` ei voi olla päiväys koska kuukautta 15 ei ole, ja `31.3.` ei voi olla kello koska
 * tuntia 31 ei ole. Aidosti kaksitulkintaiset (`1.5` = 1.5. vai klo 1:05) ratkeavat
 * päiväyksen hyväksi, ellei `klo` tai aikaväli sano toisin.
 */
export function poimiKellot(ilmaus: string): { alku: Kello; loppu?: Kello } | null {
	const teksti = ilmaus.toLowerCase();

	// Aikaväli: kaksi kelloa viivan erottamana. Käsitellään ensin, koska väli on vahvin vihje.
	const vali = teksti.match(AIKAVALI);
	if (vali) {
		const a = { tunti: Number(vali[1]), minuutti: Number(vali[2] ?? 0) };
		const b = { tunti: Number(vali[3]), minuutti: Number(vali[4] ?? 0) };
		const paivaysvali =
			vali[2] !== undefined &&
			vali[4] !== undefined &&
			kelvollinenPaivays(a.tunti, Number(vali[2])) &&
			kelvollinenPaivays(b.tunti, Number(vali[4]));
		if (kelvollinenKello(a.tunti, a.minuutti) && kelvollinenKello(b.tunti, b.minuutti) && !paivaysvali) {
			return { alku: a, loppu: b };
		}
	}

	// Yksittäinen kello: `klo 18`, `klo 8.15`, tai pisteellinen luku joka ei voi olla päiväys.
	const kloOsuma = teksti.match(/klo\.?\s*(\d{1,2})(?:[.:](\d{2}))?/);
	if (kloOsuma) {
		const k = { tunti: Number(kloOsuma[1]), minuutti: Number(kloOsuma[2] ?? 0) };
		if (kelvollinenKello(k.tunti, k.minuutti)) return { alku: k };
	}

	for (const osuma of teksti.matchAll(YKSI_KELLO)) {
		const tunti = Number(osuma[1]);
		const minuutti = Number(osuma[2]);
		// Jos luku kelpaa päiväykseksi, se on päiväys — `10.4.` ei ole klo 10:04.
		if (kelvollinenPaivays(tunti, minuutti)) continue;
		if (kelvollinenKello(tunti, minuutti)) return { alku: { tunti, minuutti } };
	}
	return null;
}

function kelloon(paiva: Date, kello: Kello): string {
	const p = (n: number) => String(n).padStart(2, '0');
	return `${iso(paiva)}T${p(kello.tunti)}:${p(kello.minuutti)}`;
}

// ─────────────────────────────── Päivät ───────────────────────────────

/**
 * Vuodeton päiväys → **lähin tuleva**, ei mennyt (§R5). Vanha botti kirjasi "Perjantaina 27.2."
 * menneisyyteen, ja menneisyyteen kirjattu tapahtuma ei muistuta mistään.
 *
 * Raja on kolme kuukautta taaksepäin: viesti voi kirjata juuri menneen ("aloitti 16.4 kirjan
 * lukemisen", gold-viesti 33, saapui 17.4.), ja sellaisen siirtäminen vuodella eteenpäin olisi
 * pahempi virhe kuin muutaman päivän menneisyys.
 */
function paatteleVuosi(paiva: number, kuukausi: number, viite: Date): number {
	const sama = new Date(viite.getFullYear(), kuukausi - 1, paiva);
	const kolmeKkSitten = lisaaPaivia(viite, -92);
	if (sama >= kolmeKkSitten) return viite.getFullYear();
	return viite.getFullYear() + 1;
}

/**
 * Aikavälin peittämä kohta tekstistä, jotta sitä ei lueta myös päiväykseksi. Ilman tätä
 * `17.15-19.08` tuottaa päiväyksen 19.8. — `19.08` kelpaa muodoltaan molemmiksi, ja väli on
 * vahvempi vihje kuin yksittäinen luku.
 */
function aikavalinAla(teksti: string): [number, number] | null {
	const osuma = teksti.match(AIKAVALI);
	if (!osuma || osuma.index === undefined) return null;
	return [osuma.index, osuma.index + osuma[0].length];
}

/** Kaikki päiväykset ilmauksesta järjestyksessä. `27.2.`, `9.9`, `16.4`, `11.2.2026`. */
function poimiPaivaykset(ilmaus: string, viite: Date): Date[] {
	const teksti = ilmaus.toLowerCase();
	const kielletty = aikavalinAla(teksti);
	const tulos: Date[] = [];
	for (const osuma of teksti.matchAll(PAIVAYS)) {
		const alkuIndeksi = osuma.index ?? 0;
		if (kielletty && alkuIndeksi >= kielletty[0] && alkuIndeksi < kielletty[1]) continue;
		const paiva = Number(osuma[1]);
		const kuukausi = Number(osuma[2]);
		if (!kelvollinenPaivays(paiva, kuukausi)) continue;
		const vuosi = osuma[3] ? Number(osuma[3]) : paatteleVuosi(paiva, kuukausi, viite);
		tulos.push(new Date(vuosi, kuukausi - 1, paiva));
	}
	return tulos;
}

/** `su`, `sunnuntaina`, `lauantai`, `ma` — ISO-numero tai null. */
function poimiViikonpaiva(ilmaus: string): number | null {
	const teksti = ilmaus.toLowerCase();
	for (const [nimi, numero] of Object.entries(VIIKONPAIVAT)) {
		// Taivutus katetaan vartalolla: `maanantai` osuu myös muotoihin `maanantaina`,
		// `maanantaisin`, `laskiaistiistaina`. Taivutustaulua ei tarvita (§C3).
		if (teksti.includes(nimi)) return numero;
	}
	for (const [lyhenne, numero] of Object.entries(LYHENTEET)) {
		if (new RegExp(`(^|[^a-zäöå])${lyhenne}([^a-zäöå]|$)`).test(teksti)) return numero;
	}
	return null;
}

/** Viikonpäivä ilman päiväystä → seuraava esiintymä viitteestä (tänään mukaan lukien). */
function seuraavaViikonpaiva(kohde: number, viite: Date, ensiViikko: boolean): Date {
	if (ensiViikko) {
		// "ensi torstaina" = seuraavan kalenteriviikon torstai, ei "seuraava torstai".
		const maanantai = lisaaPaivia(viite, 8 - isoViikonpaiva(viite));
		return lisaaPaivia(maanantai, kohde - 1);
	}
	const ero = (kohde - isoViikonpaiva(viite) + 7) % 7;
	return lisaaPaivia(viite, ero);
}

/** `viikolla 6`, `viikko 9`, `vk 11`. */
function poimiViikko(ilmaus: string): number | null {
	const osuma = ilmaus.toLowerCase().match(/\b(?:viiko(?:lla|n|t)?|vk)\.?\s*(\d{1,2})\b/);
	if (!osuma) return null;
	const numero = Number(osuma[1]);
	return numero >= 1 && numero <= 53 ? numero : null;
}

// ─────────────────────────────── Julkinen rajapinta ───────────────────────────────

/**
 * Normalisoi yhden ajanilmauksen. Palauttaa `null` kun ilmauksessa ei ole aikaa —
 * `null` on kelvollinen vastaus, ei virhe (vrt. `unclear`, §C4).
 *
 * @param ilmaus yksi ajanilmaus, esim. `"9.9 8.15-9.15"` tai `"ensi torstaina 26.2."`
 * @param viite  mihin suhteelliset ilmaukset ("huomenna", "su") suhteutetaan — käytännössä
 *               viestin saapumispäivä, ei ajohetki: sama viesti normalisoituu samoin vuoden
 *               päästäkin, ja se on evalin edellytys.
 */
export function normalisoiAika(ilmaus: string, viite: Date | string): Ajanjakso | null {
	const nyt = viitePaiva(viite);
	const teksti = ilmaus.toLowerCase();

	const viikko = poimiViikko(teksti);
	const kellot = poimiKellot(teksti);
	// Monipäiväinen tunnistuu kahdesta päiväyksestä ("16.2.-20.2."), kuten goldissa.
	const paivaykset = poimiPaivaykset(teksti, nyt);

	let alkuPaiva: Date | null = paivaykset[0] ?? null;
	if (!alkuPaiva) {
		if (/\bhuomenna\b/.test(teksti)) alkuPaiva = lisaaPaivia(nyt, 1);
		else if (/\bylihuomenna\b/.test(teksti)) alkuPaiva = lisaaPaivia(nyt, 2);
		else if (/\b(tänään|tänä päivänä|tämän päivän)\b/.test(teksti)) alkuPaiva = nyt;
		else {
			const vp = poimiViikonpaiva(teksti);
			if (vp !== null) alkuPaiva = seuraavaViikonpaiva(vp, nyt, /\bensi\b/.test(teksti));
		}
	}

	// Pelkkä viikkonumero ilman päivää on kelvollinen tulos: kalenterivienti päättää mitä
	// sillä tekee, tämä moduuli ei keksi sille päivää.
	if (!alkuPaiva) return viikko !== null ? { viikko, kokopaiva: true } : null;

	const kokopaiva = kellot === null;
	const tulos: Ajanjakso = {
		alku: kokopaiva ? iso(alkuPaiva) : kelloon(alkuPaiva, kellot.alku),
	};

	if (paivaykset.length >= 2) {
		const loppuPaiva = paivaykset[1];
		if (loppuPaiva > alkuPaiva) {
			tulos.loppu = kokopaiva ? iso(loppuPaiva) : kelloon(loppuPaiva, kellot.loppu ?? kellot.alku);
			tulos.monipaivainen = true;
		}
	} else if (kellot?.loppu) {
		tulos.loppu = kelloon(alkuPaiva, kellot.loppu);
	}

	if (kokopaiva) tulos.kokopaiva = true;
	if (viikko !== null) tulos.viikko = viikko;
	return tulos;
}
