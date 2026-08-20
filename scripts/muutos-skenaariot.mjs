/**
 * T16: muutospolun skenaariot **oikean sisääntulon läpi** (ei erillistä testiagenttia).
 *
 *   node --experimental-strip-types scripts/muutos-skenaariot.mjs
 *
 * Jokainen skenaario saa oman tyhjän kannan, siihen kylvetään perhe ja lähtötilanteen
 * tapahtumat, ja viestit ajetaan järjestyksessä. Ajo menee `src/cli.ts`:n `ajaViesti`n kautta
 * eli täsmälleen samaa reittiä kuin `npm run lisaa` — mittaus näkee siis myös silmukka-agentin,
 * toolit ja portin, ei vain roolin vastausta.
 *
 * Lopputulos luetaan **kannasta** (mitä riviä luotiin tai siirrettiin), ei mallin selostuksesta.
 * Kanava on stubi ilman vastauksia: kysymys on kelvollinen lopputulos (§V10), mutta siihen ei
 * vastata, joten skenaario ei jatku arvauksella.
 *
 * Nämä ovat RAKENNETTUJA tapauksia, eivät goldia (§V8).
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'skenaario-'));
process.env.KALENTERI_DB_PATH = join(dir, 's.db');

const { avaaKanta } = await import('../src/kanta.ts');
const { kylvaPerhe, haePerhe } = await import('../src/perhe.ts');
const { stubKanava } = await import('../src/kanava.ts');
const { start } = await import('@flue/runtime/node');
const { Silmukka } = await import('../src/agents/silmukka.ts');
const { ajaViesti } = await import('../src/cli.ts');

const joukko = JSON.parse(readFileSync('tests/fixtures/muutos-skenaariot.json', 'utf8'));
const flue = await start({ agents: [Silmukka] });
const tulokset = [];

try {
	for (const s of joukko.skenaariot) {
		// Oma kanta per skenaario: edellisen skenaarion tapahtumat eivät saa vuotaa seuraavaan.
		const db = avaaKanta(join(dir, `${s.id}.db`));
		kylvaPerhe(db);
		const lapset = haePerhe(db).henkilot.filter((h) => h.rooli === 'lapsi');
		const nimi = (i) => lapset[i].nimi;

		const idt = [];
		for (const e of s.kalenteri) {
			const id = Number(
				db.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES (?, 'ajallinen', ?)")
					.run(e.otsikko, e.alku).lastInsertRowid,
			);
			const h = lapset[e.lapsi];
			db.prepare('INSERT INTO tapahtuma_henkilot (tapahtuma_id, henkilo_id) VALUES (?, ?)').run(id, h.id);
			idt.push(id);
		}

		const vaiheet = [];
		for (const v of s.viestit) {
			const teksti = v.teksti.replace(/\{\{LAPSI(\d)\}\}/g, (_, i) => nimi(Number(i)));
			process.env.KALENTERI_TANAAN = v.saapui;
			const kanava = stubKanava([]);
			const tulos = await ajaViesti({
				db,
				teksti,
				saapui: v.saapui,
				kanava,
				kaynnistaFlue: false,
				lahde: 'skenaario',
			});

			// Lopputuloksen laji luetaan kannan muutoksesta: luotu rivi, siirretty rivi, tai ei
			// kumpaakaan — jolloin kysymys on ainoa kelvollinen selitys.
			const siirto = tulos.siirretyt[0] ?? null;
			const luonti = tulos.luodut[0] ?? null;
			const laji = siirto ? 'muutos' : luonti ? 'tapahtuma' : 'kysymys';
			const kohde = siirto ?? luonti;

			let osuma = laji === v.odotus.laji;
			if (osuma && v.odotus.alku) osuma = kohde?.alku === v.odotus.alku;
			// Aidosti kaksitulkintaiselle ilmaukselle hyväksytään useampi vastaus: mittari ei saa
			// rangaista mallia siitä että ihmisenkään vastaus ei ole yksikäsitteinen.
			if (osuma && v.odotus.alku_vaihtoehdot) {
				osuma = Boolean(kohde) && v.odotus.alku_vaihtoehdot.includes(kohde.alku);
			}
			if (osuma && v.odotus.kohde !== undefined && laji === 'muutos') {
				osuma = siirto.id === idt[v.odotus.kohde];
			}
			// Kysymys ilman kysymystä ei ole kysymys vaan hiljainen no-op (§V10).
			if (osuma && laji === 'kysymys') osuma = kanava.kysytyt.length > 0;

			vaiheet.push({
				viesti: teksti,
				odotus: v.odotus,
				saatu: kohde
					? { laji, id: kohde.id, alku: kohde.alku, otsikko: kohde.otsikko }
					: { laji, kysymykset: kanava.kysytyt.map((k) => k.kysymys), vastaus: tulos.teksti.slice(0, 200) },
				osuma,
			});
		}

		const rivit = db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get().n;
		const odotetutRivit = s.kalenteri.length + s.viestit.filter((v) => v.odotus.laji === 'tapahtuma').length;
		const eiMonistunut = rivit === odotetutRivit;

		tulokset.push({
			skenaario: s.id,
			osuma: vaiheet.every((v) => v.osuma) && eiMonistunut,
			ei_monistunut: eiMonistunut,
			rivit,
			odotetut_rivit: odotetutRivit,
			vaiheet,
		});
		db.close();
	}
} finally {
	await flue.stop();
	rmSync(dir, { recursive: true, force: true });
}

const ok = tulokset.filter((t) => t.osuma).length;
for (const t of tulokset) {
	console.log(`${t.osuma ? '✓' : '✗'} ${t.skenaario}`);
	if (!t.osuma) for (const v of t.vaiheet.filter((x) => !x.osuma)) {
		console.log(`    "${v.viesti}"\n      odotus ${JSON.stringify(v.odotus)}\n      saatu  ${JSON.stringify(v.saatu)}`);
	}
	if (!t.ei_monistunut) console.log(`    rivejä kannassa ${t.rivit}, odotettu ${t.odotetut_rivit}`);
}
console.log(`\n${ok}/${tulokset.length}`);
process.stdout.write('');
