// T35: perhetiedon kirjoitusrajapinta käsin muokkaukselle.
//
// Kaksi asiaa joita nämä testit vartioivat: (1) ihminen ja malli kirjoittavat samaan tauluun
// saman validoinnin läpi ja erottuvat vain `kirjaaja`sta (§C1, §C6), (2) poisto ei muuta
// menneitä tapahtumia takautuvasti.
import { describe, expect, it } from 'vitest';
import { avaaKanta } from '../src/kanta.ts';
import {
	haePerhe,
	haePerheHallinta,
	kylvaPerhe,
	lisaaHenkilo,
	lisaaNimimuoto,
	lisaaPaikka,
	lisaaPaikkaAlias,
	lisaaPiirre,
	muokkaaHenkilo,
	muokkaaPaikka,
	poistaHenkilo,
	poistaNimimuoto,
	poistaPaikka,
	poistaPaikkaAlias,
	poistaPiirre,
} from '../src/perhe.ts';

function kanta() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	return db;
}

/** Tapahtuma joka viittaa henkilöön ja paikkaan — poistotestien todistuskappale. */
function tapahtuma(db: ReturnType<typeof avaaKanta>, henkiloId: number, paikkaId: number) {
	const id = Number(
		db
			.prepare(
				"INSERT INTO tapahtumat (otsikko, laji, alku, paikka_id) VALUES ('Neuvola', 'ajallinen', '2026-09-16T09:00', ?)",
			)
			.run(paikkaId).lastInsertRowid,
	);
	db.prepare('INSERT INTO tapahtuma_henkilot (tapahtuma_id, henkilo_id) VALUES (?, ?)').run(
		id,
		henkiloId,
	);
	return id;
}

describe('henkilö', () => {
	it('lisäys on idempotentti ja merkitsee kirjaajan', () => {
		const db = kanta();
		const a = lisaaHenkilo(db, 'Aino', 'lapsi');
		const b = lisaaHenkilo(db, 'Aino', 'lapsi');
		expect(a.lisattiin).toBe(true);
		expect(b.lisattiin).toBe(false);
		expect(b.henkiloId).toBe(a.henkiloId);

		const rivi = haePerheHallinta(db).henkilot.find((h) => h.id === a.henkiloId)!;
		expect(rivi.kirjaaja).toBe('kasin');
		// siemenen kirjoittamat rivit erottuvat yhä
		expect(haePerheHallinta(db).henkilot.filter((h) => h.kirjaaja === 'siemen').length).toBe(4);
		db.close();
	});

	it('tyhjä nimi torjutaan, muu ei', () => {
		const db = kanta();
		expect(() => lisaaHenkilo(db, '   ', 'lapsi')).toThrow(/tyhjä/);
		expect(lisaaHenkilo(db, 'Ö', 'aikuinen').lisattiin).toBe(true);
		db.close();
	});

	it('muokkaus ei salli kahta samannimistä', () => {
		const db = kanta();
		const aino = lisaaHenkilo(db, 'Aino', 'lapsi').henkiloId;
		muokkaaHenkilo(db, aino, { nimi: 'Aino Maria', rooli: 'aikuinen' });
		const rivi = haePerheHallinta(db).henkilot.find((h) => h.id === aino)!;
		expect(rivi.nimi).toBe('Aino Maria');
		expect(rivi.rooli).toBe('aikuinen');

		const toinen = lisaaHenkilo(db, 'Aatos', 'lapsi').henkiloId;
		expect(() => muokkaaHenkilo(db, toinen, { nimi: 'Aino Maria' })).toThrow(/jo toisella/);
		db.close();
	});

	it('viittaus olemattomaan henkilöön heittää', () => {
		const db = kanta();
		expect(() => muokkaaHenkilo(db, 9999, { rooli: 'lapsi' })).toThrow(/ei ole/);
		expect(() => poistaHenkilo(db, 9999)).toThrow(/ei ole/);
		db.close();
	});

	it('poisto jättää tapahtumat ehjiksi ja piilottaa henkilön mallilta', () => {
		const db = kanta();
		const aino = lisaaHenkilo(db, 'Aino', 'lapsi').henkiloId;
		const paikka = lisaaPaikka(db, 'Neuvola').paikkaId;
		const tapId = tapahtuma(db, aino, paikka);

		const tulos = poistaHenkilo(db, aino);
		expect(tulos.tapahtumia).toBe(1);

		// tapahtuma ja sen henkilölinkki ovat yhä olemassa
		expect(db.prepare('SELECT COUNT(*) c FROM tapahtumat WHERE id = ?').get(tapId)!.c).toBe(1);
		expect(
			db.prepare('SELECT COUNT(*) c FROM tapahtuma_henkilot WHERE henkilo_id = ?').get(aino)!.c,
		).toBe(1);
		// mutta mallille tarjoiltavassa perheessä häntä ei enää ole
		expect(haePerhe(db).henkilot.map((h) => h.nimi)).not.toContain('Aino');
		// ihminen näkee poistetun hallintanäkymässä
		expect(haePerheHallinta(db).henkilot.find((h) => h.id === aino)!.aktiivinen).toBe(false);
		db.close();
	});

	it('poistetun nimen lisäys herättää saman rivin', () => {
		const db = kanta();
		const aino = lisaaHenkilo(db, 'Aino', 'lapsi').henkiloId;
		poistaHenkilo(db, aino);
		const uusi = lisaaHenkilo(db, 'Aino', 'lapsi');
		expect(uusi.henkiloId).toBe(aino);
		expect(haePerhe(db).henkilot.map((h) => h.nimi)).toContain('Aino');
		db.close();
	});
});

