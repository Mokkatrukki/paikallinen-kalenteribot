// Google Calendar -adapteri: **ainoa** moduuli joka puhuu kalenteri-API:n kanssa (§V14).
//
// Google on kuljetus, ei totuus (§C1). Tämä moduuli ei lue eikä kirjoita kantaa — se muuntaa
// Googlen JSONin ja meidän tapahtumamuotomme välillä ja hoitaa autentikoinnin. Kun backend
// vaihtuu (Apple/CalDAV), vaihtuu tämä tiedosto eikä kutsupaikat.
//
// Ei `googleapis`-riippuvuutta: service account -kirjautuminen on JWT-bearer, eli kaksi
// base64-lohkoa ja RS256-allekirjoitus `node:crypto`lla. Kirjasto toisi satoja transitiivisia
// paketteja yhden allekirjoituksen takia.
import { createSign } from 'node:crypto';
import { aikaKentta, kuvausTeksti, seuraavaPaiva, TZID, type VientiTapahtuma } from './ics.ts';
import { BACKEND, type KalenteriBackend } from './vienti.ts';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';

/** Luku riittää tuontiin; vienti (T25) vaatii `calendar`-scopen ja pyytää sen erikseen. */
export const SCOPE_LUKU = 'https://www.googleapis.com/auth/calendar.readonly';
export const SCOPE_KIRJOITUS = 'https://www.googleapis.com/auth/calendar';

export type GcalAika = { date?: string; dateTime?: string; timeZone?: string };

export type GcalTapahtuma = {
	id: string;
	status?: string;
	summary?: string;
	description?: string;
	location?: string;
	start?: GcalAika;
	end?: GcalAika;
	recurrence?: string[];
	recurringEventId?: string;
	originalStartTime?: GcalAika;
};

export type Avain = { client_email: string; private_key: string; token_uri: string };

/** `~/…` ei laajene fetchille eikä `readFileSync`ille — env-polku tulee usein tildellä. */
export function avainPolku(polku = process.env.GOOGLE_SA_KEY_PATH): string {
	if (!polku) throw new Error('GOOGLE_SA_KEY_PATH puuttuu');
	return polku.startsWith('~/') ? polku.replace('~', homedir()) : polku;
}

export function lueAvain(polku = avainPolku()): Avain {
	return JSON.parse(readFileSync(polku, 'utf8')) as Avain;
}

function b64url(data: string | Buffer): string {
	return Buffer.from(data).toString('base64url');
}

/**
 * Service account → OAuth2 access token. Avainta ei koskaan palauteta eikä logiteta (§C8);
 * kutsuja saa vain tokenin.
 */
export async function haeToken(avain: Avain, scope = SCOPE_LUKU): Promise<string> {
	const nyt = Math.floor(Date.now() / 1000);
	const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
	const claim = b64url(
		JSON.stringify({ iss: avain.client_email, scope, aud: avain.token_uri, iat: nyt, exp: nyt + 3600 }),
	);
	const sign = createSign('RSA-SHA256');
	sign.update(`${header}.${claim}`);
	const jwt = `${header}.${claim}.${b64url(sign.sign(avain.private_key))}`;

	const vastaus = await fetch(avain.token_uri, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({
			grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
			assertion: jwt,
		}),
	});
	if (!vastaus.ok) throw new Error(`token ${vastaus.status}: ${await vastaus.text()}`);
	return ((await vastaus.json()) as { access_token: string }).access_token;
}

/**
 * Kalenterin tapahtumat sivutuksen läpi.
 *
 * `singleEvents=false` (oletus) palauttaa sarjan **yhtenä** rivinä `recurrence`-kenttineen.
 * Laajennus esiintymiksi hukkaisi juuri sen tiedon jota tuonti tarvitsee — ja tekee 41 rivistä
 * 1499 (§R66).
 */
