import { afterEach, describe, expect, it } from 'vitest';
import * as v from 'valibot';
import { avaaKanta } from '../src/kanta.ts';
import { asetaKanta, merkitseVastattuKysymys } from '../src/konteksti.ts';
import { haePerhe, kylvaPerhe, lisaaNimimuoto, lisaaPiirre, henkilotNimimuodolla, henkilotPiirteella } from '../src/perhe.ts';
import { perheLisaaNimimuoto, perheLisaaPiirre } from '../src/tools/perhe.ts';

afterEach(() => asetaKanta(null));

function kylvetty() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	asetaKanta(db);
	return db;
}

const loki = { info: () => {}, warn: () => {}, error: () => {} };

async function aja(tool: typeof perheLisaaPiirre | typeof perheLisaaNimimuoto, argumentit: unknown) {
	const data = v.parse(tool.input!, argumentit);
	return await tool.run({ data, signal: new AbortController().signal, log: loki, toolCallId: 't' } as never);
}

/** Perhe on dataa: testi lukee nimet kannasta eikä kirjoita niitä tänne (VISION §C7). */
function lapsi(db: ReturnType<typeof avaaKanta>, n = 0) {
	return haePerhe(db).henkilot.filter((h) => h.rooli === 'lapsi')[n];
}

describe('lisaaPiirre', () => {
	it('lisää piirteen ja haePerhe näkee sen heti', () => {
		const db = kylvetty();
		const kohde = lapsi(db);
		const tulos = lisaaPiirre(db, kohde.nimi, 'harrastus', 'Sirkuskoulu');

		expect(tulos.lisattiin).toBe(true);
		const nyt = haePerhe(db).henkilot.find((h) => h.id === kohde.id)!;
		expect(nyt.piirteet).toContainEqual({ laji: 'harrastus', arvo: 'Sirkuskoulu' });
	});

	it('on idempotentti: sama tarkennus kahdesti = yksi rivi', () => {
		const db = kylvetty();
		const kohde = lapsi(db);
		expect(lisaaPiirre(db, kohde.nimi, 'harrastus', 'Sirkuskoulu').lisattiin).toBe(true);
		expect(lisaaPiirre(db, kohde.nimi, 'harrastus', 'sirkuskoulu').lisattiin).toBe(false);

		const rivit = haePerhe(db).henkilot.find((h) => h.id === kohde.id)!.piirteet;
		expect(rivit.filter((p) => p.laji === 'harrastus' && /sirkus/i.test(p.arvo))).toHaveLength(1);
	});

	it('merkitään lahde=tarkennus, ei koskaan siemen (§V9)', () => {
		const db = kylvetty();
		lisaaPiirre(db, lapsi(db).nimi, 'harrastus', 'Sirkuskoulu');
		const rivi = db
			.prepare("SELECT lahde FROM henkilo_piirteet WHERE arvo = 'Sirkuskoulu'")
			.get() as { lahde: string };
		expect(rivi.lahde).toBe('tarkennus');
	});

	it('siemenen uudelleenajo ei pyyhi mallin lisäämää tietoa', () => {
		const db = kylvetty();
		const kohde = lapsi(db);
		lisaaPiirre(db, kohde.nimi, 'harrastus', 'Sirkuskoulu');

		kylvaPerhe(db); // sama siemen uudestaan

		const nyt = haePerhe(db).henkilot.find((h) => h.id === kohde.id)!;
		expect(nyt.piirteet).toContainEqual({ laji: 'harrastus', arvo: 'Sirkuskoulu' });
		expect(
			(db.prepare("SELECT lahde FROM henkilo_piirteet WHERE arvo = 'Sirkuskoulu'").get() as { lahde: string })
				.lahde,
		).toBe('tarkennus');
	});

	it('uusi piirre ei korvaa vanhaa — piirre rajaa, ei tunnista', () => {
		const db = kylvetty();
		const kohde = lapsi(db);
		lisaaPiirre(db, kohde.nimi, 'harrastus', 'Sirkuskoulu');
		lisaaPiirre(db, kohde.nimi, 'harrastus', 'Uinti');
		const nyt = haePerhe(db).henkilot.find((h) => h.id === kohde.id)!;
		expect(nyt.piirteet.filter((p) => p.laji === 'harrastus')).toHaveLength(2);
	});

	it('lisätty piirre osuu piirrehakuun samalla normalisoinnilla', () => {
		const db = kylvetty();
		lisaaPiirre(db, lapsi(db).nimi, 'ryhma', 'Auringonkukat');
		expect(henkilotPiirteella(db, 'auringonkukat').map((h) => h.nimi)).toEqual([lapsi(db).nimi]);
	});

	it('portti estää mahdottoman: tuntematon henkilö ja tuntematon laji', () => {
		const db = kylvetty();
		expect(() => lisaaPiirre(db, 'Kekkonen', 'harrastus', 'Hiihto')).toThrow(/ei ole henkilöä/);
		expect(() => lisaaPiirre(db, lapsi(db).nimi, 'lemmikki' as never, 'kissa')).toThrow(/Tuntematon piirrelaji/);
	});
});

