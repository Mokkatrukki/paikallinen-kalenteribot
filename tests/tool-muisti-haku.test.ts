// T70 (§C4): duplikaattiaineisto toolina. Testattava on että **tooli tarjoilee raakana** ja
// että se on kiinni juliste-agentissa — ei se osaako malli päättää duplikaatista (§C2; se on
// T71:n mittaus).
import { afterEach, describe, expect, it } from 'vitest';
import * as v from 'valibot';
import { avaaKanta } from '../src/kanta.ts';
import { asetaKanta } from '../src/konteksti.ts';
import { luoEhdotukset, type JulisteRivi } from '../src/ehdotukset.ts';
import { kuittaaEhdotus } from '../src/kuittaus.ts';
import { kalenteriHaeMuisti, MUISTI_IKKUNA_VRK } from '../src/tools/muisti-haku.ts';

const VIITE = '2026-06-01';

afterEach(() => {
	asetaKanta(null);
	delete process.env.KALENTERI_TANAAN;
});

function kanta() {
	const db = avaaKanta(':memory:');
	asetaKanta(db);
	process.env.KALENTERI_TANAAN = VIITE;
	return db;
}

const loki = { info: () => {}, warn: () => {}, error: () => {} };

type Tulos = {
	output: {
		tapahtumat: { id: number; otsikko: string; alku: string; toisto: string | null }[];
		ehdotukset: { id: number; otsikko: string; alku: string | null }[];
		katkaistu: boolean;
	};
};

async function aja(): Promise<Tulos> {
	const data = v.parse(kalenteriHaeMuisti.input!, {});
	return (await kalenteriHaeMuisti.run({
		data,
		signal: new AbortController().signal,
		log: loki,
		toolCallId: 't',
	} as never)) as Tulos;
}

function rivi(yli: Partial<JulisteRivi> = {}): JulisteRivi {
	return {
		otsikko: 'Kesäteatteri',
		alku: '2026-06-12T19:00',
		loppu: '2026-06-12T20:15',
		paikka: 'Kesäpuisto',
		kokopaiva: false,
		henkilo: null,
		...yli,
	} as JulisteRivi;
}

describe('kalenteri_hae_muisti', () => {
	it('palauttaa sekä kalenterin tapahtumat että avoimet ehdotukset', async () => {
		const db = kanta();
		const e = luoEhdotukset(db, [rivi()])[0]!;
		const kuitattava = luoEhdotukset(db, [rivi({ otsikko: 'Kirpputori', alku: '2026-06-20T10:00', loppu: null })])[0]!;
		expect(kuittaaEhdotus(db, kuitattava.id, {}, new Date(`${VIITE}T12:00:00`)).ok).toBe(true);

		const { output } = await aja();
		// Kuitattu rivi näkyy tapahtumana, kuittaamaton ehdotuksena. Molemmat pitää näkyä
		// mallille: duplikaatti voi osua kumpaan tahansa (§C3 — ehdotus ei ole tapahtuma).
		expect(output.tapahtumat.map((t) => t.otsikko)).toEqual(['Kirpputori']);
		expect(output.ehdotukset.map((e2) => e2.id)).toEqual([e.id]);
		expect(output.katkaistu).toBe(false);
		db.close();
	});

	it('ei karsi: kaksi samannäköistä riviä menee molemmat mallille (§C2)', async () => {
		const db = kanta();
		// Sama otsikko, eri päivä — koodi ei saa päättää kumpi on "se oikea".
		luoEhdotukset(db, [rivi({ alku: '2026-06-12T19:00' })]);
		luoEhdotukset(db, [rivi({ alku: '2026-06-19T19:00' })]);
		const { output } = await aja();
		expect(output.ehdotukset).toHaveLength(2);
		db.close();
	});

	it('päivätön ehdotus ei putoa listalta', async () => {
		const db = kanta();
		luoEhdotukset(db, [rivi({ alku: null, loppu: null })]);
		const { output } = await aja();
		// Juuri se rivi jossa malli kysyy päivää (§C7) on myös se joka voi olla duplikaatti.
		expect(output.ehdotukset).toHaveLength(1);
		expect(output.ehdotukset[0]!.alku).toBeNull();
		db.close();
	});

	it('ratkaistu ehdotus ei näy avoimena', async () => {
		const db = kanta();
		const e = luoEhdotukset(db, [rivi()])[0]!;
		const { hylkaaEhdotus } = await import('../src/kuittaus.ts');
		hylkaaEhdotus(db, e.id);
		const { output } = await aja();
		expect(output.ehdotukset).toHaveLength(0);
		db.close();
	});

	it('ikkuna on puoli vuotta molempiin suuntiin: kausijuliste mahtuu', async () => {
		const db = kanta();
		expect(MUISTI_IKKUNA_VRK).toBeGreaterThanOrEqual(180);
		const kaukana = luoEhdotukset(db, [rivi({ otsikko: 'Kevätkonsertti', alku: '2026-10-15T18:00', loppu: null })])[0]!;
		expect(kuittaaEhdotus(db, kaukana.id, {}, new Date(`${VIITE}T12:00:00`)).ok).toBe(true);
		const { output } = await aja();
		// 4,5 kk päässä: tekstiputken 60 vrk:n ikkuna olisi piilottanut juuri sen rivin jonka
		// duplikaatti syksyn toinen kuva on.
		expect(output.tapahtumat.map((t) => t.otsikko)).toContain('Kevätkonsertti');
		db.close();
	});

	it('toistosääntö kulkee mukana: sarjan toinen kuva ei näytä uudelta', async () => {
		const db = kanta();
		const sarja = luoEhdotukset(db, [
			rivi({
				otsikko: 'Tanssit',
				alku: '2026-06-08T17:45',
				loppu: null,
				toistuu: 'viikoittain',
				viikonpaiva: 'ma',
				ensimmainen_kerta: '2026-06-08T17:45',
				toisto_loppu: '2026-08-31',
			}),
		])[0]!;
		// Toistuva ehdotus vaatii rakenteisen säännön kuittauksessa (§V40) — koodi ei käännä
		// mallin "viikoittain"-tekstiä säännöksi (§C2).
		expect(
			kuittaaEhdotus(
				db,
				sarja.id,
				{ toisto: { saanto: { taajuus: 'WEEKLY', viikonpaivat: ['MO'] }, loppuehto: { laji: 'pvm', pvm: '2026-08-31' } } },
				new Date(`${VIITE}T12:00:00`),
			).ok,
		).toBe(true);
		const { output } = await aja();
		expect(output.tapahtumat.find((t) => t.otsikko === 'Tanssit')!.toisto).toBeTruthy();
		db.close();
	});

	it('tooli ei ota hakusanaa eikä aikaväliä: karsinta olisi mallin päätös koodissa (§C2)', () => {
		const data = v.parse(kalenteriHaeMuisti.input!, { haku: 'tanssit', alkaen: '2026-06-01' }) as Record<
			string,
			unknown
		>;
		expect(Object.keys(data)).toEqual([]);
	});

	it('tyhjä kanta vastaa tyhjillä listoilla, ei virheellä', async () => {
		const db = kanta();
		const { output } = await aja();
		expect(output.tapahtumat).toEqual([]);
		expect(output.ehdotukset).toEqual([]);
		db.close();
	});

	it('on kiinni juliste-agentissa, ei pelkkä tiedosto (kuollut tooli -tarkistus)', async () => {
		const lahde = await import('node:fs').then((fs) =>
			fs.readFileSync(new URL('../src/agents/poimi-juliste.ts', import.meta.url), 'utf8'),
		);
		expect(lahde).toContain('useTool(kalenteriHaeMuisti)');
	});
});

