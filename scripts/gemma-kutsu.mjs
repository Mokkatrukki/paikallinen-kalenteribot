/**
 * Yksi OIKEA Gemma-kutsu kutsukerroksen läpi — erikseen ajettava, ei osa `npm test`iä (§C6).
 * Tämä on se testi joka todistaa että T4:n polku toimii isomankelia vasten: stubitesti
 * todistaa logiikan, tämä todistaa että malli, provider ja auditointi ovat samaa mieltä.
 *
 *   npm run kutsu -- "Nellillä neuvola 9.9 klo 8.15"
 *
 * Kanta on oma tilapäinen (ei prod-kantaa), ja auditrivi tulostetaan sellaisenaan.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const viesti = process.argv.slice(2).join(' ').trim();
if (!viesti) {
	console.error('Anna viesti: npm run kutsu -- "Nellillä neuvola 9.9 klo 8.15"');
	process.exit(2);
}
if (process.env.GEMMA_STUB === 'true') {
	console.error('GEMMA_STUB=true — tämä skripti on tarkoitettu oikeaan kutsuun.');
	process.exit(2);
}

const dir = mkdtempSync(join(tmpdir(), 'gemma-kutsu-'));
process.env.KALENTERI_DB_PATH = join(dir, 'kutsu.db');

const { avaaKanta } = await import('../src/kanta.ts');
const { kylvaPerhe } = await import('../src/perhe.ts');
const { start } = await import('@flue/runtime/node');
const { TunnistaHenkilo, variantti } = await import('../src/agents/tunnista-henkilo.ts');
const { kutsuGemma, TunnistusSkeema } = await import('../src/gemma.ts');

const db = avaaKanta();
kylvaPerhe(db);

const flue = await start({ agents: [TunnistaHenkilo] });
try {
	const syote = db.prepare("INSERT INTO syotteet (teksti, lahde) VALUES (?, 'cli')").run(viesti);
	const tulos = await kutsuGemma({
		agentti: TunnistaHenkilo,
		rooli: `tunnista-henkilo-${variantti()}`,
		viesti,
		skeema: TunnistusSkeema,
		syoteId: Number(syote.lastInsertRowid),
		db,
	});

	console.log('\n— tulos —');
	console.log(JSON.stringify(tulos, null, 2));

	const rivi = db.prepare('SELECT * FROM gemma_kutsut WHERE id = ?').get(tulos.kutsuId);
	console.log('\n— auditrivi (gemma_kutsut) —');
	console.log(
		JSON.stringify(
			{ ...rivi, prompt: `${String(rivi.prompt).slice(0, 200)}… (${String(rivi.prompt).length} merkkiä)` },
			null,
			2,
		),
	);
	process.exitCode = tulos.ok ? 0 : 1;
} finally {
	await flue.stop();
	db.close();
	rmSync(dir, { recursive: true, force: true });
}
