// T67 (§B66): juliste-agentin perhetieto. Testattava on että **tooli vastaa raakana** ja että
// se on kiinni juliste-agentissa — ei se osaako malli käyttää sitä (§C2; se on T68:n mittaus).
import { afterEach, describe, expect, it } from 'vitest';
import * as v from 'valibot';
import { avaaKanta } from '../src/kanta.ts';
import { asetaKanta } from '../src/konteksti.ts';
import { haePerhe, kylvaPerhe, lisaaNimimuoto, lisaaPiirre } from '../src/perhe.ts';
import { perheHaeHenkilot } from '../src/tools/perhe-haku.ts';

afterEach(() => asetaKanta(null));

function kylvetty() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	asetaKanta(db);
	return db;
}

const loki = { info: () => {}, warn: () => {}, error: () => {} };

async function aja() {
	const data = v.parse(perheHaeHenkilot.input!, {});
	return (await perheHaeHenkilot.run({
		data,
		signal: new AbortController().signal,
		log: loki,
		toolCallId: 't',
	} as never)) as { output: { henkilot: { nimi: string; nimimuodot: string[]; piirteet: { laji: string; arvo: string }[] }[] } };
}

/** Perhe on dataa: nimet luetaan kannasta eikä kirjoiteta testiin (VISION §C7). */
function lapsi(db: ReturnType<typeof avaaKanta>, n = 0) {
	return haePerhe(db).henkilot.filter((h) => h.rooli === 'lapsi')[n]!;
}

describe('perhe_hae_henkilot', () => {
	it('palauttaa koko perheen piirteineen ja nimimuotoineen — ei karsintaa', async () => {
		const db = kylvetty();
		const odotettu = haePerhe(db).henkilot;
		const { output } = await aja();
		expect(output.henkilot).toHaveLength(odotettu.length);
		expect(output.henkilot.map((h) => h.nimi).sort()).toEqual(odotettu.map((h) => h.nimi).sort());
		// Myös ne joita malli ei valitse: ilman niitä se ei voi tietää olevansa epävarma (§V5).
		expect(output.henkilot.some((h) => h.piirteet.length > 0)).toBe(true);
	});

	it('jaettu piirre palauttaa kaikki osuvat, ei yhtä (§R13)', async () => {
		const db = kylvetty();
		const a = lapsi(db, 0);
		const b = lapsi(db, 1);
		lisaaPiirre(db, a.nimi, 'harrastus', 'Sirkuskoulu');
		lisaaPiirre(db, b.nimi, 'harrastus', 'Sirkuskoulu');
		const { output } = await aja();
		const osuvat = output.henkilot.filter((h) =>
			h.piirteet.some((p) => p.laji === 'harrastus' && p.arvo === 'Sirkuskoulu'),
		);
		// Kaksi lasta samassa harrastuksessa ⇒ kaksi ehdokasta. Yksi olisi vanhan botin bugi.
		expect(osuvat).toHaveLength(2);
	});

	it('nimimuoto kulkee toolin läpi sellaisenaan', async () => {
		const db = kylvetty();
		const kohde = lapsi(db);
		lisaaNimimuoto(db, kohde.nimi, `${kohde.nimi}sen`);
		const { output } = await aja();
		expect(output.henkilot.find((h) => h.nimi === kohde.nimi)!.nimimuodot).toContain(`${kohde.nimi}sen`);
	});

	it('tooli ei ota hakusanaa: karsinta olisi mallin päätös koodissa (§C2)', () => {
		// Hakusana-parametri estäisi mallia näkemästä ne joita se ei kysynyt.
		expect(() => v.parse(perheHaeHenkilot.input!, { haku: 'jotain' })).not.toThrow();
		const data = v.parse(perheHaeHenkilot.input!, {}) as Record<string, unknown>;
		expect(Object.keys(data)).toEqual([]);
	});

	it('on kiinni juliste-agentissa, ei pelkkä tiedosto (kuollut tooli -tarkistus)', async () => {
		const lahde = await import('node:fs').then((fs) =>
			fs.readFileSync(new URL('../src/agents/poimi-juliste.ts', import.meta.url), 'utf8'),
		);
		expect(lahde).toContain('useTool(perheHaeHenkilot)');
	});

	it('poistettu henkilö ei näy mallille', async () => {
		const db = kylvetty();
		const kohde = lapsi(db);
		const { poistaHenkilo } = await import('../src/perhe.ts');
		poistaHenkilo(db, kohde.id);
		const { output } = await aja();
		expect(output.henkilot.map((h) => h.nimi)).not.toContain(kohde.nimi);
	});
});