describe('duplikaattimerkintä säilyy (§C8)', () => {
	it('mallin merkintä talletetaan ja luetaan takaisin, eikä rivi katoa listalta', () => {
		const db = kanta();
		const [dup] = luoEhdotukset(db, [rivi({ duplikaatti: 'tapahtuma 12' } as Partial<JulisteRivi>)]);
		// Duplikaatti on **avoin** rivi merkinnällä: hiljainen pudotus olisi erottamaton siitä
		// ettei mallia kiinnostanut lukea riviä lainkaan.
		expect(dup!.duplikaatti).toBe('tapahtuma 12');
		expect(dup!.tila).toBe('avoin');
		db.close();
	});

	it('rakenteinen viittaus talletetaan pudottamatta mitään', () => {
		const db = kanta();
		const [dup] = luoEhdotukset(db, [
			rivi({ duplikaatti: { laji: 'ehdotus', id: 7 } } as unknown as Partial<JulisteRivi>),
		]);
		expect(JSON.parse(dup!.duplikaatti!)).toEqual({ laji: 'ehdotus', id: 7 });
		db.close();
	});

	it('ilman merkintää kenttä on null, ei tyhjä merkkijono', () => {
		const db = kanta();
		const [tavallinen] = luoEhdotukset(db, [rivi()]);
		expect(tavallinen!.duplikaatti).toBeNull();
		db.close();
	});

	it('skeema hyväksyy sekä merkkijonon, olion että null:in', async () => {
		const { JulisteTapahtumaSkeema } = await import('../src/gemma.ts');
		for (const arvo of ['tapahtuma 12', { laji: 'ehdotus', id: 7 }, null]) {
			const ulos = v.parse(JulisteTapahtumaSkeema, { otsikko: 'X', duplikaatti: arvo });
			expect(ulos.duplikaatti).toEqual(arvo);
		}
		// Ilman kenttää: vanha muoto on yhä kelvollinen (§V44 koskee vastauksen kirjoittamista,
		// ei sitä että skeema kaataisi rivin jossa kenttää ei ole).
		expect(() => v.parse(JulisteTapahtumaSkeema, { otsikko: 'X' })).not.toThrow();
	});
});
