/**
 * ICS-vienti komentoriviltä.
 *
 *   npm run ics                      # kirjoittaa data/kalenteri.ics
 *   npm run ics -- --stdout          # tulostaa stdoutiin
 *   npm run ics -- --palvele         # tarjoilee LAN:iin (KALENTERI_ICS_PORT, oletus 8123)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const argv = process.argv.slice(2);
const { avaaKanta } = await import('../src/kanta.ts');
const { vieIcs } = await import('../src/ics.ts');

if (argv.includes('--palvele')) {
	const { kaynnistaIcsPalvelin } = await import('../src/ics-palvelin.ts');
	const p = await kaynnistaIcsPalvelin();
	console.error(`ICS-feed tarjolla portissa ${p.portti} — polku /kalenteri.ics`);
	console.error('Tilaa kalenterisovelluksessa: http://<tämän koneen ip>:' + p.portti + '/kalenteri.ics');
} else {
	const db = avaaKanta();
	try {
		const teksti = vieIcs(db);
		if (argv.includes('--stdout')) {
			process.stdout.write(teksti);
		} else {
			const polku = resolve(argv.find((a) => !a.startsWith('--')) ?? 'data/kalenteri.ics');
			mkdirSync(dirname(polku), { recursive: true });
			writeFileSync(polku, teksti, 'utf8');
			console.error(`Kirjoitettu ${polku} (${teksti.split('BEGIN:VEVENT').length - 1} tapahtumaa)`);
		}
	} finally {
		db.close();
	}
}
