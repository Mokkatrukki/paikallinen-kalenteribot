// ICS-vienti: kalenterin **näkymä**, ei tallennuspaikka (§C2).
//
// Kanta on totuus. Tämä moduuli lukee siitä ja kirjoittaa RFC 5545 -tekstin; se ei kirjoita
// kantaan mitään eikä sillä ole päivityspolkua. Jos ICS katoaa, tapahtumat eivät katoa.
//
// Kanta avataan vain `src/kanta.ts`:n kautta (§V6) — tämä moduuli ottaa kahvan parametrina.
import type { avaaKanta } from "./kanta.ts";
import { rrule, type TallennettuLoppu } from "./toisto.ts";

type Kanta = ReturnType<typeof avaaKanta>;

export type VientiTapahtuma = {
  id: number;
  otsikko: string;
  laji: "ajallinen" | "koko_paiva" | "monipaivainen";
  alku: string;
  loppu: string | null;
  paikka: string | null;
  kuvaus: string | null;
  henkilot: string[];
  luotuAt: string;
  muokattuAt: string | null;
  /**
   * Täysi RRULE-runko ilman `RRULE:`-etuliitettä, loppuehto mukaan lukien:
   * `FREQ=WEEKLY;BYDAY=SA;UNTIL=20260531T205959Z`. Sääntö ja loppuehto ovat kannassa erillään
   * (§V10) ja yhdistetään vasta tässä.
   */
  toisto: string | null;
  /**
   * Sarjan poikkeus (T19): tämä rivi korvaa **yhden kerran** siitä sarjasta, ei ole oma
   * tapahtumansa. Poikkeus saa ICS:ssä sarjan UID:n ja `RECURRENCE-ID`:n — ilman jaettua UID:tä
   * asiakas näyttäisi sekä alkuperäisen kerran että siirretyn.
   */
  sarjaId: number | null;
  /** Se **alkuperäinen** esiintymä jonka tämä rivi korvaa. Uusi aika on rivin oma `alku`. */
  poikkeusPvm: string | null;
  /**
   * Sarjan kerrat jotka on peruttu (`EXDATE`). Vain sarjarivillä. Siirretyt kerrat EIVÄT ole
   * täällä: RFC 5545:ssä `RECURRENCE-ID`-tapahtuma korvaa esiintymän itse, ja sekä EXDATE että
   * RECURRENCE-ID samalle kerralle saisi osan asiakkaista piilottamaan siirretyn kerran.
   */
  perututKerrat: string[];
};

export const TZID = "Europe/Helsinki";
export const PRODID = "-//kalenteri-ja-huomio-app//V1//FI";

/**
 * Kaikki tapahtumat vientiin, aikajärjestyksessä. Ei aikaikkunaa: ikkuna on promptin rajoite
 * (`haeLahitapahtumat`), ei kalenterin. Feedin tilaaja odottaa näkevänsä koko kalenterin.
 */
