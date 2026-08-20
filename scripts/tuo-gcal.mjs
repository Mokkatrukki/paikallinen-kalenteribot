/**
 * T23: tuo vanhan botin Google-kalenterin tapahtumat kantaan.
 *
 * **Kertaluontoinen skripti, ei ajon aikainen riippuvuus** (§C3): mikään `src/`-polku ei kysele
 * vanhaa kalenteria. Tuonti on idempotentti — sama ajo kahdesti ei tuplaa mitään, koska
 * `kalenteri_synkka(backend, ulkoinen_id)` on uniikki.
 *
 *   GOOGLE_SA_KEY_PATH=~/.secrets/kalenteri-gcal-sa.json \
 *   GOOGLE_CALENDAR_ID=…@group.calendar.google.com \
 *   node --experimental-strip-types scripts/tuo-gcal.mjs [--dry]
 *
 * Tuonti EI tulkitse: ei henkilöpäättelyä (T24 tekee sen mallilla), ei roskan siivousta (§B30).
 */
import { avaaKanta } from '../src/kanta.ts';
import { haeToken, haeTapahtumat, lueAvain, tuotavaksi } from '../src/gcal.ts';
import { tuoRivi } from '../src/tuonti.ts';

if (import.meta.url === `file://${process.argv[1]}`) {
	const kalenteriId = process.env.GOOGLE_CALENDAR_ID;
	if (!kalenteriId) {
		console.error('GOOGLE_CALENDAR_ID puuttuu.');
		process.exit(1);
	}
	const kuiva = process.argv.includes('--dry');
	const tanaan = new Date().toISOString().slice(0, 10);

	const token = await haeToken(lueAvain());
	const rivit = await haeTapahtumat(token, kalenteriId, { singleEvents: 'false' });
	const tuotavat = rivit
		.filter((e) => e.status !== 'cancelled')
		.map((e) => tuotavaksi(e, tanaan))
		.sort((a, b) => a.alku.localeCompare(b.alku));

	console.log(`Googlesta ${rivit.length} riviä, tuotavia ${tuotavat.length}${kuiva ? ' (KUIVA AJO)' : ''}\n`);

	if (kuiva) {
		for (const t of tuotavat) {
			console.log(
				`${t.alku}${t.loppu ? `…${t.loppu}` : ''}  [${t.laji}]  ${t.otsikko}` +
					(t.toistoSaanto ? `  ⟳ ${t.toistoSaanto}${t.loppuArvattu ? ' (loppu ARVATTU)' : ''}` : ''),
			);
		}
		process.exit(0);
	}

	const db = avaaKanta();
	let uusia = 0;
	let ohitettuja = 0;
	db.exec('BEGIN');
	try {
		for (const t of tuotavat) {
			if (tuoRivi(db, t) === 'uusi') uusia++;
			else ohitettuja++;
		}
		db.exec('COMMIT');
	} catch (e) {
		db.exec('ROLLBACK');
		throw e;
	}
	const yhteensa = db.prepare("SELECT COUNT(*) c FROM tapahtumat WHERE lahde = 'tuonti-gcal'").get().c;
	console.log(`uusia ${uusia}, jo tuotuja ${ohitettuja}, tuotuja kannassa yhteensä ${yhteensa}`);
	db.close();
}