export async function haeTapahtumat(
	token: string,
	kalenteriId: string,
	params: Record<string, string> = {},
): Promise<GcalTapahtuma[]> {
	const ulos: GcalTapahtuma[] = [];
	let sivu: string | undefined;
	do {
		const q = new URLSearchParams({ maxResults: '2500', showDeleted: 'false', ...params });
		if (sivu) q.set('pageToken', sivu);
		const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(kalenteriId)}/events?${q}`;
		const vastaus = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
		if (!vastaus.ok) throw new Error(`events ${vastaus.status}: ${await vastaus.text()}`);
		const data = (await vastaus.json()) as { items?: GcalTapahtuma[]; nextPageToken?: string };
		ulos.push(...(data.items ?? []));
		sivu = data.nextPageToken;
	} while (sivu);
	return ulos;
}

// ── Muunnos Googlesta meidän muotoomme ──────────────────────────────────────
// Puhdas funktio ilman verkkoa ja ilman kantaa: siksi se on testattavissa fixturella
// (`tests/gcal.test.ts`) eikä vaadi oikeaa kalenteria.

export type TuotuTapahtuma = {
	ulkoinenId: string;
	otsikko: string;
	laji: 'ajallinen' | 'koko_paiva' | 'monipaivainen';
	/** `YYYY-MM-DD` tai `YYYY-MM-DDTHH:MM`, paikallista aikaa — sama muoto kuin kannassa. */
	alku: string;
	/** Koko päivän tapahtumissa **viimeinen päivä mukaan lukien**; null jos yksipäiväinen. */
	loppu: string | null;
	paikka: string | null;
	/** Toistosääntö ilman `RRULE:`-etuliitettä ja ilman loppuehtoa. */
	toistoSaanto: string | null;
	toistoLoppuPvm: string | null;
	toistoKerrat: number | null;
	/** Tosi kun loppuehto ei tullut Googlesta vaan on tuonnin arvaus (§B26). */
	loppuArvattu: boolean;
};

/** `2026-02-27` → `2026-02-26`. Googlen koko päivän `end.date` on eksklusiivinen. */
export function edellinenPaiva(isoPaiva: string): string {
	const d = new Date(`${isoPaiva.slice(0, 10)}T12:00:00Z`);
	d.setUTCDate(d.getUTCDate() - 1);
	return d.toISOString().slice(0, 10);
}

/** `2026-08-19` + 12 kk → `2027-08-19`. Käytetään vain §B26:n arvattuun loppuehtoon. */
export function lisaaKuukausia(isoPaiva: string, kuukausia: number): string {
	const d = new Date(`${isoPaiva.slice(0, 10)}T12:00:00Z`);
	const paiva = d.getUTCDate();
	d.setUTCMonth(d.getUTCMonth() + kuukausia);
	if (d.getUTCDate() !== paiva) d.setUTCDate(0);
	return d.toISOString().slice(0, 10);
}

/**
 * `2026-02-27T09:00:00+02:00` → `2026-02-27T09:00`. Leima tulee Googlelta kalenterin
 * vyöhykkeessä, joten paikallinen kellonaika luetaan merkkijonosta eikä `Date`n kautta:
 * `new Date(...)` siirtäisi sen ajavan koneen vyöhykkeeseen.
 */
export function paikallinenLeima(dateTime: string): string {
	const osuma = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(dateTime);
	if (!osuma) throw new Error(`Kelvoton aikaleima: ${dateTime}`);
	return `${osuma[1]}T${osuma[2]}`;
}

/**
 * Googlen tapahtuma → tuotu rivi. Ei henkilöpäättelyä: otsikko tulee läpi raakana vaikka
 * vanhassa kalenterissa henkilön nimi on usein otsikon perässä (`… - <nimi>`, §R67). Kuka-päätös
 * on mallin työ (T24), ei kartoitussääntö — ja tuonti ei siivoa roskaa (§B30).
 */
export function tuotavaksi(e: GcalTapahtuma, tanaan: string, arvausKuukausia = 12): TuotuTapahtuma {
	const alkuRaaka = e.start?.dateTime ?? e.start?.date;
	if (!alkuRaaka) throw new Error(`Tapahtumalla ${e.id} ei ole alkua`);
	const kokoPaiva = e.start?.date !== undefined;

	let laji: TuotuTapahtuma['laji'];
	let alku: string;
	let loppu: string | null;

	if (kokoPaiva) {
		alku = alkuRaaka.slice(0, 10);
		// Eksklusiivinen loppu takaisin inklusiiviseksi: 27.2. → 26.2. Jos sama päivä, loppua ei ole.
		const viimeinen = e.end?.date ? edellinenPaiva(e.end.date) : alku;
		loppu = viimeinen > alku ? viimeinen : null;
		laji = loppu ? 'monipaivainen' : 'koko_paiva';
	} else {
		laji = 'ajallinen';
		alku = paikallinenLeima(alkuRaaka);
		loppu = e.end?.dateTime ? paikallinenLeima(e.end.dateTime) : null;
	}

	const rrule = (e.recurrence ?? []).find((r) => r.startsWith('RRULE:'));
	let toistoSaanto: string | null = null;
	let toistoLoppuPvm: string | null = null;
	let toistoKerrat: number | null = null;
	let loppuArvattu = false;

	if (rrule) {
		const osat = rrule.slice('RRULE:'.length).split(';').filter(Boolean);
		const until = osat.find((o) => o.startsWith('UNTIL='))?.slice('UNTIL='.length);
		const count = osat.find((o) => o.startsWith('COUNT='))?.slice('COUNT='.length);
		// Sääntö ja loppuehto ovat kannassa erillään (§V11) — siksi ne irrotetaan tässä.
		toistoSaanto = osat.filter((o) => !o.startsWith('UNTIL=') && !o.startsWith('COUNT=')).join(';');
		if (until) {
			toistoLoppuPvm = `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`;
		} else if (count) {
			toistoKerrat = Number(count);
		} else {
			// §B26: kanta ei ota vastaan loppuehdotonta toistoa, ja ikuinen sarja täyttäisi
			// kalenterin (2 sarjaa → 1499 esiintymää). Arvaus merkitään näkyväksi.
			toistoLoppuPvm = lisaaKuukausia(tanaan, arvausKuukausia);
			loppuArvattu = true;
		}
	}

	return {
		ulkoinenId: e.id,
		otsikko: e.summary ?? '(nimetön)',
		laji,
		alku,
		loppu,
		paikka: e.location ?? null,
		toistoSaanto,
		toistoLoppuPvm,
		toistoKerrat,
		loppuArvattu,
	};
}

// ── Vienti (T25): kanta → Google-kalenteri ──────────────────────────────────
// Ajuri (`src/vienti.ts`) päättää *mitä* viedään ja milloin; tämä osa tietää vain miten Googlen
// API puhutaan. Sama jako pätee Applelle/CalDAV:lle: uusi tiedosto tähän kohtaan, ajuri ennallaan.

/** Kohdekalenterin id. **Eri kalenteri kuin tuonnin lähde** — muuten tuonti ja vienti tuplaisivat rivit. */
export function kohdeKalenteriId(): string {
	const id = process.env.GOOGLE_TARGET_CALENDAR_ID;
	if (!id) throw new Error('GOOGLE_TARGET_CALENDAR_ID puuttuu (luo kalenteri: scripts/luo-kohdekalenteri.mjs)');
	if (id === process.env.GOOGLE_CALENDAR_ID)
		throw new Error('GOOGLE_TARGET_CALENDAR_ID on sama kuin tuonnin lähde — vienti tuplaisi tuodut rivit');
	return id;
}

export type GcalRunko = {
	summary: string;
	location?: string;
	description?: string;
	start: GcalAika;
	end: GcalAika;
	recurrence?: string[];
};

/**
 * `VientiTapahtuma` → Googlen event-runko. Puhdas funktio: testattavissa ilman verkkoa (§C7).
 *
 * Koko päivän `end.date` on **eksklusiivinen** aivan kuten ICS:ssä — sama yhden päivän virhe
 * odottaa molemmissa, ja siksi molemmat lukevat saman `haeVientiin`-rivin (§V15).
 * Kellonaika lähetetään paikallisena + `timeZone`, ei UTC:nä: naiivi UTC-muunnos siirtäisi
 * tunnilla puolet vuodesta.
 */
export function vientiRungoksi(t: VientiTapahtuma): GcalRunko {
	const kuvaus = kuvausTeksti(t);
	const runko: GcalRunko = {
		summary: t.otsikko,
		...(t.paikka ? { location: t.paikka } : {}),
		...(kuvaus ? { description: kuvaus } : {}),
		start: {},
		end: {},
	};

	if (t.laji === 'ajallinen') {
		runko.start = { dateTime: `${t.alku}:00`, timeZone: TZID };
		runko.end = { dateTime: `${t.loppu ?? t.alku}:00`, timeZone: TZID };
	} else {
		const viimeinen = (t.loppu ?? t.alku).slice(0, 10);
		runko.start = { date: t.alku.slice(0, 10) };
		runko.end = { date: seuraavaPaiva(viimeinen) };
	}

	if (t.toisto) {
		// RRULE ja EXDATE samassa taulukossa, samat merkkijonot kuin ICS:ssä — Google lukee
		// RFC 5545:n kenttiä sellaisenaan.
		runko.recurrence = [
			`RRULE:${t.toisto}`,
			...t.perututKerrat.map((kerta) => `EXDATE${aikaKentta(kerta, t.laji)}`),
		];
	}

	return runko;
}

async function kutsu(token: string, polku: string, init: RequestInit = {}): Promise<unknown> {
	const vastaus = await fetch(`https://www.googleapis.com/calendar/v3${polku}`, {
		...init,
		headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
	});
	// 404/410 poistossa: rivi on jo poissa — se on haluttu lopputila eikä virhe (§V16).
	if (vastaus.status === 404 || vastaus.status === 410) return null;
	if (!vastaus.ok) throw new Error(`${init.method ?? 'GET'} ${polku} → ${vastaus.status}: ${await vastaus.text()}`);
	return vastaus.status === 204 ? null : await vastaus.json();
}

