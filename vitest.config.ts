import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		include: ['tests/**/*.test.ts'],
		// Testit eivät koske prod-kantaan eivätkä puhu Gemmalle (SPEC §C6, §V3).
		// `GOOGLE_STUB` estää kalenterikutsut samalla tavalla kuin `GEMMA_STUB` mallikutsut (§C7):
		// testi ei kirjoita perheen oikeaan kalenteriin edes vahingossa.
		env: { KALENTERI_DB_PATH: ':memory:', GEMMA_STUB: 'true', GOOGLE_STUB: 'true' },
	},
});
