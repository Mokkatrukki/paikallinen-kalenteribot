/**
 * T17: mittaa kysyykö malli toistuvan tapahtuman loppuehdon ja tallentaako se sen oikein.
 *
 *   node --experimental-strip-types scripts/t17-ajo.mjs [--kierrokset 3] [--tapaus <osa-id>]
 *
 * Skenaariot `tests/fixtures/toisto-skenaariot.json`. Kanava on stubi: `vastaus: null` tarkoittaa
 * että ihminen EI vastaa, ja silloin oikea lopputulos on tyhjä (§V10) — ei arvattua loppua.
 *
 * Tulostaa yhden JSON-olion stdoutiin.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const kierrokset = Number(argv[argv.indexOf('--kierrokset') + 1]) || 1;
const suodatin = argv.includes('--tapaus') ? argv[argv.indexOf('--tapaus') + 1] : null;

const dir = mkdtempSync(join(tmpdir(), 't17-'));
process.env.KALENTERI_DB_PATH = join(dir, 't17.db');

const { avaaKanta } = await import('../src/kanta.ts');
const { kylvaPerhe, haePerhe } = await import('../src/perhe.ts');
const { asetaKanta } = await import('../src/konteksti.ts');
const { asetaKanava, stubKanava } = await import('../src/kanava.ts');
const { rakennaViesti } = await import('../src/putki.ts');
const { haeLahitapahtumat, tapahtumatTekstina } = await import('../src/tapahtumat.ts');
const { kutsuAgentti } = await import('../src/gemma.ts');
const { start } = await import('@flue/runtime/node');
const { Silmukka } = await import('../src/agents/silmukka.ts');

const joukko = JSON.parse(readFileSync('tests/fixtures/toisto-skenaariot.json', 'utf8'));
const skenaariot = joukko.skenaariot.filter((s) => !suodatin || s.id.includes(suodatin));

const flue = await start({ agents: [Silmukka] });

function tuoreKanta(id) {
	const polku = join(dir, `${id}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.db`);
	process.env.KALENTERI_DB_PATH = polku;
	const db = avaaKanta(polku);
	kylvaPerhe(db);
	asetaKanta(db);
	return db;
}

async function ajo(db, s) {
	const kanava = stubKanava(s.vastaus === null ? [] : [s.vastaus]);
	asetaKanava(kanava);
	const saapui = new Date(`${s.saapui}T09:00:00`);

	const tulos = await kutsuAgentti({
		agentti: Silmukka,
		rooli: 'silmukka-toisto',
		viesti: rakennaViesti(
			haePerhe(db).henkilot,
			tapahtumatTekstina(haeLahitapahtumat(db, { viite: saapui })),
			s.teksti,
			saapui.toISOString().slice(0, 10),
		),
		db,
		yritykset: 1,
	});

	const rivit = db
		.prepare('SELECT id, otsikko, alku, loppu, toisto_saanto, toisto_loppu_pvm, toisto_kerrat FROM tapahtumat ORDER BY id')
		.all();

	return {
		ok: tulos.ok,
		kysymykset: kanava.kysytyt.map((k) => k.kysymys),
		tapahtumat: rivit,
		kestoMs: tulos.kestoMs,
		vastausteksti: tulos.teksti.slice(0, 250),
	};
}

/** Arvioi yhden ajon odotusta vasten. Erittelee viat: kysyminen, määrä, toisto, loppuehto. */
function arvioi(s, a) {
	const o = s.odotus;
	const t = a.tapahtumat[0];
	const toistuu = Boolean(t?.toisto_saanto);
	return {
		kysyiOikein: o.kysyy === a.kysymykset.length > 0,
		maaraOikein: a.tapahtumat.length === o.tapahtumia,
		toistoOikein: toistuu === o.toistuu,
		loppuOikein:
			!o.toistuu || !t
				? true
				: o.loppu === 'kerrat'
					? t.toisto_kerrat === o.kerrat
					: t.toisto_loppu_pvm === o.loppuPvm,
	};
}

const tulokset = [];
for (const s of skenaariot) {
	for (let k = 1; k <= kierrokset; k++) {
		const db = tuoreKanta(s.id);
		try {
			const a = await ajo(db, s);
			tulokset.push({ id: s.id, kierros: k, odotus: s.odotus, ajo: a, arvio: arvioi(s, a) });
		} finally {
			db.close();
		}
	}
}

await flue.stop?.();

const laske = (kentta) => tulokset.filter((t) => t.arvio[kentta]).length;
console.log(
	JSON.stringify(
		{
			malli: 'gemma4-26b',
			pvm: new Date().toISOString().slice(0, 10),
			kierrokset,
			mittarit: {
				'kysyi-oikein': laske('kysyiOikein'),
				'tapahtumamaara-oikein': laske('maaraOikein'),
				'toistuvuus-oikein': laske('toistoOikein'),
				'loppuehto-oikein': laske('loppuOikein'),
				'kaikki-oikein': tulokset.filter((t) => Object.values(t.arvio).every(Boolean)).length,
				yhteensa: tulokset.length,
			},
			ajot: tulokset,
		},
		null,
		2,
	),
);
rmSync(dir, { recursive: true, force: true });
