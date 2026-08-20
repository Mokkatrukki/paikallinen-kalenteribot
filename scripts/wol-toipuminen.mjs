/**
 * §B8: todistaa ketjun **kutsu kaatuu → WoL-herätys → uusintayritys onnistuu** oikeasti.
 *
 *   node --experimental-strip-types scripts/wol-toipuminen.mjs
 *
 * Tämä on ajo jota ei voi ajaa milloin tahansa: se vaatii että **isomankeli nukkuu** kun ajo
 * alkaa. Magic-paketin muoto ja yhteysvirheen luokittelu ovat yksikkötestattuja (`tests/gemma.test.ts`),
 * mutta ketju kokonaisuutena ei ollut koskaan lauennut, koska kone oli aina hereillä mittausten
 * aikana. Siksi tämä on skripti eikä testi — testin pitäisi olla vihreä myös hereillä olevalla
 * koneella, ja silloin se ei mittaisi mitään.
 *
 * Ajo tarkistaa aluksi että kone todella nukkuu, ja **kieltäytyy** jos se on hereillä: vihreä
 * tulos hereillä olevaa konetta vastaan olisi valhe (§B8:n koko sisältö on se, ettei todistetta
 * ollut).
 *
 * Tulostaa yhden JSON-olion stdoutiin. Ei kirjoita tiedostoja.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'wol-'));
process.env.KALENTERI_DB_PATH = join(dir, 'wol.db');
delete process.env.GEMMA_STUB;

const LLAMA_URL = process.env.LLAMA_URL ?? 'http://127.0.0.1:8080/v1';

/** Nukkuuko kone juuri nyt? Yksi lyhyt kysely, ei herätystä. */
async function nukkuu() {
	try {
		const r = await fetch(`${LLAMA_URL}/models`, { signal: AbortSignal.timeout(4_000) });
		return !r.ok;
	} catch {
		return true;
	}
}

if (!(await nukkuu())) {
	console.error(
		'Isomankeli on hereillä. Tämä ajo mittaa toipumista nukkuvasta koneesta — sammuta se ensin\n' +
			'(esim. `ssh isomankeli sudo systemctl suspend`) ja aja uudestaan.',
	);
	rmSync(dir, { recursive: true, force: true });
	process.exit(2);
}

const { avaaKanta } = await import('../src/kanta.ts');
const { kutsuAgentti } = await import('../src/gemma.ts');
const { start } = await import('@flue/runtime/node');
const { Ping } = await import('../src/agents/ping.ts');

const db = avaaKanta();
const flue = await start({ agents: [Ping] });

const alkoi = Date.now();
const tulos = await kutsuAgentti({
	agentti: Ping,
	rooli: 'wol-toipuminen',
	viesti: 'ping',
	db,
	// Kaksi yritystä on minimimäärä joka mahduttaa herätyksen väliin: ensimmäinen kaatuu
	// yhteysvirheeseen, herätys ajetaan, toinen onnistuu.
	yritykset: 2,
});
const kestoMs = Date.now() - alkoi;

// Auditointirivi on osa väitettä: §C8 vaatii että kutsu kirjautuu myös kun se aluksi kaatui,
// ja `yritykset` on se kenttä joka erottaa toipuneen kutsun onnistuneesta ekasta yrityksestä.
const audit = db.prepare('SELECT rooli, yritykset, ok, virhe, kesto_ms FROM gemma_kutsut ORDER BY id DESC LIMIT 1').get();

console.log(
	JSON.stringify(
		{
			pvm: new Date().toISOString().slice(0, 10),
			nukkuiAlussa: true,
			ok: tulos.ok,
			yrityksia: audit?.yritykset ?? null,
			toipui: tulos.ok && (audit?.yritykset ?? 0) > 1,
			kestoMs,
			vastaus: tulos.teksti.slice(0, 120),
			virhe: tulos.virhe || null,
			audit,
		},
		null,
		2,
	),
);

await flue.stop?.();
db.close();
rmSync(dir, { recursive: true, force: true });
