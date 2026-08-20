import { afterEach, describe, expect, it } from 'vitest';
import * as v from 'valibot';
import { avaaKanta } from '../src/kanta.ts';
import { asetaKanta, merkitseVastaamatonKysymys } from '../src/konteksti.ts';
import { haePerhe, kylvaPerhe } from '../src/perhe.ts';
import { luoTapahtumaPortista } from '../src/putki.ts';
import { haeTapahtuma } from '../src/tapahtumat.ts';
import { luoTapahtuma, siirraTapahtumaa } from '../src/tools/tapahtuma.ts';

afterEach(() => asetaKanta(null));

function kylvetty() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	asetaKanta(db);
	return db;
}

const loki = { info: () => {}, warn: () => {}, error: () => {} };
const VIITE = new Date('2026-02-12T12:00:00');

async function aja(argumentit: unknown) {
	const data = v.parse(luoTapahtuma.input!, argumentit);
	return await luoTapahtuma.run({ data, signal: new AbortController().signal, log: loki, toolCallId: 't' } as never);
}

function lapsi(db: ReturnType<typeof avaaKanta>) {
	return haePerhe(db).henkilot.find((h) => h.rooli === 'lapsi')!;
}

describe('luoTapahtumaPortista', () => {
	it('kirjoittaa tapahtuman ja linkittää henkilön', () => {
		const db = kylvetty();
		const nimi = lapsi(db).nimi;
		const tulos = luoTapahtumaPortista(
			db,
			{ otsikko: 'Talviliiga', alku: '2026-03-14T11:30', loppu: '2026-03-14T18:30', henkilot: [nimi] },
			VIITE,
		);
		expect(tulos.ok).toBe(true);
		const rivit = db
			.prepare(
				`SELECT t.otsikko, t.laji, t.alku, h.nimi FROM tapahtumat t
				 JOIN tapahtuma_henkilot th ON th.tapahtuma_id = t.id
				 JOIN henkilot h ON h.id = th.henkilo_id`,
			)
			.all();
		expect(rivit).toEqual([
			{ otsikko: 'Talviliiga', laji: 'ajallinen', alku: '2026-03-14T11:30', nimi },
		]);
	});

	it('päivätön muoto tuottaa koko päivän tapahtuman', () => {
		const db = kylvetty();
		const tulos = luoTapahtumaPortista(db, { otsikko: 'Teemapäivä', alku: '2026-03-14' }, VIITE);
		expect(tulos.ok && tulos.tapahtuma.laji).toBe('koko_paiva');
	});

	it('portti hylkää tuntemattoman henkilön — hylkäys on syy, ei heitto', () => {
		const db = kylvetty();
		const tulos = luoTapahtumaPortista(db, { otsikko: 'X', alku: '2026-03-14T10:00', henkilot: ['Kekkonen'] }, VIITE);
		expect(tulos).toEqual({ ok: false, syy: 'tuntematon henkilö: Kekkonen' });
		expect(db.prepare('SELECT count(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
	});

	it('hylätty tapahtuma ei kirjoita mitään (§V1, §V10)', () => {
		const db = kylvetty();
		luoTapahtumaPortista(db, { otsikko: '   ', alku: '2026-03-14T10:00' }, VIITE);
		expect(db.prepare('SELECT count(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
	});

	it('kirjoita:false kertoo mitä tekisi kirjoittamatta', () => {
		const db = kylvetty();
		const tulos = luoTapahtumaPortista(db, { otsikko: 'X', alku: '2026-03-14T10:00' }, VIITE, { kirjoita: false });
		expect(tulos.ok && tulos.tapahtuma.id).toBe(0);
		expect(db.prepare('SELECT count(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
	});
});

describe('luo_tapahtuma-tooli', () => {
	it('kirjoittaa ja palauttaa id:n', async () => {
		const db = kylvetty();
		const tulos = await aja({ otsikko: 'Talviliiga', alku: '2026-03-14T11:30', henkilot: [lapsi(db).nimi] });
		expect(tulos.output.ok).toBe(true);
		expect(tulos.output.id).toBeGreaterThan(0);
	});

	it('portin hylkäys palautuu mallille syynä, ei heittona', async () => {
		kylvetty();
		const tulos = await aja({ otsikko: 'X', alku: '2026-03-14T10:00', henkilot: ['Kekkonen'] });
		expect(tulos.output).toEqual({ ok: false, id: null, syy: 'tuntematon henkilö: Kekkonen' });
	});

	/**
	 * §B23/§R60: henkilötön tapahtuma on varasuunnitelma vastaamattomalle kysymykselle, ei oikotie
	 * sen ohi. Mitattu: ilman tätä ehtoa T13:n oppimissilmukka romahti (kysyi 9/9 → 3/9), koska
	 * kysymättä jättäminen tuotti hyväksytyn lopputuloksen halvemmalla. Prompti ja toolikuvaus
	 * mitattiin riittämättömiksi ennen tätä.
	 */
	it('hylkää henkilöttömän tapahtuman jos kysymystä ei ole esitetty', async () => {
		kylvetty();
		const tulos = await aja({ otsikko: 'Uimaan', alku: '2026-03-14T12:00', henkilot: [] });
		expect(tulos.output.ok).toBe(false);
		expect(tulos.output.syy).toMatch(/kysy_ihmiselta/);
	});

	it('sallii henkilöttömän tapahtuman kun kysymys jäi vastaamatta', async () => {
		kylvetty();
		merkitseVastaamatonKysymys();
		const tulos = await aja({ otsikko: 'Uimaan', alku: '2026-03-14T12:00', henkilot: [] });
		expect(tulos.output.ok).toBe(true);
	});

	/** Lippu on ajokohtainen: edellisen viestin vastaamaton kysymys ei saa oikeuttaa seuraavaa. */
	it('lippu nollautuu kun ajon kanta vaihtuu', async () => {
		kylvetty();
		merkitseVastaamatonKysymys();
		kylvetty();
		const tulos = await aja({ otsikko: 'Uimaan', alku: '2026-03-14T12:00', henkilot: [] });
		expect(tulos.output.ok).toBe(false);
	});

	it('input-skeema hylkää vapaamuotoisen ajan ennen kuin run ajetaan', () => {
		expect(() => v.parse(luoTapahtuma.input!, { otsikko: 'X', alku: 'ensi lauantaina' })).toThrow();
		expect(() => v.parse(luoTapahtuma.input!, { otsikko: 'X', alku: '14.3.2026' })).toThrow();
	});
});


describe('siirra_tapahtuma-tooli', () => {
	/** Tooli käyttää nykyhetkeä viitteenä, joten testiajat lasketaan siitä eikä kovakoodata. */
	function tulevaPaiva(vrk: number): string {
		const d = new Date(Date.now() + vrk * 86400000);
		return d.toISOString().slice(0, 10);
	}

	function lisaaTapahtuma(db: ReturnType<typeof avaaKanta>, alku: string) {
		return Number(
			db
				.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES ('Pyöräilyseikkailu', 'ajallinen', ?)")
				.run(alku).lastInsertRowid,
		);
	}

	async function siirra(argumentit: unknown) {
		const data = v.parse(siirraTapahtumaa.input!, argumentit);
		return await siirraTapahtumaa.run({
			data,
			signal: new AbortController().signal,
			log: loki,
			toolCallId: 't',
		} as never);
	}

	it('siirtää rivin uuteen aikaan luomatta uutta', async () => {
		const db = kylvetty();
		const id = lisaaTapahtuma(db, `${tulevaPaiva(20)}T10:00`);
		const uusi = `${tulevaPaiva(26)}T10:00`;

		const tulos = await siirra({ id, alku: uusi });

		expect(tulos.output).toEqual({ ok: true, id, alku: uusi, syy: null });
		expect(db.prepare('SELECT count(*) AS n FROM tapahtumat').get()).toEqual({ n: 1 });
		expect(haeTapahtuma(db, id)?.alku).toBe(uusi);
	});

	it('tuntematon id palautuu mallille syynä, ei heittona (§V10)', async () => {
		kylvetty();
		const tulos = await siirra({ id: 999, alku: `${tulevaPaiva(26)}T10:00` });
		expect(tulos.output).toEqual({ ok: false, id: null, alku: null, syy: 'tuntematon tapahtuma: 999' });
	});

	it('input-skeema hylkää vapaamuotoisen ajan ennen kuin run ajetaan', () => {
		expect(() => v.parse(siirraTapahtumaa.input!, { id: 1, alku: 'ensi tiistaina' })).toThrow();
	});
});