export function haeVientiin(db: Kanta): VientiTapahtuma[] {
  const rivit = db
    .prepare(
      `SELECT t.id, t.otsikko, t.laji, t.alku, t.loppu, t.kuvaus, t.luotu_at, t.muokattu_at,
			        t.toisto_saanto, t.toisto_loppu_pvm, t.toisto_kerrat,
			        t.sarja_id, t.poikkeus_pvm, t.peruttu,
			        p.nimi AS paikka
			 FROM tapahtumat t
			 LEFT JOIN paikat p ON p.id = t.paikka_id
			 ORDER BY t.alku, t.id`,
    )
    .all() as {
    id: number;
    otsikko: string;
    laji: VientiTapahtuma["laji"];
    alku: string;
    loppu: string | null;
    kuvaus: string | null;
    luotu_at: string;
    muokattu_at: string | null;
    paikka: string | null;
    toisto_saanto: string | null;
    toisto_loppu_pvm: string | null;
    toisto_kerrat: number | null;
    sarja_id: number | null;
    poikkeus_pvm: string | null;
    peruttu: number;
  }[];

  if (rivit.length === 0) return [];

  const linkit = db
    .prepare(
      `SELECT th.tapahtuma_id, h.nimi FROM tapahtuma_henkilot th
			 JOIN henkilot h ON h.id = th.henkilo_id ORDER BY h.id`,
    )
    .all() as { tapahtuma_id: number; nimi: string }[];

  // Peruttu kerta ei ole tapahtuma vaan sarjasta puuttuva esiintymä: se ei saa omaa VEVENTiä
  // vaan päätyy sarjan `EXDATE`-riviksi. Rivi säilyy silti kannassa (migraatio 004) — kanta
  // muistaa että peruminen tapahtui, ICS näyttää vain lopputuloksen.
  const perutut = new Map<number, string[]>();
  for (const r of rivit) {
    if (r.sarja_id !== null && r.peruttu) {
      perutut.set(r.sarja_id, [
        ...(perutut.get(r.sarja_id) ?? []),
        r.poikkeus_pvm!,
      ]);
    }
  }

  return rivit
    .filter((r) => !(r.sarja_id !== null && r.peruttu))
    .map((r) => ({
      id: r.id,
      otsikko: r.otsikko,
      laji: r.laji,
      alku: r.alku,
      loppu: r.loppu,
      paikka: r.paikka,
      kuvaus: r.kuvaus,
      henkilot: linkit
        .filter((l) => l.tapahtuma_id === r.id)
        .map((l) => l.nimi),
      luotuAt: r.luotu_at,
      muokattuAt: r.muokattu_at,
      toisto: r.toisto_saanto
        ? rrule(r.toisto_saanto, loppuehto(r), {
            kokopaiva: r.laji !== "ajallinen",
          })
        : null,
      sarjaId: r.sarja_id,
      poikkeusPvm: r.poikkeus_pvm,
      perututKerrat: perutut.get(r.id) ?? [],
    }));
}

/** Kannan kaksi saraketta → tyyppi jossa tasan toinen on asetettu (kannan trigger takaa sen). */
function loppuehto(r: {
  toisto_loppu_pvm: string | null;
  toisto_kerrat: number | null;
}): TallennettuLoppu {
  return r.toisto_kerrat !== null
    ? { loppuPvm: null, kerrat: r.toisto_kerrat }
    : { loppuPvm: r.toisto_loppu_pvm!, kerrat: null };
}

// ─────────────────────────────── Muotoilu ───────────────────────────────

