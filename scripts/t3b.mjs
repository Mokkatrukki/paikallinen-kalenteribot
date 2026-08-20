/**
 * T3b:n kokoaja: ajaa kaikki (variantti × thinking) -yhdistelmät omina prosesseinaan ja
 * kirjoittaa tuloksen `docs/mittaukset/t3b.json`:iin.
 *
 *   node scripts/t3b.mjs
 *
 * Yhdistelmät ajetaan peräkkäin, ei rinnakkain: isomankelissa on yksi llama.cpp, ja rinnakkaiset
 * kutsut sotkisivat kestomittauksen.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const VARIANTIT = ['a', 'b', 'c'];
const THINKING = ['off', 'on'];
const LUOKAT = ['oikein', 'unclear-oikein', 'puuttuu', 'keksitty', 'vaara', 'ei-jasentynyt', 'virhe'];

const ajot = [];
for (const thinking of THINKING) {
	for (const variantti of VARIANTIT) {
		process.stderr.write(`ajetaan variantti ${variantti}, thinking ${thinking} … `);
		const alkoi = Date.now();
		const ulos = execFileSync(
			process.execPath,
			['--experimental-strip-types', 'scripts/t3b-ajo.mjs'],
			{
				env: { ...process.env, GEMMA_ROOLI: variantti, GEMMA_THINKING: thinking },
				encoding: 'utf8',
				maxBuffer: 64 * 1024 * 1024,
				stdio: ['ignore', 'pipe', 'ignore'],
			},
		);
		const ajo = JSON.parse(ulos);
		ajot.push(ajo);
		const osui = (ajo.jakauma.oikein ?? 0) + (ajo.jakauma['unclear-oikein'] ?? 0);
		process.stderr.write(`${osui}/${ajo.tapauksia} (${Math.round((Date.now() - alkoi) / 1000)} s)\n`);
	}
}

mkdirSync('docs/mittaukset', { recursive: true });
writeFileSync(
	'docs/mittaukset/t3b.json',
	JSON.stringify({ mitattu: new Date().toISOString().slice(0, 10), ajot }, null, 2) + '\n',
);

// Taulukko: vaiheittain, ei yhtenä lukuna (§R8 — 52 % ei kerro mitä korjata).
const lev = (s, n) => String(s).padEnd(n);
console.log(
	['\n' + lev('variantti', 10), lev('think', 6), ...LUOKAT.map((l) => lev(l, 15)), 'mediaani'].join(''),
);
for (const a of ajot) {
	console.log(
		[
			lev(a.variantti, 10),
			lev(a.thinking, 6),
			...LUOKAT.map((l) => lev(a.jakauma[l] ?? 0, 15)),
			`${a.mediaani_ms} ms`,
		].join(''),
	);
}
