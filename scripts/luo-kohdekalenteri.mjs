/**
 * T25 / §B33: luo **uusi** vientikalenteri ja antaa ihmiselle omistajuuden siihen.
 *
 * Kertaluontoinen: `gcalBackend` lukee valmiin id:n `GOOGLE_TARGET_CALENDAR_ID`:stä eikä koskaan
 * luo kalentereita ajon aikana. Kohde on eri kalenteri kuin tuonnin lähde — sama kalenteri
 * tuplaisi tuodut rivit.
 *
 *   GOOGLE_SA_KEY_PATH=~/.secrets/kalenteri-gcal-sa.json \
 *   node --experimental-strip-types scripts/luo-kohdekalenteri.mjs [--nimi "…"] [--jaa email]
 */
import { haeToken, jaaKalenteri, lueAvain, luoKohdekalenteri, SCOPE_KIRJOITUS } from '../src/gcal.ts';

const OLETUS_NIMI = 'Perheen kalenteri (kalenteri-app)';
const OLETUS_JAKO = 'kalenteri@example.com';

function arvo(lippu, oletus) {
	const i = process.argv.indexOf(lippu);
	return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : oletus;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	if (process.env.GOOGLE_STUB === 'true') {
		console.error('GOOGLE_STUB=true — kalenteria ei luoda.');
		process.exit(1);
	}
	const nimi = arvo('--nimi', OLETUS_NIMI);
	const jaa = arvo('--jaa', OLETUS_JAKO);

	const token = await haeToken(lueAvain(), SCOPE_KIRJOITUS);
	const kalenteri = await luoKohdekalenteri(token, nimi);
	// Ilman ACL:ää kalenteri on olemassa mutta näkymätön: service accountilla ei ole
	// käyttöliittymää johon kirjautua.
	await jaaKalenteri(token, kalenteri.id, jaa, 'owner');

	console.log(`Luotu: ${kalenteri.summary}`);
	console.log(`Omistajuus annettu: ${jaa}`);
	console.log(`\nLisää enviin:\n  GOOGLE_TARGET_CALENDAR_ID=${kalenteri.id}`);
}
