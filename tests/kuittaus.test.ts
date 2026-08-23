import { describe, expect, it } from 'vitest';
import { avaaKanta } from '../src/kanta.ts';
import { luoJono, type AjoYhteenveto } from '../src/ajojono.ts';
import { haeAjonEhdotukset, haeAvoimet, haeEhdotus, luoEhdotukset, type JulisteRivi } from '../src/ehdotukset.ts';
import { hylkaaEhdotus, kuittaaEhdotus } from '../src/kuittaus.ts';
import { haeVientiin, teeIcs } from '../src/ics.ts';
import { haeLahitapahtumat } from '../src/tapahtumat.ts';
import type { Kanava } from '../src/kanava.ts';

function kanta() {
	return avaaKanta(':memory:');
}

const VIITE = new Date('2026-06-01T12:00:00');
const KUVA = { polku: 'kuvat/abc123.jpg', sha256: 'abc123', tavuja: 4096 };

function rivi(yli: Partial<JulisteRivi> = {}): JulisteRivi {
	return {
		otsikko: 'Kesäteatteri',
		alku: '2026-06-12T19:00',
		loppu: '2026-06-12T20:15',
		paikka: 'Kesäpuisto',
		kokopaiva: false,
		toistuu: null,
		viikonpaiva: null,
		ensimmainen_kerta: null,
		toisto_loppu: null,
		henkilo: null,
		...yli,
	} as JulisteRivi;
}

function ehdotus(db: ReturnType<typeof kanta>, yli: Partial<JulisteRivi> = {}) {
	return luoEhdotukset(db, [rivi(yli)], { kuva: KUVA })[0];
}

describe('§V37: kuittaamaton ehdotus ei vuoda kalenteriin', () => {
	it('ei näy ICS-viennissä eikä tapahtumamuistissa ennen kuittausta — kuittauksen jälkeen näkyy', () => {
		const db = kanta();
		const e = ehdotus(db);

		// Ennen kuittausta: ehdotus on kannassa, kalenteri on tyhjä. Tämä on se todiste jonka
		// takia ehdotus sai oman taulunsa eikä `tapahtumat.tila`-saraketta — vuoto vaatisi
		// kyselyn joka lukee `ehdotukset`ia, ei unohtunutta suodatinta.
		expect(haeAvoimet(db)).toHaveLength(1);
		expect(haeVientiin(db)).toHaveLength(0);
		expect(haeLahitapahtumat(db, { viite: VIITE })).toHaveLength(0);
		expect(teeIcs(haeVientiin(db))).not.toContain('Kesäteatteri');

		const tulos = kuittaaEhdotus(db, e.id, {}, VIITE);
		expect(tulos.ok).toBe(true);

		expect(haeVientiin(db)).toHaveLength(1);
		expect(haeLahitapahtumat(db, { viite: VIITE }).map((t) => t.otsikko)).toEqual(['Kesäteatteri']);
		expect(teeIcs(haeVientiin(db))).toContain('Kesäteatteri');
		db.close();
	});

	it('hylätty ehdotus ei päädy kalenteriin', () => {
		const db = kanta();
		const e = ehdotus(db);
		hylkaaEhdotus(db, e.id);
		expect(haeVientiin(db)).toHaveLength(0);
		expect(haeLahitapahtumat(db, { viite: VIITE })).toHaveLength(0);
		db.close();
	});
});