/**
 * Google-toteutus `KalenteriBackend`-rajapinnasta. Token haetaan laiskasti ja uusitaan ennen
 * vanhenemista, koska yksi vientiajo voi kestää yli tunnin jos rivejä on paljon.
 *
 * `GOOGLE_STUB=true` estää tämän kokonaan (§C7): testi ei saa edes vahingossa avata yhteyttä
 * perheen oikeaan kalenteriin.
 */
export function gcalBackend(kalenteriId: string = kohdeKalenteriId()): KalenteriBackend {
	if (process.env.GOOGLE_STUB === 'true')
		throw new Error('GOOGLE_STUB=true: oikeaa kalenteria ei kutsuta (käytä muistiBackend())');

	let token: string | null = null;
	let vanhenee = 0;
	const tuoreToken = async (): Promise<string> => {
		if (token && Date.now() < vanhenee) return token;
		token = await haeToken(lueAvain(), SCOPE_KIRJOITUS);
		vanhenee = Date.now() + 50 * 60 * 1000;
		return token;
	};
	const kal = encodeURIComponent(kalenteriId);

	return {
		nimi: BACKEND,
		async luo(t) {
			const luotu = (await kutsu(await tuoreToken(), `/calendars/${kal}/events`, {
				method: 'POST',
				body: JSON.stringify(vientiRungoksi(t)),
			})) as { id?: string } | null;
			if (!luotu?.id) throw new Error(`Google ei palauttanut id:tä tapahtumalle ${t.id}`);
			return luotu.id;
		},
		async paivita(ulkoinenId, t) {
			// PUT eikä PATCH: kanta on totuus, joten kalenterin rivi korvataan kokonaan. PATCH
			// jättäisi käsin lisätyt kentät elämään ja tekisi pilvestä hiljaa toisen totuuden (§C1).
			await kutsu(await tuoreToken(), `/calendars/${kal}/events/${encodeURIComponent(ulkoinenId)}`, {
				method: 'PUT',
				body: JSON.stringify(vientiRungoksi(t)),
			});
		},
		async poista(ulkoinenId) {
			await kutsu(await tuoreToken(), `/calendars/${kal}/events/${encodeURIComponent(ulkoinenId)}`, {
				method: 'DELETE',
			});
		},
	};
}

/**
 * Luo uuden kalenterin service accountin omistukseen. **Kertaluontoinen**, ei ajon aikana:
 * `gcalBackend` lukee valmiin id:n envistä eikä koskaan luo kalentereita.
 */
export async function luoKohdekalenteri(token: string, nimi: string): Promise<{ id: string; summary: string }> {
	const luotu = (await kutsu(token, '/calendars', {
		method: 'POST',
		body: JSON.stringify({ summary: nimi, timeZone: TZID }),
	})) as { id: string; summary: string };
	return luotu;
}

/**
 * Antaa ihmiselle pääsyn service accountin kalenteriin. Ilman tätä kalenteri on olemassa mutta
 * näkymätön: service accountilla ei ole käyttöliittymää johon kirjautua.
 */
export async function jaaKalenteri(
	token: string,
	kalenteriId: string,
	email: string,
	role: 'owner' | 'writer' | 'reader' = 'owner',
): Promise<void> {
	await kutsu(token, `/calendars/${encodeURIComponent(kalenteriId)}/acl`, {
		method: 'POST',
		body: JSON.stringify({ role, scope: { type: 'user', value: email } }),
	});
}
