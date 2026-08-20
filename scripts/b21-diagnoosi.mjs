/**
 * §B21-diagnoosi: mitä silmukka-agentti oikeasti TEKEE viestillä 26.
 *
 *   node --experimental-strip-types scripts/b21-diagnoosi.mjs [--viesti 26] [--kierrokset 2] [--raja 60000]
 *
 * `gemma_kutsut` tallentaa promptin ja loppuvastauksen, ei toolikutsuja (§C8 kattaa kutsun,
 * ei ajon kulkua). Jumi näkyy vain sarjassa, joten tämä ajuri liittää oman
 * `observe()`-tarkkailijan ja kirjaa `tool_start`/`tool`-tapahtumat aikajanaksi.
 *
 * Ei korjaa mitään — lukee. Tuloste stdoutiin JSONina, aikajana stderriin.
 */
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const luku = (l, o) => (argv.includes(l) ? Number(argv[argv.indexOf(l) + 1]) : o);
const viestiId = luku('--viesti', 26);
const kierrokset = luku('--kierrokset', 2);
const raja = luku('--raja', 60000);
process.env.GEMMA_AIKAKATKAISU_MS = String(raja);

const dir = mkdtempSync(join(tmpdir(), 'b21-'));
process.env.KALENTERI_DB_PATH = join(dir, 'b21.db');
delete process.env.GEMMA_STUB;

const { observe } = await import('@flue/runtime');
const { avaaKanta } = await import('../src/kanta.ts');
const { kylvaPerhe } = await import('../src/perhe.ts');
const { stubKanava } = await import('../src/kanava.ts');
const { asetaPorttiTarkkailija } = await import('../src/putki.ts');
const { start } = await import('@flue/runtime/node');
const { Silmukka } = await import('../src/agents/silmukka.ts');
const { ajaViesti } = await import('../src/cli.ts');

const gold = JSON.parse(readFileSync('tests/fixtures/vanhat-viestit.json', 'utf8'));
const v = gold.viestit.find((x) => x.id === viestiId);
if (!v) throw new Error(`viestiä ${viestiId} ei ole gold-joukossa`);

let aikajana = [];
observe((t) => {
	if (t.type === 'tool_start') aikajana.push({ vaihe: 'kutsu', tool: t.toolName, args: t.args });
	else if (t.type === 'tool') aikajana.push({ vaihe: 'tulos', tool: t.toolName, virhe: t.isError, tulos: t.result, ms: t.durationMs });
	else if (t.type === 'text_delta') {
		const viim = aikajana[aikajana.length - 1];
		if (viim?.vaihe === 'teksti') viim.teksti += t.text;
		else aikajana.push({ vaihe: 'teksti', teksti: t.text });
	} else if (t.type === 'compaction') aikajana.push({ vaihe: 'compaction', ennen: t.messagesBefore, jalkeen: t.messagesAfter });
});

const flue = await start({ agents: [Silmukka] });
const ajot = [];
try {
	for (let k = 1; k <= kierrokset; k++) {
		aikajana = [];
		const db = avaaKanta(join(dir, `b21-${viestiId}-${k}.db`));
		kylvaPerhe(db);
		const odotetut = v.gold.henkilot ?? [];
		const vastaukset = v.gold.henkilo_varmuus === 'unclear' ? [] : [odotetut.join(' ja ')];
		const kanava = stubKanava(vastaukset);
		const verdiktit = [];
		const pura = asetaPorttiTarkkailija((h) => verdiktit.push(h));
		let tulos;
		try {
			tulos = await ajaViesti({
				db, teksti: v.teksti, saapui: v.saapui.replace(' ', 'T'),
				kanava, kaynnistaFlue: false, lahde: 'b21-diagnoosi',
			});
		} finally { pura(); }
		const rivit = db.prepare('SELECT id, otsikko, alku, loppu FROM tapahtumat ORDER BY id').all();
		const piirteet = db.prepare("SELECT h.nimi, p.laji, p.arvo, p.lahde FROM henkilo_piirteet p JOIN henkilot h ON h.id=p.henkilo_id WHERE p.lahde!='siemen'").all();
		const aliakset = db.prepare("SELECT h.nimi, a.alias, a.lahde FROM henkilo_aliakset a JOIN henkilot h ON h.id=a.henkilo_id WHERE a.lahde!='siemen'").all();
		ajot.push({ kierros: k, ok: tulos.ok, kesto_ms: tulos.kestoMs, kysytyt: kanava.kysytyt, rivit, piirteet, aliakset, portti: verdiktit, selostus: tulos.teksti, aikajana });

		console.error(`\n═══ kierros ${k}: ok=${tulos.ok} ${tulos.kestoMs} ms, ${rivit.length} tapahtumaa ═══`);
		let i = 0;
		for (const e of aikajana) {
			if (e.vaihe === 'kutsu') console.error(`  ${String(++i).padStart(3)}. → ${e.tool}(${JSON.stringify(e.args)})`.slice(0, 300));
			else if (e.vaihe === 'tulos') console.error(`       ← ${e.tool} ${e.virhe ? 'VIRHE ' : ''}${JSON.stringify(e.tulos)}`.slice(0, 300));
			else if (e.vaihe === 'teksti') console.error(`       … "${e.teksti.trim().slice(0, 200)}"`);
			else console.error(`       ‼ compaction ${e.ennen}→${e.jalkeen}`);
		}
		db.close();
	}
} finally { await flue.stop?.(); }

console.log(JSON.stringify({ viesti: viestiId, teksti: v.teksti, gold: v.gold, raja_ms: raja, ajot }, null, 2));
