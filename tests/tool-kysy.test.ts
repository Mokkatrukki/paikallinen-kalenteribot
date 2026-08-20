import { afterEach, describe, expect, it } from 'vitest';
import * as v from 'valibot';
import { asetaKanava, stubKanava } from '../src/kanava.ts';
import { kysyIhmiselta } from '../src/tools/kysy.ts';

afterEach(() => asetaKanava(null));

const loki = { info: () => {}, warn: () => {}, error: () => {} };

/** Kutsuu toolin samalla polulla kuin runtime: input validoidaan ennen `run`ia. */
async function aja(argumentit: unknown) {
	const data = v.parse(kysyIhmiselta.input!, argumentit);
	return await kysyIhmiselta.run({
		data,
		signal: new AbortController().signal,
		log: loki,
		toolCallId: 'testi',
	} as never);
}

describe('kysy_ihmiselta', () => {
	it('toimittaa mallin kysymyksen kanavalle sellaisenaan ja palauttaa vastauksen', async () => {
		const kanava = stubKanava(['Nelli']);
		asetaKanava(kanava);

		const tulos = await aja({ kysymys: 'Kenen neuvola 9.9?', vaihtoehdot: ['Nelli', 'Aatos'] });

		expect(tulos.output).toEqual({ vastattiin: true, vastaus: 'Nelli', syy: null });
		// Koodi ei muotoile kysymystä uusiksi (§C3).
		expect(kanava.kysytyt[0].kysymys).toBe('Kenen neuvola 9.9?');
		expect(kanava.kysytyt[0].vaihtoehdot).toEqual(['Nelli', 'Aatos']);
	});

	it('vastaamatta jättäminen on tulos, ei heitto (§V10)', async () => {
		asetaKanava(stubKanava([null]));
		const tulos = await aja({ kysymys: 'Kenen?' });
		expect(tulos.output).toEqual({ vastattiin: false, vastaus: null, syy: 'tyhja' });
	});

	it('kanavan puuttuminen näkyy mallille syynä, ei virheenä', async () => {
		asetaKanava(null);
		process.env.KALENTERI_KANAVA = 'ei';
		try {
			const tulos = await aja({ kysymys: 'Kenen?' });
			expect(tulos.output).toEqual({ vastattiin: false, vastaus: null, syy: 'ei-kanavaa' });
		} finally {
			delete process.env.KALENTERI_KANAVA;
		}
	});

	it('tyhjä kysymys ei mene kanavalle asti', async () => {
		const kanava = stubKanava(['Nelli']);
		asetaKanava(kanava);
		expect(() => v.parse(kysyIhmiselta.input!, { kysymys: '   ' })).toThrow();
		expect(kanava.kysytyt).toHaveLength(0);
	});

	it('output-skeema kuvaa palautuksen', () => {
		expect(() =>
			v.parse(kysyIhmiselta.output!, { vastattiin: true, vastaus: 'Nelli', syy: null }),
		).not.toThrow();
		expect(() =>
			v.parse(kysyIhmiselta.output!, { vastattiin: false, vastaus: null, syy: 'keksitty' }),
		).toThrow();
	});
});
