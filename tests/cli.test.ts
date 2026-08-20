import { afterEach, describe, expect, it } from 'vitest';
import { ajaViesti, jasennaArgumentit } from '../src/cli.ts';
import { asetaStubi } from '../src/gemma.ts';
import { haeKanava, stubKanava } from '../src/kanava.ts';
import { avaaKanta } from '../src/kanta.ts';
import { haeKanta } from '../src/konteksti.ts';
import { kylvaPerhe, haePerhe } from '../src/perhe.ts';
import { luoTapahtumaPortista, siirraTapahtumaPortista } from '../src/putki.ts';

const palautukset: Array<() => void> = [];
afterEach(() => {
	while (palautukset.length) palautukset.pop()!();
});

function kanta() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	return db;
}

/**
 * Stubi seisoo mallin paikalla: se saa käyttöönsä saman ajonaikaisen kannan kuin toolit
 * (`haeKanta()`), joten "malli kutsui toolia" voidaan simuloida ilman verkkoa (§V3).
 */
function malliTekee(teko: () => void | Promise<void>, teksti = 'valmis') {
	palautukset.push(
		asetaStubi(async () => {
			await teko();
			return teksti;
		}),
	);
}

function lapsi(db: ReturnType<typeof kanta>): string {
	return haePerhe(db).henkilot.find((h) => h.rooli === 'lapsi')!.nimi;
}

const AJO = { kaynnistaFlue: false as const, kanava: undefined };

describe('jasennaArgumentit', () => {
	it('erottaa liput tekstistä', () => {
		expect(jasennaArgumentit(['Nellillä', 'neuvola', '9.9', '--dry'])).toEqual({
			teksti: 'Nellillä neuvola 9.9',
			kirjoita: false,
			saapui: undefined,
			json: false,
		});
	});

	it('--saapui ottaa seuraavan sanan arvokseen', () => {
		const a = jasennaArgumentit(['juttu', '--saapui', '2026-09-01', '--json']);
		expect(a).toEqual({ teksti: 'juttu', kirjoita: true, saapui: '2026-09-01', json: true });
	});

	it('tuntematon lippu on virhe eikä osa viestiä', () => {
		expect(() => jasennaArgumentit(['juttu', '--kirjoita'])).toThrow(/Tuntematon valitsin/);
	});
});

describe('ajaViesti', () => {
	it('kirjaa syötteen ja auditoi kutsun, ja kertoo mitä toolit kirjoittivat', async () => {
		const db = kanta();
		const nimi = lapsi(db);
		malliTekee(() => {
			luoTapahtumaPortista(haeKanta(), {
				otsikko: 'Neuvola',
				alku: '2026-09-09T08:15',
				loppu: '2026-09-09T09:15',
				henkilot: [nimi],
			});
		});

		const tulos = await ajaViesti({
			...AJO,
			db,
			teksti: `${nimi}llä neuvola 9.9 klo 8.15-9.15`,
			saapui: '2026-09-01',
		});

		expect(tulos.ok).toBe(true);
		expect(tulos.luodut).toHaveLength(1);
		expect(tulos.luodut[0].alku).toBe('2026-09-09T08:15');
		expect(tulos.siirretyt).toEqual([]);

		const syote = db.prepare('SELECT teksti, lahde FROM syotteet WHERE id = ?').get(tulos.syoteId);
		expect(syote).toEqual({ teksti: `${nimi}llä neuvola 9.9 klo 8.15-9.15`, lahde: 'cli' });
		const kutsu = db.prepare('SELECT syote_id, rooli, ok FROM gemma_kutsut WHERE id = ?').get(tulos.kutsuId) as
			| Record<string, unknown>
			| undefined;
		expect(kutsu?.syote_id).toBe(tulos.syoteId);
		expect(kutsu?.rooli).toBe('silmukka');
	});

	it('siirto näkyy siirrettynä eikä luotuna', async () => {
		const db = kanta();
		const id = Number(
			db
				.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES ('Pyöräilyseikkailu', 'ajallinen', ?)")
				.run('2026-10-09T10:00').lastInsertRowid,
		);
		malliTekee(() => {
			siirraTapahtumaPortista(haeKanta(), { id, alku: '2026-10-15T10:00' }, new Date('2026-10-01'));
		});

		const tulos = await ajaViesti({ ...AJO, db, teksti: 'siirtyy 15.10', saapui: '2026-10-01' });

		expect(tulos.luodut).toEqual([]);
		expect(tulos.siirretyt).toHaveLength(1);
		expect(tulos.siirretyt[0]).toMatchObject({ id, alku: '2026-10-15T10:00', edellinenAlku: '2026-10-09T10:00' });
	});

	it('tyhjä lopputulos ei ole virhe (§V10)', async () => {
		const db = kanta();
		malliTekee(() => {}, 'En ole varma kenestä on kyse.');

		const tulos = await ajaViesti({ ...AJO, db, teksti: 'neuvola joskus', saapui: '2026-09-01' });

		expect(tulos.ok).toBe(true);
		expect(tulos.luodut).toEqual([]);
		expect(tulos.siirretyt).toEqual([]);
		expect(tulos.teksti).toContain('En ole varma');
	});

	it('--dry: malli ajetaan ja tulos raportoidaan, mutta kalenteri ei muutu', async () => {
		const db = kanta();
		const nimi = lapsi(db);
		malliTekee(() => {
			luoTapahtumaPortista(haeKanta(), { otsikko: 'Neuvola', alku: '2026-09-09T08:15', henkilot: [nimi] });
		});

		const tulos = await ajaViesti({
			...AJO,
			db,
			kirjoita: false,
			teksti: `${nimi}llä neuvola 9.9`,
			saapui: '2026-09-01',
		});

		expect(tulos.kirjoita).toBe(false);
		expect(tulos.luodut).toHaveLength(1);
		// Kalenteri koskematon…
		expect(db.prepare('SELECT count(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
		// …mutta auditointi ja syöterivi jäivät oikeaan kantaan (§C8).
		expect(db.prepare('SELECT count(*) AS n FROM gemma_kutsut WHERE id = ?').get(tulos.kutsuId)).toEqual({ n: 1 });
		expect(db.prepare('SELECT count(*) AS n FROM syotteet WHERE id = ?').get(tulos.syoteId)).toEqual({ n: 1 });
	});

	it('kanava annetaan sisään — kysymys menee sille ja vastaus palaa samaan ajoon', async () => {
		const db = kanta();
		const kanava = stubKanava(['Nelli']);
		let vastaus: string | null = null;
		malliTekee(async () => {
			const v = await haeKanava().kysy({ kysymys: 'Kenen neuvola?' });
			vastaus = v.vastattiin ? v.vastaus : null;
		});

		await ajaViesti({ kaynnistaFlue: false, kanava, db, teksti: 'neuvola 9.9', saapui: '2026-09-01' });

		expect(kanava.kysytyt.map((k) => k.kysymys)).toEqual(['Kenen neuvola?']);
		expect(vastaus).toBe('Nelli');
	});
});