/** RFC 5545 §3.3.11: `\`, `;`, `,` ja rivinvaihto pakenevat. Kaksoispiste EI pakene. */
export function escapeTeksti(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * RFC 5545 §3.1: rivi on enintään 75 **oktettia**, jatkorivi alkaa välilyönnillä.
 *
 * Oktetteja eikä merkkejä: ääkköset ovat UTF-8:ssa kaksi tavua, ja merkkilaskuri tuottaisi
 * liian pitkiä rivejä juuri suomenkielisillä otsikoilla. Taitto ei myöskään saa haljeta keskeltä
 * monitavuista merkkiä, muuten tiedosto on rikki eikä jäsenny.
 */
export function taita(rivi: string): string {
  const tavut = Buffer.from(rivi, "utf8");
  if (tavut.length <= 75) return rivi;

  const palat: string[] = [];
  let alku = 0;
  let raja = 75; // ensimmäinen rivi 75, jatkorivit 74 + johtava välilyönti
  while (alku < tavut.length) {
    let loppu = Math.min(alku + raja, tavut.length);
    // Peruuta taaksepäin jatkotavuista (10xxxxxx), jotta leikkaus osuu merkin rajalle.
    while (
      loppu > alku &&
      loppu < tavut.length &&
      (tavut[loppu] & 0b1100_0000) === 0b1000_0000
    )
      loppu--;
    palat.push(tavut.subarray(alku, loppu).toString("utf8"));
    alku = loppu;
    raja = 74;
  }
  return palat.join("\r\n ");
}

/** `2026-03-14T11:30` → `20260314T113000` (paikallinen aika, TZID kertoo vyöhykkeen). */
export function paikallinenAika(iso: string): string {
  const [paiva, kello = "00:00"] = iso.split("T");
  return `${paiva.replace(/-/g, "")}T${kello.replace(/:/g, "")}00`;
}

/** `2026-03-14` → `20260314`. */
export function paivays(iso: string): string {
  return iso.slice(0, 10).replace(/-/g, "");
}

/** Koko päivän `DTEND` on **eksklusiivinen**: viimeinen päivä + 1. Klassinen yhden päivän virhe. */
export function seuraavaPaiva(isoPaiva: string): string {
  const d = new Date(`${isoPaiva.slice(0, 10)}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function utcLeima(arvo: string | null): string {
  // SQLiten `datetime('now')` on UTC muodossa `YYYY-MM-DD HH:MM:SS`.
  const d = arvo ? new Date(`${arvo.replace(" ", "T")}Z`) : new Date();
  const kelpaa = Number.isFinite(d.getTime()) ? d : new Date();
  return `${kelpaa.toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
}

/**
 * Europe/Helsinki VTIMEZONE. Kirjoitettu auki eikä johdettu `Intl`istä, koska feedin lukijan
 * pitää saada vyöhykkeen säännöt tiedostosta — asiakas jolla ei ole tz-tietokantaa (tai jolla on
 * vanha) tulkitsisi muuten EET/EEST-vaihdon väärin puolet vuodesta.
 */
const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  `TZID:${TZID}`,
  "BEGIN:STANDARD",
  "DTSTART:19701025T040000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "TZOFFSETFROM:+0300",
  "TZOFFSETTO:+0200",
  "TZNAME:EET",
  "END:STANDARD",
  "BEGIN:DAYLIGHT",
  "DTSTART:19700329T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0300",
  "TZNAME:EEST",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
];

/**
 * `RECURRENCE-ID`- ja `EXDATE`-kenttien parametrit ja arvo yhtenä pätkänä (`;TZID=…:2026…`).
 * Muoto on sidottu sarjan lajiin eikä arvon omaan muotoon: koko päivän sarjan esiintymä on
 * `VALUE=DATE` myös silloin kun arvo sattuisi kantamaan kellonaikaa, koska RFC 5545 vaatii että
 * RECURRENCE-ID on samaa tyyppiä kuin sarjan DTSTART.
 */
export function aikaKentta(arvo: string, laji: VientiTapahtuma["laji"]): string {
  return laji === "ajallinen"
    ? `;TZID=${TZID}:${paikallinenAika(arvo)}`
    : `;VALUE=DATE:${paivays(arvo)}`;
}

/**
 * Tapahtuman kuvausteksti: henkilöt + vapaa kuvaus. Sama teksti menee ICS:ään ja
 * pilvikalenteriin — kaksi muotoilua olisi kaksi totuutta samasta rivistä (§V15).
 *
 * Henkilöt kuvaukseen eikä ATTENDEE-kenttään: ATTENDEE vaatii osoitteen (`mailto:`), ja
 * keksitty osoite perheenjäsenelle olisi valetta jonka asiakas voisi yrittää kutsua.
 */
export function kuvausTeksti(t: VientiTapahtuma): string | null {
  const osat = [
    ...(t.henkilot.length ? [`Keitä: ${t.henkilot.join(", ")}`] : []),
    ...(t.kuvaus ? [t.kuvaus] : []),
  ];
  return osat.length ? osat.join("\n") : null;
}

/** Vakaa UID kannan id:stä: sama tapahtuma ei monistu synkassa (§R15). */
export function uid(id: number, domain = "kalenteri.local"): string {
  return `tapahtuma-${id}@${domain}`;
}

function vevent(t: VientiTapahtuma, nyt: string): string[] {
  // Poikkeus kantaa **sarjan** UID:n: se on sama tapahtuma, eri kerta. Oma UID tekisi siitä
  // kalenteriasiakkaalle erillisen tapahtuman, jolloin sekä alkuperäinen että siirretty kerta
  // näkyisivät — täsmälleen se duplikaattivika joka vanhassa botissa oli (§R15).
  const rivit: string[] = [
    "BEGIN:VEVENT",
    `UID:${uid(t.sarjaId ?? t.id)}`,
    `DTSTAMP:${nyt}`,
  ];
  if (t.poikkeusPvm !== null)
    rivit.push(`RECURRENCE-ID${aikaKentta(t.poikkeusPvm, t.laji)}`);

  if (t.laji === "ajallinen") {
    rivit.push(`DTSTART;TZID=${TZID}:${paikallinenAika(t.alku)}`);
    // Loputon tapahtuma ei ole kalenteritapahtuma: ilman `loppu`a käytetään alkua, jolloin
    // asiakas näyttää hetken eikä venytä sitä vuorokauden yli.
    rivit.push(`DTEND;TZID=${TZID}:${paikallinenAika(t.loppu ?? t.alku)}`);
  } else {
    // Koko päivä ja monipäiväinen ovat sama muoto: VALUE=DATE, loppu eksklusiivinen.
    const viimeinen = (t.loppu ?? t.alku).slice(0, 10);
    rivit.push(`DTSTART;VALUE=DATE:${paivays(t.alku)}`);
    rivit.push(`DTEND;VALUE=DATE:${paivays(seuraavaPaiva(viimeinen))}`);
  }

  // T17:n paikka. Toistosääntö kuuluu DTSTART/DTEND:n jälkeen ja ennen muita kenttiä.
  if (t.toisto) rivit.push(`RRULE:${t.toisto}`);
  // EXDATE tulee RRULE:n jälkeen. Yksi rivi per peruttu kerta eikä pilkkulista: pitkä lista
  // taittuisi 75 oktetin rajasta keskeltä arvoa, ja jokainen peruminen on oma tietonsa.
  for (const kerta of t.perututKerrat)
    rivit.push(`EXDATE${aikaKentta(kerta, t.laji)}`);

  rivit.push(`SUMMARY:${escapeTeksti(t.otsikko)}`);
  if (t.paikka) rivit.push(`LOCATION:${escapeTeksti(t.paikka)}`);

  const kuvaus = kuvausTeksti(t);
  if (kuvaus) rivit.push(`DESCRIPTION:${escapeTeksti(kuvaus)}`);

  rivit.push(`CREATED:${utcLeima(t.luotuAt)}`);
  rivit.push(`LAST-MODIFIED:${utcLeima(t.muokattuAt ?? t.luotuAt)}`);
  rivit.push("END:VEVENT");
  return rivit;
}

/**
 * Kelvollinen `.ics`-teksti. Rivinvaihto on CRLF (RFC 5545 vaatii sen) ja tiedosto päättyy
 * rivinvaihtoon.
 */
export function teeIcs(
  tapahtumat: VientiTapahtuma[],
  optiot: { nyt?: Date; nimi?: string } = {},
): string {
  const nyt = `${(optiot.nyt ?? new Date()).toISOString().slice(0, 19).replace(/[-:]/g, "")}Z`;
  const rivit = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${PRODID}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeTeksti(optiot.nimi ?? "Perheen kalenteri")}`,
    `X-WR-TIMEZONE:${TZID}`,
    ...VTIMEZONE,
    ...tapahtumat.flatMap((t) => vevent(t, nyt)),
    "END:VCALENDAR",
  ];
  return `${rivit.map(taita).join("\r\n")}\r\n`;
}

/** Kanta → ICS-teksti. Vientipolun ainoa sisääntulo. */
export function vieIcs(
  db: Kanta,
  optiot: { nyt?: Date; nimi?: string } = {},
): string {
  return teeIcs(haeVientiin(db), optiot);
}