describe('lisaaNimimuoto', () => {
	it('lisää nimimuodon ja nimihaku osuu siihen heti', () => {
		const db = kylvetty();
		const kohde = lapsi(db);
		expect(lisaaNimimuoto(db, kohde.nimi, 'Nappula').lisattiin).toBe(true);
		expect(henkilotNimimuodolla(db, 'nappula').map((h) => h.id)).toEqual([kohde.id]);
	});

	it('on idempotentti', () => {
		const db = kylvetty();
		const kohde = lapsi(db);
		expect(lisaaNimimuoto(db, kohde.nimi, 'Nappula').lisattiin).toBe(true);
		expect(lisaaNimimuoto(db, kohde.nimi, 'nappula').lisattiin).toBe(false);
	});

	it('sama nimimuoto ei voi kuulua kahdelle (§R13)', () => {
		const db = kylvetty();
		lisaaNimimuoto(db, lapsi(db, 0).nimi, 'Nappula');
		expect(() => lisaaNimimuoto(db, lapsi(db, 1).nimi, 'Nappula')).toThrow(/on jo henkilöllä/);
	});

	it('mallin lisäämä nimimuoto merkitään tarkennukseksi, ei siemeneksi (§V9, T18)', () => {
		const db = kylvetty();
		lisaaNimimuoto(db, lapsi(db).nimi, 'Nappula');
		expect(
			db.prepare("SELECT lahde FROM henkilo_aliakset WHERE alias_norm = 'nappula'").get(),
		).toEqual({ lahde: 'tarkennus' });
	});

	it('mallin ja siemenen nimimuodot erottuvat toisistaan', () => {
		const db = kylvetty();
		lisaaNimimuoto(db, lapsi(db).nimi, 'Nappula');
		const lahteet = db
			.prepare('SELECT lahde, count(*) AS n FROM henkilo_aliakset GROUP BY lahde ORDER BY lahde')
			.all() as { lahde: string; n: number }[];
		// Siemenessä ei ole aliaksia (§C3: ei taivutustauluja ennen mittausta), joten mallin
		// lisäämä rivi on ainoa — mutta lähde on silti kirjattu eikä pääteltävissä olemattomuudesta.
		expect(lahteet).toEqual([{ lahde: 'tarkennus', n: 1 }]);
		expect(
			db.prepare("SELECT count(*) AS n FROM henkilo_aliakset WHERE lahde = 'siemen'").get(),
		).toEqual({ n: 0 });
	});

	it('siemenen uudelleenajo ei muuta jo kirjattua lähdettä', () => {
		const db = kylvetty();
		const kohde = lapsi(db);
		lisaaNimimuoto(db, kohde.nimi, 'Nappula');

		kylvaPerhe(db); // sama siemen uudestaan

		expect(
			db.prepare("SELECT lahde FROM henkilo_aliakset WHERE alias_norm = 'nappula'").get(),
		).toEqual({ lahde: 'tarkennus' });
		expect(henkilotNimimuodolla(db, 'Nappula').map((h) => h.id)).toEqual([kohde.id]);
	});

	it('korjaus erottuu tarkennuksesta', () => {
		const db = kylvetty();
		lisaaNimimuoto(db, lapsi(db).nimi, 'Nappula', 'lempinimi', 'korjaus');
		expect(
			db.prepare("SELECT lahde FROM henkilo_aliakset WHERE alias_norm = 'nappula'").get(),
		).toEqual({ lahde: 'korjaus' });
	});

	it('viittaus aiemmin lisätyllä lempinimellä toimii', () => {
		const db = kylvetty();
		const kohde = lapsi(db);
		lisaaNimimuoto(db, kohde.nimi, 'Nappula');
		expect(lisaaPiirre(db, 'Nappula', 'harrastus', 'Uinti').henkiloId).toBe(kohde.id);
	});
});

