// Toistuvuus: mitä "joka lauantai klo 10" tarkoittaa kannassa ja ICS:ssä.
//
// Kaksi asiaa pidetään erillään koko matkan:
//   - **toistosääntö** (`FREQ=WEEKLY;BYDAY=SA`) — miten usein,
//   - **loppuehto** (päivä tai kertojen määrä) — mihin asti.
//
// Ne yhdistetään vasta ICS-riviä kirjoitettaessa. Syy on §V10: loppuehdon puuttuminen pitää
// olla *nähtävissä*, ja valmiissa RRULE-merkkijonossa se olisi vain merkkijonon sisältöä.
// Kannassa sama erottelu on triggerinä (`migrations/002-toistuvat.sql`).
import { TZID } from './ics.ts';

export const VIIKONPAIVAT = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'] as const;
export type Viikonpaiva = (typeof VIIKONPAIVAT)[number];

export const TAAJUUDET = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
export type Taajuus = (typeof TAAJUUDET)[number];

export type Toisto = {
	taajuus: Taajuus;
	/** Vain viikoittaisessa: mille päiville. Tyhjä ⇒ sama viikonpäivä kuin alku. */
	viikonpaivat?: Viikonpaiva[];
	/** 2 = joka toinen viikko. Oletus 1. */
	vali?: number;
};

/**
 * Loppuehto sellaisena kuin ihminen sen sanoo. Kolme muotoa, koska ihminen vastaa "toukokuun
 * loppuun", "10 kertaa" tai "puoli vuotta" — eikä yhtä niistä pidä kääntää toiseksi mallin
 * puolesta ennen kuin se on pakko.
 */
export type Loppuehto =
	| { laji: 'pvm'; pvm: string }
	| { laji: 'kertoja'; kertoja: number }
	| { laji: 'kuukausia'; kuukausia: number };

/** Kannassa säilytettävä muoto: tasan toinen näistä on asetettu. */
export type TallennettuLoppu = { loppuPvm: string; kerrat: null } | { loppuPvm: null; kerrat: number };

/** `2026-03-14` → `SA`. */
export function viikonpaiva(isoPaiva: string): Viikonpaiva {
	// `getUTCDay()` keskipäivän UTC-hetkestä: vyöhyke ei voi siirtää päivää yli rajan.
	const d = new Date(`${isoPaiva.slice(0, 10)}T12:00:00Z`);
	return VIIKONPAIVAT[(d.getUTCDay() + 6) % 7];
}

/** Toistosääntö ilman loppuehtoa. */
export function saannoksi(toisto: Toisto, alku: string): string {
	if (!TAAJUUDET.includes(toisto.taajuus)) throw new Error(`Tuntematon taajuus: ${toisto.taajuus}`);
	const vali = toisto.vali ?? 1;
	if (!Number.isInteger(vali) || vali < 1) throw new Error(`Toistoväli on oltava vähintään 1, oli ${vali}`);

	const osat = [`FREQ=${toisto.taajuus}`];
	if (vali > 1) osat.push(`INTERVAL=${vali}`);

	if (toisto.taajuus === 'WEEKLY') {
		// Viikoittainen ilman päivää tarkoittaisi asiakkaasta riippuvaa tulkintaa; kirjoitetaan
		// alun viikonpäivä auki, jotta feedin lukija näkee saman kuin me.
		const paivat = toisto.viikonpaivat?.length ? toisto.viikonpaivat : [viikonpaiva(alku)];
		for (const p of paivat) if (!VIIKONPAIVAT.includes(p)) throw new Error(`Tuntematon viikonpäivä: ${p}`);
		osat.push(`BYDAY=${paivat.join(',')}`);
	}
	return osat.join(';');
}

/** Kuukausimäärä päiväksi alusta laskien. `kertoja` säilyy kertoina — sitä ei muunneta päiväksi. */
export function tallennettavaLoppu(ehto: Loppuehto, alku: string): TallennettuLoppu {
	if (ehto.laji === 'kertoja') {
		if (!Number.isInteger(ehto.kertoja) || ehto.kertoja < 1) {
			throw new Error(`Toistokertoja on oltava vähintään 1, oli ${ehto.kertoja}`);
		}
		return { loppuPvm: null, kerrat: ehto.kertoja };
	}

	if (ehto.laji === 'kuukausia') {
		if (!Number.isInteger(ehto.kuukausia) || ehto.kuukausia < 1) {
			throw new Error(`Kuukausimäärä on oltava vähintään 1, oli ${ehto.kuukausia}`);
		}
		const d = new Date(`${alku.slice(0, 10)}T12:00:00Z`);
		const paiva = d.getUTCDate();
		d.setUTCMonth(d.getUTCMonth() + ehto.kuukausia);
		// 31.1. + 1 kk valuu SQLiten tapaan maaliskuun puolelle; palautetaan kuukauden viimeiseen.
		if (d.getUTCDate() !== paiva) d.setUTCDate(0);
		return { loppuPvm: d.toISOString().slice(0, 10), kerrat: null };
	}

	if (!/^\d{4}-\d{2}-\d{2}/.test(ehto.pvm)) throw new Error(`Kelvoton loppupäivä: ${ehto.pvm}`);
	if (ehto.pvm.slice(0, 10) < alku.slice(0, 10)) {
		throw new Error(`Loppupäivä ${ehto.pvm} on ennen alkua ${alku.slice(0, 10)}`);
	}
	return { loppuPvm: ehto.pvm.slice(0, 10), kerrat: null };
}