describe('nimimuoto ja piirre', () => {
	it('sama alias kahdesti samalle henkilölle on yksi rivi, ei virhe', () => {
		const db = kanta();
		const eka = lisaaNimimuoto(db, 'Nelli', 'Nelli', 'lempinimi', 'tarkennus', 'kasin');
		const toka = lisaaNimimuoto(db, 'Nelli', 'Nelli', 'lempinimi', 'tarkennus', 'kasin');
		expect(eka.lisattiin).toBe(true);
		expect(toka.lisattiin).toBe(false);
		const rivit = haePerheHallinta(db).henkilot.find((h) => h.nimi === 'Nelli')!.aliakset;
		expect(rivit.filter((a) => a.alias === 'Nelli').length).toBe(1);
		db.close();
	});

	it('sama alias toisella henkilöllä torjutaan riippumatta kirjaajasta', () => {
		const db = kanta();
		lisaaNimimuoto(db, 'Nelli', 'Nelli', 'lempinimi', 'tarkennus', 'kasin');
		// malli yrittää samaa toiselle: sama portti, sama virhe
		expect(() => lisaaNimimuoto(db, 'Aatos', 'Nelli', 'lempinimi', 'tarkennus', 'agentti')).toThrow(
			/jo henkilöllä/,
		);
		db.close();
	});

	it('ihmisen kirjoittama alias menee sellaisenaan — koodi ei taivuta eikä normalisoi', () => {
		const db = kanta();
		lisaaNimimuoto(db, 'Nelli', '  Nellillä  ', 'taivutus', 'tarkennus', 'kasin');
		const alias = haePerheHallinta(db)
			.henkilot.find((h) => h.nimi === 'Nelli')!
			.aliakset.find((a) => a.alias.includes('Nellil'))!;
		expect(alias.alias).toBe('Nellillä'); // vain reunavälit siistitty, muoto ennallaan
		expect(alias.kirjaaja).toBe('kasin');
		db.close();
	});

	it('kirjaaja erottaa ihmisen ja mallin saman lähteen sisällä', () => {
		const db = kanta();
		lisaaPiirre(db, 'Nelli', 'harrastus', 'Sirkus', 'korjaus', 'kasin');
		lisaaPiirre(db, 'Aatos', 'harrastus', 'Sirkus', 'korjaus', 'agentti');
		const rivit = haePerheHallinta(db).henkilot.flatMap((h) =>
			h.piirteet.filter((p) => p.arvo === 'Sirkus'),
		);
		expect(rivit.map((r) => `${r.lahde}/${r.kirjaaja}`).sort()).toEqual([
			'korjaus/agentti',
			'korjaus/kasin',
		]);
		db.close();
	});

	it('mallin toolien oletuskirjaaja on agentti', () => {
		const db = kanta();
		lisaaPiirre(db, 'Nelli', 'harrastus', 'Uinti');
		const p = haePerheHallinta(db)
			.henkilot.find((h) => h.nimi === 'Nelli')!
			.piirteet.find((x) => x.arvo === 'Uinti')!;
		expect(p.kirjaaja).toBe('agentti');
		db.close();
	});

	it('poisto poistaa vain kohderivin', () => {
		const db = kanta();
		lisaaNimimuoto(db, 'Nelli', 'Nelli', 'lempinimi', 'tarkennus', 'kasin');
		lisaaPiirre(db, 'Nelli', 'harrastus', 'Uinti', 'tarkennus', 'kasin');
		const nelli = haePerheHallinta(db).henkilot.find((h) => h.nimi === 'Nelli')!;
		poistaNimimuoto(db, nelli.aliakset.find((a) => a.alias === 'Nelli')!.id);
		poistaPiirre(db, nelli.piirteet.find((p) => p.arvo === 'Uinti')!.id);

		const jalkeen = haePerheHallinta(db).henkilot.find((h) => h.nimi === 'Nelli')!;
		expect(jalkeen.aliakset.map((a) => a.alias)).not.toContain('Nelli');
		expect(jalkeen.piirteet.map((p) => p.arvo)).not.toContain('Uinti');
		// siemenen piirteet koskematta
		expect(jalkeen.piirteet.length).toBeGreaterThan(0);
		expect(() => poistaPiirre(db, 9999)).toThrow(/ei ole/);
		db.close();
	});
});

