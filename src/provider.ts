// Paikallinen Gemma llama.cpp:n OpenAI-yhteensopivan päätepisteen takana (isomankeli).
// Omana moduulinaan koska `flue run` lataa vain kohdeagentin, ei app.ts:ää — jokainen
// agentti importtaa tämän itse.
import { setProvider } from '@flue/runtime';
import { createProvider } from '@earendil-works/pi-ai';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';

export const LLAMA_URL = process.env.LLAMA_URL ?? 'http://127.0.0.1:8080/v1';
// Mallitunniste ympäristöstä, jotta repo ei oleta juuri meidän llama.cpp-asennustamme:
// toisella koneella sama koodi ajaa toista mallia ilman koodimuutosta. Oletus on se jolla
// kaikki `docs/mittaukset/`-luvut on mitattu — vertailukelpoisuus säilyy ellei toisin sanota.
export const MALLI = process.env.GEMMA_MALLI ?? 'llamacpp/gemma4-26b';

/**
 * Päättely on POIS ellei `GEMMA_THINKING=on` ole eksplisiittisesti asetettu (SPEC §V4).
 *
 * Oletus on pois päin, koska päättely on valtaosa kutsun kustannuksesta eikä T0:ssa parantanut
 * tulosta. Lippu on olemassa jotta T3b voi *mitata* eron sen sijaan että oletamme sen — ja jotta
 * mittaus tehdään yhdestä paikasta eikä kutsupaikkakohtaisesti.
 */
export function resolveThinking(env: NodeJS.ProcessEnv = process.env): boolean {
	return env.GEMMA_THINKING === 'on';
}

setProvider(
	createProvider({
		id: 'llamacpp',
		auth: { apiKey: { name: 'llama.cpp (keyless)', resolve: async () => ({ auth: { apiKey: 'unused' } }) } },
		models: [
			{
				id: 'gemma4-26b',
				name: 'Gemma 4 26B (isomankeli)',
				api: 'openai-completions',
				provider: 'llamacpp',
				baseUrl: LLAMA_URL,
				// Päättely pois oletuksena: 95 % kutsun kustannuksesta eikä parantanut tulosta
				// T0:ssa (docs/gemma-opit.md). Kytkin on `resolveThinking()` yllä — yksi paikka,
				// jotta §V4 on tarkistettavissa eikä hajoa kutsupaikkoihin.
				//
				// `reasoning: false` YKSIN EI RIITÄ — mitattu T0:ssa 2026-08-18: savutesti
				// tuotti täyden päättelyketjun vaikka lippu oli asetettu. Se on Pi:lle vain
				// mallin metatietoa, ei pyyntökenttä. Oikea sammutin on compat-lohko, joka
				// lähettää saman `chat_template_kwargs`-kentän jota suora HTTP-kutsu käyttää.
				// HUOM: `reasoning: true` ei tarkoita "ajattele" vaan "tämä malli osaa ajatella".
				// Pi lisää `chat_template_kwargs`-kentän VAIN kun `model.reasoning` on tosi
				// (`openai-completions.js:586`), joten `reasoning:false` estäisi sammutuskäskyn
				// lähtemisen — mitattu proxyllä T0:ssa: kenttä puuttui pyynnöstä kokonaan ja
				// Gemma tuotti täyden päättelyketjun. Tosi + kiinteä `enable_thinking:false`
				// on ainoa yhdistelmä joka saa lipun perille.
				reasoning: true,
				compat: {
					thinkingFormat: 'chat-template',
					chatTemplateKwargs: { enable_thinking: resolveThinking() },
				},
				// Vision on päällä: llama-server ajetaan `--mmproj mmproj-F16.gguf --no-mmproj-offload`
				// (enkooderi CPU:lle, painot ennallaan — §R148). Tarkistettavissa `GET /props` →
				// `modalities.vision`. Julistus oli `['text']` vielä T54:n ja T57:n mittausten aikaan,
				// mikä pakotti ne suoraan HTTP-kutsuun Flue-polun ohi (§R157) — julistus ei siis ole
				// kosmetiikkaa vaan se mikä ratkaisee pääseekö kuva kutsukerroksen läpi.
				input: ['text', 'image'],
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				contextWindow: 65536,
				maxTokens: 8192,
			},
		],
		api: openAICompletionsApi(),
	}),
);
