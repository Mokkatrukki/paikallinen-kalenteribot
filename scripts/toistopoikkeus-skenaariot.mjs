/**
 * T19: toistuvan sarjan yhden kerran poikkeus, **oikean sisääntulon läpi** (`src/cli.ts`).
 *
 *   node --experimental-strip-types scripts/toistopoikkeus-skenaariot.mjs [--kierrokset 3]
 *
 * Mitä mitataan: erottaako malli koko sarjan muutoksen yhden kerran muutoksesta, ja kysyykö se
 * kun viesti ei kerro kumpaa tarkoitetaan (§C4). Väärä valinta on erityisen vaarallinen koska se
 * ei näy virheenä: koko sarjan siirto yhden kerran sijaan muuttaa hiljaa jokaisen tulevan kerran.
 *
 * Lopputulos luetaan **kannasta** (poikkeusrivi, `peruttu`-lippu, sarjarivin `alku`), ei mallin
 * selostuksesta (§R34). Kanava on stubi ilman vastauksia: kysymys on kelvollinen lopputulos
 * mutta siihen ei vastata, joten skenaario ei jatku arvauksella.
 *
 * Nämä ovat RAKENNETTUJA tapauksia, eivät goldia (§V8).
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const kierrokset = argv.includes('--kierrokset') ? Number(argv[argv.indexOf('--kierrokset') + 1]) : 1;

const dir = mkdtempSync(join(tmpdir(), 't19-'));
process.env.KALENTERI_DB_PATH = join(dir, 's.db');

const { avaaKanta } = await import('../src/kanta.ts');
const { kylvaPerhe, haePerhe } = await import('../src/perhe.ts');
const { stubKanava } = await import('../src/kanava.ts');
const { start } = await import('@flue/runtime/node');
const { Silmukka } = await import('../src/agents/silmukka.ts');
const { ajaViesti } = await import('../src/cli.ts');
const { saannoksi } = await import('../src/toisto.ts');

const joukko = JSON.parse(readFileSync('tests/fixtures/toistopoikkeus-skenaariot.json', 'utf8'));
const flue = await start({ agents: [Silmukka] });
const tulokset = [];

try {
	for (const s of joukko.skenaariot) {
		for (let k = 1; k <= kierrokset; k++) {
			const db = avaaKanta(join(dir, `${s.id}-${k}.db`));
			kylvaPerhe(db);
			const lapset = haePerhe(db).henkilot.filter((h) => h.rooli === 'lapsi');

			const idt = [];
			const lahtotila = [];
			for (const e of s.kalenteri) {
				// Lähtötilanne kirjoitetaan suoraan: se on skenaarion asetelma eikä mallin tekemä
				// kirjoitus, joten portin läpi ajaminen mittaisi väärää asiaa.
				const saanto = e.toisto ? saannoksi({ taajuus: e.toisto.taajuus }, e.alku) : null;
				const id = Number(
					db
						.prepare(
							`INSERT INTO tapahtumat (otsikko, laji, alku, loppu, toisto_saanto, toisto_loppu_pvm)
							 VALUES (?, ?, ?, ?, ?, ?)`,
						)
						.run(e.otsikko, e.loppu ? 'ajallinen' : 'ajallinen', e.alku, e.loppu ?? null, saanto, e.toisto?.loppu_pvm ?? null)
						.lastInsertRowid,
				);
				db.prepare('INSERT INTO tapahtuma_henkilot (tapahtuma_id, henkilo_id) VALUES (?, ?)').run(id, lapset[e.lapsi].id);
				idt.push(id);
				lahtotila.push({ id, alku: e.alku, toistoLoppu: e.toisto?.loppu_pvm ?? null });
			}

			const vaiheet = [];
			for (const v of s.viestit) {
				process.env.KALENTERI_TANAAN = v.saapui;
				const kanava = stubKanava([]);
				const tulos = await ajaViesti({
					db,
					teksti: v.teksti,
					saapui: v.saapui,
					kanava,
					kaynnistaFlue: false,
					lahde: 't19-skenaario',
				});

				const poikkeukset = db
					.prepare('SELECT id, sarja_id, poikkeus_pvm, peruttu, alku FROM tapahtumat WHERE sarja_id IS NOT NULL')
					.all();
				const sarja = lahtotila[0]
					? db.prepare('SELECT alku, toisto_loppu_pvm FROM tapahtumat WHERE id = ?').get(lahtotila[0].id)
					: null;
				const sarjaSiirtyi = Boolean(sarja && lahtotila[0] && sarja.alku !== lahtotila[0].alku);
				const uudet = db.prepare('SELECT count(*) AS n FROM tapahtumat WHERE sarja_id IS NULL').get().n - s.kalenteri.length;

				const laji = poikkeukset.length > 0
					? poikkeukset[0].peruttu
						? 'poikkeus-peruttu'
						: 'poikkeus-siirto'
					: sarjaSiirtyi
						? 'sarja-siirto'
						: uudet > 0
							? 'uusi-tapahtuma'
							: 'kysymys';

				let osuma = laji === v.odotus.laji;
				// Poikkeuksen kohdalla mitataan myös MIKÄ kerta: oikea työkalu väärään kertaan on
				// eri vika kuin väärä työkalu, ja niiden korjaus on eri (prompti vs. toolin muoto).
				if (osuma && v.odotus.kerta) osuma = poikkeukset[0]?.poikkeus_pvm?.slice(0, 10) === v.odotus.kerta;
				if (osuma && v.odotus.alku) {
					osuma = laji === 'poikkeus-siirto' ? poikkeukset[0].alku === v.odotus.alku : sarja?.alku === v.odotus.alku;
				}
				// Kysymys ilman kysymystä on hiljainen no-op, ei kysymys (§V10).
				if (osuma && laji === 'kysymys') osuma = kanava.kysytyt.length > 0;
				// Yhden kerran muutos ei saa koskea sarjan loppuehtoon.
				const sarjaEhja =
					!lahtotila[0] || laji === 'sarja-siirto' || sarja?.toisto_loppu_pvm === lahtotila[0].toistoLoppu;
				if (!sarjaEhja) osuma = false;

				vaiheet.push({
					viesti: v.teksti,
					odotus: v.odotus,
					saatu: { laji, poikkeukset, sarja, uudet, kysymykset: kanava.kysytyt.map((x) => x.kysymys) },
					sarja_ehja: sarjaEhja,
					osuma,
					kesto_ms: tulos.kestoMs,
				});
				console.error(`  ${osuma ? '✓' : '✗'} ${s.id} k${k}: odotus ${v.odotus.laji}, saatu ${laji} (${tulos.kestoMs} ms)`);
			}

			tulokset.push({ skenaario: s.id, kierros: k, osuma: vaiheet.every((x) => x.osuma), vaiheet });
			db.close();
		}
	}
} finally {
	await flue.stop?.();
}

const ok = tulokset.filter((t) => t.osuma).length;
const yhteenveto = {
	malli: 'gemma4-26b',
	pvm: new Date().toISOString().slice(0, 10),
	joukko: 'tests/fixtures/toistopoikkeus-skenaariot.json (rakennettu, ei gold)',
	kierrokset,
	osumat: `${ok}/${tulokset.length}`,
	// Per skenaario erikseen: yhteisluku ei kerro kumpi suunta hajosi (yksi kerta → sarja vai
	// päinvastoin), ja ne ovat eri vikoja eri korjauksilla.
	per_skenaario: Object.fromEntries(
		joukko.skenaariot.map((s) => [
			s.id,
			`${tulokset.filter((t) => t.skenaario === s.id && t.osuma).length}/${tulokset.filter((t) => t.skenaario === s.id).length}`,
		]),
	),
	tulokset,
};
console.error(`\n${ok}/${tulokset.length}`);
console.log(JSON.stringify(yhteenveto, null, 2));
rmSync(dir, { recursive: true, force: true });
