import { afterEach, describe, expect, it } from 'vitest';
import { PassThrough, Writable } from 'node:stream';
import {
	asetaKanava,
	cliKanava,
	eiKanavaa,
	haeKanava,
	oletusAikakatkaisu,
	stubKanava,
	OLETUS_AIKAKATKAISU_MS,
	type Kanava,
} from '../src/kanava.ts';

afterEach(() => asetaKanava(null));

/** Kerää stdoutin talteen, jotta testi voi tarkistaa että kysymys näytettiin ihmiselle. */
function nappaaUlos() {
	const palat: string[] = [];
	const ulos = new Writable({
		write(chunk, _enc, cb) {
			palat.push(String(chunk));
			cb();
		},
	});
	return { ulos, teksti: () => palat.join('') };
}

describe('stub-kanava', () => {
	it('vastaa skriptatusti eikä odota ihmistä', async () => {
		const k = stubKanava(['Nelli']);
		const v = await k.kysy({ kysymys: 'Kenen neuvola?' });
		expect(v).toEqual({ vastattiin: true, vastaus: 'Nelli' });
		expect(k.kysytyt).toEqual([{ kysymys: 'Kenen neuvola?', vaihtoehdot: undefined }]);
	});

	it('jonon loputtua vastaus on "ei vastattu", ei heitto', async () => {
		const k = stubKanava([]);
		expect(await k.kysy({ kysymys: 'Kenen?' })).toEqual({ vastattiin: false, syy: 'tyhja' });
	});

	it('tyhjä ja pelkkä välilyönti ovat ei-vastauksia', async () => {
		const k = stubKanava(['', '   ', null]);
		for (let i = 0; i < 3; i++) {
			expect(await k.kysy({ kysymys: 'Kenen?' })).toEqual({ vastattiin: false, syy: 'tyhja' });
		}
	});
});

describe('ei-kanavaa', () => {
	it('palauttaa ei-kanavaa eikä heitä — malli saa tietää ettei kysyminen onnistu', async () => {
		expect(await eiKanavaa().kysy({ kysymys: 'Kenen?' })).toEqual({
			vastattiin: false,
			syy: 'ei-kanavaa',
		});
	});
});

describe('cli-kanava', () => {
	it('näyttää kysymyksen ja vaihtoehdot ja lukee rivin stdinistä', async () => {
		const sisaan = new PassThrough();
		const { ulos, teksti } = nappaaUlos();
		const luvattu = cliKanava(sisaan, ulos).kysy({
			kysymys: 'Kenen neuvola?',
			vaihtoehdot: ['Nelli', 'Aatos'],
		});
		sisaan.write('  Nelli  \n');
		expect(await luvattu).toEqual({ vastattiin: true, vastaus: 'Nelli' });
		expect(teksti()).toContain('Kenen neuvola?');
		expect(teksti()).toContain('- Nelli');
		expect(teksti()).toContain('- Aatos');
	});

	it('tyhjä rivi on ei-vastaus, ei tyhjä merkkijono', async () => {
		const sisaan = new PassThrough();
		const { ulos } = nappaaUlos();
		const luvattu = cliKanava(sisaan, ulos).kysy({ kysymys: 'Kenen?' });
		sisaan.write('\n');
		expect(await luvattu).toEqual({ vastattiin: false, syy: 'tyhja' });
	});

	it('suljettu stdin ei jumita ajoa', async () => {
		const sisaan = new PassThrough();
		const { ulos } = nappaaUlos();
		const luvattu = cliKanava(sisaan, ulos).kysy({ kysymys: 'Kenen?' });
		sisaan.end();
		expect(await luvattu).toEqual({ vastattiin: false, syy: 'tyhja' });
	});

	it('aikakatkaisu erottuu tyhjästä vastauksesta', async () => {
		const sisaan = new PassThrough(); // ei kirjoiteta mitään
		const { ulos } = nappaaUlos();
		const v = await cliKanava(sisaan, ulos).kysy({ kysymys: 'Kenen?', aikakatkaisuMs: 25 });
		expect(v).toEqual({ vastattiin: false, syy: 'aikakatkaisu' });
	});

	it('ajon peruutus (signal) katkaisee odotuksen', async () => {
		const sisaan = new PassThrough();
		const { ulos } = nappaaUlos();
		const ohjain = new AbortController();
		const luvattu = cliKanava(sisaan, ulos).kysy({ kysymys: 'Kenen?' }, ohjain.signal);
		ohjain.abort();
		expect(await luvattu).toEqual({ vastattiin: false, syy: 'tyhja' });
	});
});

describe('rekisteri', () => {
	it('asetettu kanava voittaa ympäristön', () => {
		const oma: Kanava = stubKanava();
		asetaKanava(oma);
		expect(haeKanava({ KALENTERI_KANAVA: 'ei' } as NodeJS.ProcessEnv)).toBe(oma);
	});

	it('ilman asetusta oletus on cli ja `ei` valittavissa', () => {
		expect(haeKanava({} as NodeJS.ProcessEnv).nimi).toBe('cli');
		expect(haeKanava({ KALENTERI_KANAVA: 'ei' } as NodeJS.ProcessEnv).nimi).toBe('ei');
	});

	it('tuntematon kanava heittää — konfiguraatiovirhe ei saa näyttää vastaamattomuudelta', () => {
		expect(() => haeKanava({ KALENTERI_KANAVA: 'telegram' } as NodeJS.ProcessEnv)).toThrow(
			/Tuntematon KALENTERI_KANAVA/,
		);
	});
});

describe('aikakatkaisun oletus', () => {
	it('lukee ympäristöstä ja hylkää roskan', () => {
		expect(oletusAikakatkaisu({} as NodeJS.ProcessEnv)).toBe(OLETUS_AIKAKATKAISU_MS);
		expect(oletusAikakatkaisu({ KALENTERI_KYSY_TIMEOUT_MS: '500' } as NodeJS.ProcessEnv)).toBe(500);
		expect(() => oletusAikakatkaisu({ KALENTERI_KYSY_TIMEOUT_MS: '0' } as NodeJS.ProcessEnv)).toThrow();
		expect(() => oletusAikakatkaisu({ KALENTERI_KYSY_TIMEOUT_MS: 'pian' } as NodeJS.ProcessEnv)).toThrow();
	});
});