describe('toolikerros', () => {
	// §B21: idempotentin kirjoituksen toinen kutsu palautti ennen paljaan `lisattiin: false`n, ja
	// malli luki sen epäonnistumiseksi → 55 identtistä uusintakutsua. Tila on siksi nimetty arvo,
	// ja `seuraavaksi` sanoo ääneen että työ on tehty. Testi vartioi juuri sitä: toinen kutsu ei
	// saa näyttää mallille epäonnistumiselta.
	it('perhe_lisaa_piirre raportoi idempotenssin nimettynä tilana, ei falsena', async () => {
		const db = kylvetty();
		const nimi = lapsi(db).nimi;
		const eka = (await aja(perheLisaaPiirre, { henkilo: nimi, laji: 'ryhma', arvo: 'kuuset2' })).output;
		expect(eka.tila).toBe('lisatty');
		expect(eka.nimi).toBe(nimi);
		const toka = (await aja(perheLisaaPiirre, { henkilo: nimi, laji: 'ryhma', arvo: 'kuuset2' })).output;
		expect(toka.tila).toBe('oli-jo-tallessa');
		expect(toka.seuraavaksi).toMatch(/älä kutsu tätä työkalua uudestaan/i);
		expect(JSON.stringify(toka)).not.toMatch(/false/);
	});

	it('perhe_lisaa_nimimuoto kirjoittaa aliaksen tarkennuksena', async () => {
		const db = kylvetty();
		const nimi = lapsi(db).nimi;
		// Nimimuoto on identiteettitietoa: se saa tulla vain ihmiseltä (§B21). Testi avaa polun
		// samalla merkinnällä jonka `kysy_ihmiselta` tekee saatuaan vastauksen.
		merkitseVastattuKysymys();
		expect((await aja(perheLisaaNimimuoto, { henkilo: nimi, muoto: 'Nappula' })).output).toMatchObject({
			tila: 'lisatty',
			nimi,
		});
		expect(henkilotNimimuodolla(db, 'Nappula').map((h) => h.nimi)).toEqual([nimi]);
		// Toolin kautta tullut rivi on mallin kirjoittamaa perhetietoa (§V9).
		expect(
			db.prepare("SELECT lahde FROM henkilo_aliakset WHERE alias_norm = 'nappula'").get(),
		).toEqual({ lahde: 'tarkennus' });
	});

	// §B21: kolmas identtinen kutsu ei voi muuttaa mitään, joten sen salliminen tarkoittaa vain
	// ettei ajo pääty. Portti on kapea tarkoituksella — se ei arvostele sitä oliko nimimuoto
	// mielestämme järkevä (§C3), vain sen ettei sama hyödytön kutsu toistu loputtomiin.
	// Hylkäys **heitetään**, ei palauteta tuloksena: mitattu 2026-08-19 että normaalina
	// toolivastauksena palautettu hylkäys laukesi 258 kertaa yhdessä ajossa ilman että malli
	// lopetti. Kirjoitussuoja ja lopetussuoja ovat eri asioita, ja tämä testi vartioi
	// jälkimmäistä — jos hylkäys palaa `output`iksi, se ei enää pysäytä mitään.
	it('kolmas identtinen kutsu heittää, kaksi ensimmäistä onnistuu', async () => {
		const db = kylvetty();
		const nimi = lapsi(db).nimi;
		const argumentit = { henkilo: nimi, laji: 'ryhma' as const, arvo: 'toistotesti' };
		expect((await aja(perheLisaaPiirre, argumentit)).output.tila).toBe('lisatty');
		expect((await aja(perheLisaaPiirre, argumentit)).output.tila).toBe('oli-jo-tallessa');
		await expect(aja(perheLisaaPiirre, argumentit)).rejects.toThrow(/on suljettu tältä ajolta/i);
	});

	// Portin on oltava ajonlaajuinen, ei prosessinlaajuinen: seuraava viesti alkaa puhtaalta
	// pöydältä, muuten aiempi ajo estäisi kelvollisen kirjoituksen seuraavassa.
	it('toistolaskuri nollautuu kun ajon kanta vaihtuu', async () => {
		const db = kylvetty();
		const nimi = lapsi(db).nimi;
		const argumentit = { henkilo: nimi, laji: 'ryhma' as const, arvo: 'nollaustesti' };
		await aja(perheLisaaPiirre, argumentit);
		await aja(perheLisaaPiirre, argumentit);
		await expect(aja(perheLisaaPiirre, argumentit)).rejects.toThrow(/on suljettu tältä ajolta/i);
		asetaKanta(db);
		expect((await aja(perheLisaaPiirre, argumentit)).output.tila).toBe('oli-jo-tallessa');
	});

	// §B21: identiteettitieto saa tulla vain ihmiseltä. Ilman vastattua kysymystä malli keksi
	// nimimuotoja äänneasusta ja kirjoitti ne pysyvästi perhetietoon. Ehto ei arvostele
	// nimimuodon sisältöä (§C3) vaan vaatii että silmukka on kuljettu — sama kuvio kuin §V13.
	it('nimimuotoa ei kirjoiteta ilman ihmiseltä saatua vastausta', async () => {
		const db = kylvetty();
		const nimi = lapsi(db).nimi;
		await expect(aja(perheLisaaNimimuoto, { henkilo: nimi, muoto: 'Wilperi' })).rejects.toThrow(
			/Et ole kysynyt ihmiseltä/i,
		);
		expect(henkilotNimimuodolla(db, 'Wilperi')).toEqual([]);
		merkitseVastattuKysymys();
		expect((await aja(perheLisaaNimimuoto, { henkilo: nimi, muoto: 'Wilperi' })).output.tila).toBe('lisatty');
	});

	// Piirre ei ole identiteettitietoa: se rajaa ehdokasjoukkoa (§R13) eikä väitä että sana
	// tarkoittaa henkilöä, joten se ei tarvitse vastattua kysymystä.
	it('piirteen saa kirjoittaa ilman kysymystä', async () => {
		const db = kylvetty();
		const nimi = lapsi(db).nimi;
		expect((await aja(perheLisaaPiirre, { henkilo: nimi, laji: 'harrastus', arvo: 'Sirkus' })).output.tila).toBe(
			'lisatty',
		);
	});

	it('tuntematon henkilö näkyy mallille virheenä, ei valeonnistumisena', async () => {
		kylvetty();
		await expect(aja(perheLisaaPiirre, { henkilo: 'Kekkonen', laji: 'koulu', arvo: 'X' })).rejects.toThrow(
			/ei ole henkilöä/,
		);
	});

	it('input-skeema hylkää tuntemattoman lajin ennen kuin run ajetaan', () => {
		expect(() => v.parse(perheLisaaPiirre.input!, { henkilo: 'X', laji: 'lemmikki', arvo: 'kissa' })).toThrow();
	});
});