describe('kuittaus', () => {
	it('luo täsmälleen yhden tapahtuman ja sitoo sen ehdotukseen', () => {
		const db = kanta();
		const e = ehdotus(db);

		const tulos = kuittaaEhdotus(db, e.id, {}, VIITE);
		if (!tulos.ok) throw new Error(tulos.syy);

		expect(db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get()).toEqual({ n: 1 });
		expect(tulos.tapahtuma.otsikko).toBe('Kesäteatteri');
		expect(tulos.tapahtuma.laji).toBe('ajallinen');
		expect(tulos.tapahtuma.alku).toBe('2026-06-12T19:00');
		expect(tulos.ehdotus.tila).toBe('kuitattu');
		expect(tulos.ehdotus.tapahtumaId).toBe(tulos.tapahtuma.id);
		db.close();
	});

	it('kokopaiva pudottaa kellonajan: laji on koko_paiva eikä ajallinen', () => {
		const db = kanta();
		const e = ehdotus(db, { kokopaiva: true, alku: '2026-06-12T00:00', loppu: null });

		const tulos = kuittaaEhdotus(db, e.id, {}, VIITE);
		if (!tulos.ok) throw new Error(tulos.syy);
		expect(tulos.tapahtuma.alku).toBe('2026-06-12');
		expect(tulos.tapahtuma.laji).toBe('koko_paiva');
		db.close();
	});

	it('monipäiväinen jakso säilyy monipäiväisenä', () => {
		const db = kanta();
		const e = ehdotus(db, { kokopaiva: true, alku: '2026-06-12', loppu: '2026-06-14' });

		const tulos = kuittaaEhdotus(db, e.id, {}, VIITE);
		if (!tulos.ok) throw new Error(tulos.syy);
		expect(tulos.tapahtuma.laji).toBe('monipaivainen');
		expect(tulos.tapahtuma.loppu).toBe('2026-06-14');
		db.close();
	});

	it('toistuvan sarjan alku luetaan ensimmainen_kerta-kentästä kun alku puuttuu', () => {
		const db = kanta();
		const e = ehdotus(db, {
			otsikko: 'Tanssitunti',
			alku: null,
			loppu: null,
			toistuu: 'viikoittain',
			viikonpaiva: 'maanantai',
			ensimmainen_kerta: '2026-06-15T17:00',
		});

		const tulos = kuittaaEhdotus(
			db,
			e.id,
			{ toisto: { saanto: { taajuus: 'WEEKLY', viikonpaivat: ['MO'] }, loppuehto: { laji: 'pvm', pvm: '2026-12-14' } } },
			VIITE,
		);
		if (!tulos.ok) throw new Error(tulos.syy);
		expect(tulos.tapahtuma.alku).toBe('2026-06-15T17:00');
		expect(haeVientiin(db)[0].toisto).toContain('FREQ=WEEKLY');
		expect(haeVientiin(db)[0].toisto).toContain('UNTIL=');
		db.close();
	});

	it('mallin henkilö päätyy tapahtumalle', () => {
		const db = kanta();
		db.prepare("INSERT INTO henkilot (nimi, rooli) VALUES ('Aatos', 'lapsi')").run();
		const e = ehdotus(db, { henkilo: 'Aatos' });

		const tulos = kuittaaEhdotus(db, e.id, {}, VIITE);
		if (!tulos.ok) throw new Error(tulos.syy);
		expect(tulos.tapahtuma.henkilot).toEqual(['Aatos']);
		db.close();
	});

	it('ihminen voi lisätä henkilön jonka malli jätti tyhjäksi (§B69)', () => {
		const db = kanta();
		db.prepare("INSERT INTO henkilot (nimi, rooli) VALUES ('Nelli', 'lapsi')").run();
		// Alilinkitys: saate nimesi henkilön mutta kenttä jäi tyhjäksi 16/62 tapahtumassa.
		// Kuittaus ei saa lukita mallin valintaan.
		const e = ehdotus(db, { henkilo: null });

		const tulos = kuittaaEhdotus(db, e.id, { henkilot: ['Nelli'] }, VIITE);
		if (!tulos.ok) throw new Error(tulos.syy);
		expect(tulos.tapahtuma.henkilot).toEqual(['Nelli']);
		db.close();
	});

	it('ihmisen korjaus voittaa mallin lukeman ajan ja otsikon', () => {
		const db = kanta();
		const e = ehdotus(db, { kokopaiva: true, alku: '2026-06-12' });

		const tulos = kuittaaEhdotus(
			db,
			e.id,
			{ otsikko: 'Kesäteatteri: ensi-ilta', alku: '2026-06-12T19:00', loppu: '2026-06-12T20:15' },
			VIITE,
		);
		if (!tulos.ok) throw new Error(tulos.syy);
		expect(tulos.tapahtuma.otsikko).toBe('Kesäteatteri: ensi-ilta');
		expect(tulos.tapahtuma.laji).toBe('ajallinen');
		db.close();
	});

	it('puuttuva alkuaika on kysymys eikä arvaus (§C7)', () => {
		const db = kanta();
		const e = ehdotus(db, { alku: null, loppu: null, ensimmainen_kerta: null });

		const tulos = kuittaaEhdotus(db, e.id, {}, VIITE);
		expect(tulos).toEqual({ ok: false, syy: expect.stringContaining('alkuaika') });
		// Mitään ei kirjoitettu, ehdotus jäi avoimeksi ihmisen ratkaistavaksi.
		expect(db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
		expect(haeEhdotus(db, e.id)!.tila).toBe('avoin');
		db.close();
	});

	it('toistuvaa ei kuitata ilman toistosääntöä ja loppuehtoa (§V40)', () => {
		const db = kanta();
		const e = ehdotus(db, { toistuu: 'joka maanantai', toisto_loppu: null });

		const tulos = kuittaaEhdotus(db, e.id, {}, VIITE);
		expect(tulos.ok).toBe(false);
		if (tulos.ok) throw new Error('piti hylätä');
		expect(tulos.syy).toContain('toistosääntö');
		expect(db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
		expect(haeEhdotus(db, e.id)!.tila).toBe('avoin');
		db.close();
	});

	it('portin hylkäys palautuu syynä eikä jätä puolikasta riviä', () => {
		const db = kanta();
		const e = ehdotus(db, { otsikko: 'Kesäteatteri', alku: '2026-06-12T19:00', loppu: '2026-06-12T18:00' });

		const tulos = kuittaaEhdotus(db, e.id, {}, VIITE);
		expect(tulos.ok).toBe(false);
		expect(db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
		expect(haeEhdotus(db, e.id)!.tila).toBe('avoin');
		db.close();
	});

	it('samaa ehdotusta ei kuitata kahdesti', () => {
		const db = kanta();
		const e = ehdotus(db);
		kuittaaEhdotus(db, e.id, {}, VIITE);
		expect(() => kuittaaEhdotus(db, e.id, {}, VIITE)).toThrow(/jo kuitattu/);
		expect(db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get()).toEqual({ n: 1 });
		db.close();
	});

	it('hylättyä ei voi kuitata jälkikäteen', () => {
		const db = kanta();
		const e = ehdotus(db);
		hylkaaEhdotus(db, e.id);
		expect(() => kuittaaEhdotus(db, e.id, {}, VIITE)).toThrow(/jo hylatty/);
		db.close();
	});

	it('§B52: jakson jokainen näytös kuitataan erikseen', () => {
		const db = kanta();
		const naytokset = ['2026-06-12T19:00', '2026-06-13T19:00', '2026-06-14T15:00'].map((alku) =>
			rivi({ alku, loppu: null }),
		);
		const luodut = luoEhdotukset(db, naytokset, { kuva: KUVA });

		// Ihminen menee yhteen näytökseen: yksi kuittaus, yksi tapahtuma, kaksi jää avoimeksi.
		const tulos = kuittaaEhdotus(db, luodut[1].id, {}, VIITE);
		if (!tulos.ok) throw new Error(tulos.syy);
		expect(db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get()).toEqual({ n: 1 });
		expect(haeVientiin(db)[0].alku).toBe('2026-06-13T19:00');
		expect(haeAvoimet(db)).toHaveLength(2);
		db.close();
	});
});

describe('hylkäys', () => {
	it('säilyttää sen mitä malli luki eikä kirjoita kalenteriin', () => {
		const db = kanta();
		const e = luoEhdotukset(db, [rivi({ otsikko: 'Väärin luettu', paikka: 'Kesäpuisto' })], {
			kuva: KUVA,
			kysymykset: ['Minä vuonna?'],
		})[0];

		const hylatty = hylkaaEhdotus(db, e.id);
		expect(hylatty.tila).toBe('hylatty');
		expect(hylatty.tapahtumaId).toBeNull();

		// Korjausmuisti: rivi, kysymykset ja kuvaviite ovat yhä luettavissa.
		const yha = haeEhdotus(db, e.id)!;
		expect(yha.otsikko).toBe('Väärin luettu');
		expect(yha.paikka).toBe('Kesäpuisto');
		expect(yha.kysymykset).toEqual(['Minä vuonna?']);
		expect(yha.kuva).toEqual(KUVA);
		expect(db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get()).toEqual({ n: 0 });
		db.close();
	});
});

describe('kuva-ajon tulos kirjautuu ehdotuksiksi', () => {
	const TYHJA: AjoYhteenveto = { ok: true, teksti: 'ok', luodut: [], siirretyt: [], kestoMs: 1 };

	function stubKanava(): Kanava {
		return {
			nimi: 'testi',
			async kysy() {
				return { vastattiin: false as const };
			},
			async kerro() {},
		} as unknown as Kanava;
	}

	it('jono tallettaa mallin rivit ehdotuksiksi eikä tapahtumiksi', async () => {
		const db = kanta();
		const jono = luoJono({
			db,
			aja: async () => TYHJA,
			ajaKuva: async () => ({
				...TYHJA,
				luokka: 'tapahtumia' as const,
				teksti: '2 tapahtumaa',
				ehdotukset: [rivi(), rivi({ otsikko: 'Toinen näytös', alku: '2026-06-13T19:00' })],
				kysymykset: ['Minä vuonna?'],
				kutsuId: null,
			}),
			kanava: stubKanava(),
		});
		const ajo = jono.lisaaKuva('Kuva: juliste.jpg (abc123…)', KUVA);
		await jono.tyhjenee();

		const ehdotukset = haeAjonEhdotukset(db, ajo.id);
		expect(ehdotukset.map((e) => e.otsikko)).toEqual(['Kesäteatteri', 'Toinen näytös']);
		expect(ehdotukset[0].kuva).toEqual(KUVA);
		expect(ehdotukset[0].kysymykset).toEqual(['Minä vuonna?']);
		expect(ehdotukset[0].tila).toBe('avoin');
		// §V37: kalenteri on yhä tyhjä.
		expect(haeVientiin(db)).toHaveLength(0);
		db.close();
	});

	it('tyhjä ja virhe eivät synnytä ehdotuksia', async () => {
		const db = kanta();
		const jono = luoJono({
			db,
			aja: async () => TYHJA,
			ajaKuva: async () => ({ ...TYHJA, ok: false, luokka: 'tyhja' as const, ehdotukset: [] }),
			kanava: stubKanava(),
		});
		jono.lisaaKuva('Kuva: maisema.jpg (def456…)', { polku: 'kuvat/def.jpg', sha256: 'def456', tavuja: 9 });
		await jono.tyhjenee();

		expect(haeAvoimet(db)).toHaveLength(0);
		db.close();
	});

	it('tekstiajo ei kirjaa ehdotuksia', async () => {
		const db = kanta();
		const jono = luoJono({ db, aja: async () => TYHJA, kanava: stubKanava() });
		jono.lisaa('Nellillä neuvola 9.9 klo 8.15');
		await jono.tyhjenee();
		expect(haeAvoimet(db)).toHaveLength(0);
		db.close();
	});
});