describe('paikka', () => {
	it('lisäys, muokkaus ja alias kulkevat saman portin läpi', () => {
		const db = kanta();
		// nimi jota siemenessä ei ole: siemenen rivi säilyttäisi kirjaaja='siemen' (ei ylikirjoiteta)
		const p = lisaaPaikka(db, 'Uimahalli', 'puisto');
		expect(lisaaPaikka(db, 'Uimahalli').lisattiin).toBe(false);
		muokkaaPaikka(db, p.paikkaId, { laji: 'leikkipuisto' });
		expect(lisaaPaikkaAlias(db, p.paikkaId, 'uimahallissa').lisattiin).toBe(true);
		expect(lisaaPaikkaAlias(db, p.paikkaId, 'uimahallissa').lisattiin).toBe(false);

		const rivi = haePerheHallinta(db).paikat.find((x) => x.id === p.paikkaId)!;
		expect(rivi.laji).toBe('leikkipuisto');
		expect(rivi.aliakset.map((a) => a.alias)).toContain('uimahallissa');
		expect(rivi.kirjaaja).toBe('kasin');

		expect(() => lisaaPaikkaAlias(db, 9999, 'x')).toThrow(/ei ole/);
		expect(() => lisaaPaikka(db, ' ')).toThrow(/tyhjä/);
		db.close();
	});

	it('sama alias saa kuulua kahdelle paikalle — paikkaosuma on rajaus', () => {
		const db = kanta();
		const a = lisaaPaikka(db, 'Kirjasto A').paikkaId;
		const b = lisaaPaikka(db, 'Kirjasto B').paikkaId;
		expect(lisaaPaikkaAlias(db, a, 'kirjasto').lisattiin).toBe(true);
		expect(lisaaPaikkaAlias(db, b, 'kirjasto').lisattiin).toBe(true);
		db.close();
	});

	it('poisto jättää tapahtuman paikan ennalleen', () => {
		const db = kanta();
		const henkilo = lisaaHenkilo(db, 'Aino', 'lapsi').henkiloId;
		const paikka = lisaaPaikka(db, 'Neuvola').paikkaId;
		const tapId = tapahtuma(db, henkilo, paikka);

		expect(poistaPaikka(db, paikka).tapahtumia).toBe(1);
		expect(db.prepare('SELECT paikka_id FROM tapahtumat WHERE id = ?').get(tapId)!.paikka_id).toBe(
			paikka,
		);
		expect(haePerhe(db).paikat.map((p) => p.nimi)).not.toContain('Neuvola');
		expect(haePerheHallinta(db).paikat.find((p) => p.id === paikka)!.aktiivinen).toBe(false);
		db.close();
	});

	it('paikan aliaksen poisto ei koske paikkaan', () => {
		const db = kanta();
		const p = lisaaPaikka(db, 'Niittypuisto').paikkaId;
		lisaaPaikkaAlias(db, p, 'niittypuistossa');
		const aliasId = haePerheHallinta(db).paikat.find((x) => x.id === p)!.aliakset[0]!.id;
		poistaPaikkaAlias(db, aliasId);
		expect(haePerheHallinta(db).paikat.find((x) => x.id === p)!.aliakset).toEqual([]);
		expect(() => poistaPaikkaAlias(db, aliasId)).toThrow(/ei ole/);
		db.close();
	});
});
