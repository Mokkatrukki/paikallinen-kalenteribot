/**
 * T21: lukee vanhan botin Google-kalenterin READ-ONLY ja raportoi tuonnin muotoa koskevat luvut.
 *
 * Kertaluontoinen probe, EI ajon aikainen riippuvuus (§C3) — mikään `src/`-polku ei kysele
 * Googlea. Tämä skripti ei kirjoita kalenteriin eikä kantaan; scope on `calendar.readonly`,
 * joten kirjoitus ei ole mahdollinen edes vahingossa.
 *
 *   GOOGLE_SA_KEY_PATH=~/.secrets/kalenteri-gcal-sa.json \
 *   GOOGLE_CALENDAR_ID=…@group.calendar.google.com \
 *   node scripts/gcal-probe.mjs [--json ulos.json]
 *
 * Avainta ei tulosteta (§C8): lokiin menee vain `client_email`, ei `private_key`.
 */
import { createSign } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';

const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';

function polku(p) {
	return p?.startsWith('~/') ? p.replace('~', homedir()) : p;
}

function b64url(buf) {
	return Buffer.from(buf).toString('base64url');
}

/** Service account → OAuth2-token. Ei kirjastoa: JWT-bearer on kaksi base64-lohkoa + RS256. */
async function haeToken(avain) {
	const nyt = Math.floor(Date.now() / 1000);
	const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
	const claim = b64url(
		JSON.stringify({
			iss: avain.client_email,
			scope: SCOPE,
			aud: avain.token_uri,
			iat: nyt,
			exp: nyt + 3600,
		}),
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
	return (await vastaus.json()).access_token;
}

/**
 * Kaikki tapahtumat sivutuksen läpi. `singleEvents=false` = sarja palautuu **yhtenä** rivinä
 * `recurrence`-kenttineen; laajennus esiintymiksi veisi juuri sen tiedon jota tuonti tarvitsee.
 */
async function haeTapahtumat(token, kalenteriId, params = {}) {
	const ulos = [];
	let sivu;
	do {
		const q = new URLSearchParams({ maxResults: '2500', showDeleted: 'false', ...params });
		if (sivu) q.set('pageToken', sivu);
		const url = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(kalenteriId)}/events?${q}`;
		const vastaus = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
		if (!vastaus.ok) throw new Error(`events ${vastaus.status}: ${await vastaus.text()}`);
		const data = await vastaus.json();
		ulos.push(...(data.items ?? []));
		sivu = data.nextPageToken;
	} while (sivu);
	return ulos;
}

const avainPolku = polku(process.env.GOOGLE_SA_KEY_PATH);
const kalenteriId = process.env.GOOGLE_CALENDAR_ID;
if (!avainPolku || !kalenteriId) {
	console.error('GOOGLE_SA_KEY_PATH ja GOOGLE_CALENDAR_ID vaaditaan.');
	process.exit(1);
}
const avain = JSON.parse(readFileSync(avainPolku, 'utf8'));
console.log(`service account: ${avain.client_email}`);
console.log(`kalenteri: ${kalenteriId}\n`);

const token = await haeToken(avain);
// Sarjat yhtenä rivinä (recurrence näkyviin) JA esiintymät erikseen — eri kysymyksiin eri kysely.
const rivit = await haeTapahtumat(token, kalenteriId, { singleEvents: 'false' });
const esiintymat = await haeTapahtumat(token, kalenteriId, { singleEvents: 'true' });

const alut = rivit
	.map((e) => e.start?.dateTime ?? e.start?.date)
	.filter(Boolean)
	.sort();
const sarjat = rivit.filter((e) => Array.isArray(e.recurrence) && e.recurrence.length > 0);
const rrule = (e) => (e.recurrence ?? []).find((r) => r.startsWith('RRULE:')) ?? '';
const ikuiset = sarjat.filter((e) => !/UNTIL=|COUNT=/.test(rrule(e)));
const kokoPaivan = rivit.filter((e) => e.start?.date !== undefined);
const poikkeukset = rivit.filter((e) => e.recurringEventId !== undefined);
const peruutetut = rivit.filter((e) => e.status === 'cancelled');

const vanhaDb = process.env.VANHA_DB_PATH;
let tunnetut = null;
if (vanhaDb) {
	const db = new DatabaseSync(vanhaDb, { readOnly: true });
	const idt = new Set(
		db
			.prepare('select calendar_event_id from events where calendar_event_id is not null')
			.all()
			.map((r) => r.calendar_event_id),
	);
	db.close();
	// Poikkeusrivin id on muotoa `<sarjaId>_<pvm>`, joten vertailu tehdään myös juuri-id:hen.
	const juuri = (e) => e.recurringEventId ?? e.id.split('_')[0];
	tunnetut = {
		botDbSsa: rivit.filter((e) => idt.has(e.id) || idt.has(juuri(e))).length,
		vainKalenterissa: rivit.filter((e) => !idt.has(e.id) && !idt.has(juuri(e))).length,
		botDbTuntee: idt.size,
	};
}

const raportti = {
	ajettu: new Date().toISOString(),
	kalenteriId,
	rivejaSingleEventsFalse: rivit.length,
	esiintymiaSingleEventsTrue: esiintymat.length,
	aikavali: { alkaen: alut[0] ?? null, asti: alut.at(-1) ?? null },
	toistuviaSarjoja: sarjat.length,
	ikuisiaToistoja: ikuiset.length,
	sarjanPoikkeuksia: poikkeukset.length,
	kokoPaivan: kokoPaivan.length,
	ajallisia: rivit.length - kokoPaivan.length,
	peruutettuja: peruutetut.length,
	tunnetut,
	ikuistenOtsikot: ikuiset.map((e) => ({ otsikko: e.summary, saanto: rrule(e) })),
	otsikkonaytteet: rivit.slice(0, 10).map((e) => ({
		id: e.id,
		otsikko: e.summary,
		alku: e.start?.dateTime ?? e.start?.date,
		loppu: e.end?.dateTime ?? e.end?.date,
		toisto: e.recurrence ?? null,
	})),
};

console.log(JSON.stringify(raportti, null, 2));

const jsonArg = process.argv.indexOf('--json');
if (jsonArg > -1 && process.argv[jsonArg + 1]) {
	writeFileSync(process.argv[jsonArg + 1], JSON.stringify({ raportti, rivit }, null, 2));
	console.log(`\nraaka data → ${process.argv[jsonArg + 1]}`);
}
