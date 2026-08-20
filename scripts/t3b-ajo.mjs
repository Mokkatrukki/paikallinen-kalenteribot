/**
 * T3b: yksi mittausajo = yksi (variantti, thinking) -yhdistelmä koko gold-joukon yli.
 *
 * Oma prosessinsa per yhdistelmä, koska sekä roolivariantti että `GEMMA_THINKING` luetaan
 * moduulien latautuessa (provider rekisteröityy importissa). Sama tapa kuin tuotannossa:
 * prosessi käynnistyy yhdellä asetuksella eikä vaihda sitä lennossa.
 *
 *   GEMMA_ROOLI=c GEMMA_THINKING=off node --experimental-strip-types scripts/t3b-ajo.mjs
 *
 * Tulostaa yhden JSON-olion stdoutiin. Ei kirjoita tiedostoja — kokoaja tekee sen.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const rooli = process.env.GEMMA_ROOLI ?? 'c';
const thinking = process.env.GEMMA_THINKING === 'on' ? 'on' : 'off';

// Testi-isolaatio (SPEC §C6): oma tilapäinen kanta, ei prod-kantaa.
const dir = mkdtempSync(join(tmpdir(), 't3b-'));
process.env.KALENTERI_DB_PATH = join(dir, 't3b.db');

const { avaaKanta } = await import('../src/kanta.ts');
const { kylvaPerhe } = await import('../src/perhe.ts');
const { start } = await import('@flue/runtime/node');
const { TunnistaHenkilo } = await import('../src/agents/tunnista-henkilo.ts');
// §V2: mittausajokin kulkee kutsukerroksen läpi, jotta jokainen kutsu auditoituu ja saa
// WoL-toipumisen. `yritykset: 1` pitää mittauksen vertailukelpoisena aiempiin ajoihin:
// uusintayritys siirtäisi `ei-jasentynyt`-tapauksia hiljaa oikeiksi.
const { kutsuGemma, TunnistusSkeema } = await import('../src/gemma.ts');

const kanta = avaaKanta();
kylvaPerhe(kanta);

const gold = JSON.parse(readFileSync('tests/fixtures/vanhat-viestit.json', 'utf8'));
// Kuvaviestit vaativat vision-mallin (§B3) — ne eivät kuulu tähän mittaukseen.
const tapaukset = gold.viestit.filter((v) => v.tyyppi === 'text');

/**
 * Vaiheittainen luokittelu, ei yhtä prosenttilukua (§R8: 52 % ei kerro mitä korjata).
 * `puuttuu` ja `keksitty` ovat eri vikoja ja vaativat eri korjauksen.
 */
function luokittele(odotettu, saatu) {
	const o = [...odotettu].sort();
	const s = [...(saatu ?? [])].sort();
	const sama = o.length === s.length && o.every((n, i) => n === s[i]);
	if (sama) return o.length === 0 ? 'unclear-oikein' : 'oikein';
	if (s.length === 0) return 'puuttuu';
	if (o.length === 0) return 'keksitty';
	return 'vaara';
}

const flue = await start({ agents: [TunnistaHenkilo] });
const rivit = [];
const alkoi = Date.now();

try {
	for (const v of tapaukset) {
		const teksti = v.teksti ?? v.caption ?? '';
		const kello = Date.now();
		const tulos = await kutsuGemma({
			agentti: TunnistaHenkilo,
			rooli: `tunnista-henkilo-${rooli}`,
			viesti: teksti,
			skeema: TunnistusSkeema,
			db: kanta,
			id: `t3b-${rooli}-${thinking}-${v.id}`,
			yritykset: 1,
		});
		const saatu = tulos.ok ? tulos.data : null;
		const raaka = tulos.raaka;
		const virhe = tulos.ok || tulos.syy !== 'virhe' ? null : tulos.virhe;
		rivit.push({
			viesti: v.id,
			odotettu: v.gold.henkilot,
			gold_varmuus: v.gold.henkilo_varmuus,
			saatu: saatu?.henkilot ?? null,
			status: saatu?.status ?? null,
			kysymys: saatu?.kysymys ?? null,
			// Jäsentymätön vastaus EI ole "unclear" — se on harnessin tai promptin vika ja
			// menee omaan lokeroonsa. Ilman tätä tyhjä vastaus näyttäisi oikealta aina kun
			// gold on unclear, ja mittaus valehtelisi juuri siinä kohdassa joka on tärkein.
			// `ei-jasentynyt` kattaa sekä puuttuvan JSONin että skeeman rikkovan JSONin: molemmat
			// ovat muotovirheitä, eivät mallin päättelyn virheitä. `syy` säilyy erikseen, jotta
			// ero on jälkikäteen luettavissa ilman uutta ajoa.
			luokka: virhe ? 'virhe' : saatu === null ? 'ei-jasentynyt' : luokittele(v.gold.henkilot, saatu.henkilot),
			syy: tulos.ok ? null : tulos.syy,
			kesto_ms: Date.now() - kello,
			virhe,
			raaka: saatu ? undefined : raaka.slice(0, 300),
		});
	}
} finally {
	await flue.stop();
	kanta.close();
	rmSync(dir, { recursive: true, force: true });
}

const jakauma = {};
for (const r of rivit) jakauma[r.luokka] = (jakauma[r.luokka] ?? 0) + 1;

process.stdout.write(
	JSON.stringify(
		{
			variantti: rooli,
			thinking,
			tapauksia: rivit.length,
			jakauma,
			kesto_s: Math.round((Date.now() - alkoi) / 1000),
			mediaani_ms: rivit.map((r) => r.kesto_ms).sort((a, b) => a - b)[Math.floor(rivit.length / 2)],
			rivit,
		},
		null,
		2,
	),
);