/**
 * Paikallinen Helsingin aika → UTC-leima. Tarvitaan koska RFC 5545 vaatii `UNTIL`in **UTC:na**
 * kun `DTSTART` on TZID-muodossa — ja naiivi "lisää kaksi tuntia" on väärin puolet vuodesta.
 *
 * Siirtymä luetaan `Intl`istä eikä taulukoida tänne: vyöhykesäännöt muuttuvat, Noden tz-tiedot
 * päivittyvät, ja kaksi eri totuutta samasta asiasta on bugi odottamassa.
 */
export function helsingistaUtc(paikallinen: string): string {
	const arvaus = new Date(`${paikallinen}Z`);
	const muotoilu = new Intl.DateTimeFormat('en-US', {
		timeZone: TZID,
		hour12: false,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	});
	const osat = Object.fromEntries(muotoilu.formatToParts(arvaus).map((p) => [p.type, p.value]));
	const paikallisenaUtc = Date.UTC(
		Number(osat.year),
		Number(osat.month) - 1,
		Number(osat.day),
		Number(osat.hour) % 24,
		Number(osat.minute),
		Number(osat.second),
	);
	const siirtymaMs = paikallisenaUtc - arvaus.getTime();
	return new Date(arvaus.getTime() - siirtymaMs).toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';
}

/**
 * Täysi RRULE-runko ICS:ää varten (ilman `RRULE:`-etuliitettä).
 *
 * `UNTIL`in muoto riippuu tapahtuman muodosta: koko päivän tapahtumalle päivä, kellonaikaiselle
 * UTC-leima. Väärä muoto on se virhe joka näkyy vasta asiakkaan kalenterissa viikkoja myöhemmin.
 */
export function rrule(
	saanto: string,
	loppu: TallennettuLoppu,
	optiot: { kokopaiva: boolean } = { kokopaiva: false },
): string {
	if (loppu.kerrat !== null) return `${saanto};COUNT=${loppu.kerrat}`;
	if (loppu.loppuPvm === null) {
		// Ei pitäisi olla mahdollista (kannan trigger estää), mutta jos joku ohittaa kannan,
		// virhe on parempi kuin ikuinen tapahtuma feedissä (§V10).
		throw new Error('toistuvalla tapahtumalla on oltava loppuehto');
	}
	const paiva = loppu.loppuPvm.replace(/-/g, '');
	if (optiot.kokopaiva) return `${saanto};UNTIL=${paiva}`;
	return `${saanto};UNTIL=${helsingistaUtc(`${loppu.loppuPvm}T23:59:59`)}`;
}

/** Ihmisluettava kuvaus tapahtumamuistiin, jotta malli näkee että rivi on toistuva. */
export function kuvaus(saanto: string, loppu: TallennettuLoppu): string {
	const kentat = new Map(saanto.split(';').map((o) => o.split('=') as [string, string]));
	const taajuus = { DAILY: 'päivittäin', WEEKLY: 'viikoittain', MONTHLY: 'kuukausittain', YEARLY: 'vuosittain' }[
		kentat.get('FREQ') ?? ''
	];
	const paivat = kentat.get('BYDAY');
	const vali = kentat.get('INTERVAL');
	const osat = [taajuus ?? saanto];
	if (vali) osat.push(`joka ${vali}. kerta`);
	if (paivat) osat.push(paivat.toLowerCase());
	osat.push(loppu.kerrat !== null ? `${loppu.kerrat} kertaa` : `${loppu.loppuPvm} asti`);
	return `toistuu ${osat.join(' ')}`;
}

/**
 * Voisiko `kerta` olla sarjan esiintymä (T19)? Palauttaa syyn tai `null` jos kelpaa.
 *
 * Tämä on **portin osa, ei sarjan laskentaa**: se estää mahdottoman (lauantaisarjasta ei voi
 * perua tiistaita, sarja ei ala ennen omaa alkuaan) eikä yritä ratkaista onko juuri se kerta
 * olemassa. Täysi RRULE-laskenta hylkäisi myös rajatapauksia joissa malli on oikeassa ja meidän
 * toteutuksemme puutteellinen — ja §C3:n mukaan portti ei arvostele tulkintaa.
 *
 * Erityisesti `INTERVAL`ia ei tarkisteta: "joka toinen lauantai" -sarjassa väärän lauantain
 * valinta on tulkintavirhe jonka ihminen näkee kalenterista, ei mahdottomuus.
 */
export function poikkeuksenSyy(
	saanto: string,
	sarjanAlku: string,
	loppu: TallennettuLoppu,
	kerta: string,
): string | null {
	const paiva = kerta.slice(0, 10);
	if (!/^\d{4}-\d{2}-\d{2}$/.test(paiva)) return `kelvoton esiintymä: ${kerta}`;
	if (paiva < sarjanAlku.slice(0, 10)) return `sarja alkaa vasta ${sarjanAlku.slice(0, 10)}`;
	if (loppu.loppuPvm !== null && paiva > loppu.loppuPvm) return `sarja päättyy ${loppu.loppuPvm}`;

	const kentat = new Map(saanto.split(';').map((o) => o.split('=') as [string, string]));
	const paivat = kentat.get('BYDAY');
	if (paivat) {
		const sallitut = paivat.split(',').map((p) => p.replace(/^-?\d+/, ''));
		if (!sallitut.includes(viikonpaiva(paiva))) {
			return `sarja toistuu vain päivinä ${sallitut.join(', ')} — ${paiva} on ${viikonpaiva(paiva)}`;
		}
	} else if (kentat.get('FREQ') === 'MONTHLY' || kentat.get('FREQ') === 'YEARLY') {
		if (paiva.slice(8) !== sarjanAlku.slice(8, 10)) {
			return `sarja osuu kuukauden ${Number(sarjanAlku.slice(8, 10))}. päivään`;
		}
	}
	return null;
}
