import { describe, expect, it } from 'vitest';

// T0: provider-moduulin pitää rekisteröityä ilman verkkoa ja ilman salaisuuksia.
// Ajattelun sammutus todistettiin proxylla (SPEC §R11) — tämä testi vartioi sitä
// asetusmuotoa, jottei `reasoning` palaa vahingossa falseksi (mikä estäisi
// chat_template_kwargs-kentän lähtemisen kokonaan).
describe('provider', () => {
	it('rekisteröityy ja tarjoaa mallitunnisteen', async () => {
		const { MALLI, LLAMA_URL } = await import('../src/provider.ts');
		expect(MALLI).toBe('llamacpp/gemma4-26b');
		expect(LLAMA_URL).toMatch(/\/v1$/);
	});

	it('lähettää ajattelun sammutuksen: reasoning tosi + chat-template-kwargs', async () => {
		// `reasoning: true` ei tarkoita "ajattele" vaan "tämä malli osaa ajatella": Pi lisää
		// `chat_template_kwargs`-kentän VAIN kun se on tosi (§R11). Ilman näitä kahta riviä
		// sammutuskäsky ei lähde pyynnössä lainkaan.
		const lahde = await import('node:fs/promises').then((fs) =>
			fs.readFile(new URL('../src/provider.ts', import.meta.url), 'utf8'),
		);
		expect(lahde).toContain('reasoning: true');
		expect(lahde).toContain("thinkingFormat: 'chat-template'");
		// Arvo tulee `resolveThinking()`:ltä, ei literaalina — §V4 vaatii yhden kytkinpaikan.
		expect(lahde).toContain('enable_thinking: resolveThinking()');
	});

	it('§V4: päättely on pois ellei GEMMA_THINKING=on ole eksplisiittisesti asetettu', async () => {
		const { resolveThinking } = await import('../src/provider.ts');
		expect(resolveThinking({})).toBe(false);
		expect(resolveThinking({ GEMMA_THINKING: 'on' })).toBe(true);
		// Kaikki muu on pois — myös se mikä näyttää päälle-arvolta. Mitattu T3b:ssä ettei
		// päättely paranna tulosta ja maksaa 10–17× ajassa, joten oletuksen on oltava tiukka.
		for (const arvo of ['off', 'true', '1', 'ON', 'yes', '']) {
			expect(resolveThinking({ GEMMA_THINKING: arvo }), arvo).toBe(false);
		}
	});

	it('§V4: GEMMA_THINKING luetaan vain yhdestä paikasta', async () => {
		const { execSync } = await import('node:child_process');
		const osumat = execSync('grep -rl "GEMMA_THINKING" src/ || true', { encoding: 'utf8' })
			.trim()
			.split('\n')
			.filter(Boolean);
		expect(osumat).toEqual(['src/provider.ts']);
	});
});
