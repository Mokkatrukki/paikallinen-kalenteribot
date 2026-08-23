import { describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { avaaKanta } from '../src/kanta.ts';
import {
	haePerhe,
	henkilotNimimuodolla,
	henkilotPiirteella,
	kylvaPerhe,
	lueSiemen,
	norm,
} from '../src/perhe.ts';

function kylvetty() {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	return db;
}

describe('siemenperhe', () => {
	it('kylvää neljä henkilöä ja on idempotentti', () => {
		const db = avaaKanta(':memory:');
		const eka = kylvaPerhe(db);
		expect(eka.henkilot).toBe(4);

		const toka = kylvaPerhe(db);
		expect(toka).toEqual({ henkilot: 0, aliakset: 0, piirteet: 0, paikat: 0 });

		const perhe = haePerhe(db);
		expect(perhe.henkilot).toHaveLength(4);
		expect(perhe.henkilot.map((h) => h.nimi).sort()).toEqual(['Aatos', 'Eero', 'Nelli', 'Sanna']);
		// piirteitä ei kahdennettu
		for (const h of perhe.henkilot) {
			const avaimet = h.piirteet.map((p) => `${p.laji}:${p.arvo}`);
			expect(new Set(avaimet).size).toBe(avaimet.length);
		}
	});

	it('ei ylikirjoita ihmisen lisäämää tarkennusta', () => {
		const db = kylvetty();
		const id = (db.prepare('SELECT id FROM henkilot WHERE nimi = ?').get('Nelli') as { id: number }).id;
		db.prepare(
			"INSERT INTO henkilo_piirteet (henkilo_id, laji, arvo, arvo_norm, lahde) VALUES (?, 'harrastus', 'uinti', 'uinti', 'tarkennus')",
		).run(id);

		kylvaPerhe(db);

		const nelli = haePerhe(db).henkilot.find((h) => h.nimi === 'Nelli')!;
		expect(nelli.piirteet.map((p) => p.arvo)).toContain('uinti');
	});
});

describe('ehdokastooli haePerhe', () => {
	it('palauttaa koko perheen piirteineen raakana — ei karsintaa', () => {
		const perhe = haePerhe(kylvetty());
		expect(perhe.henkilot).toHaveLength(4);

		const eero = perhe.henkilot.find((h) => h.nimi === 'Eero')!;
		expect(eero.rooli).toBe('lapsi');
		expect(eero.piirteet.map((p) => p.arvo)).toContain('Havukallion koulu');
		// R14: harrastuspaikat ovat piirteitä, eivät otsikkoon leivottuja
		expect(eero.piirteet.filter((p) => p.laji === 'harrastus').map((p) => p.arvo).sort()).toEqual([
			'Lehtomäen koulun kenttä',
			'Niittypuisto',
		]);

		// Sannalla ei ole piirteitä, mutta hän on silti listalla: malli ei voi olla epävarma
		// vaihtoehdosta jota se ei näe (§C4, §V5)
		expect(perhe.henkilot.find((h) => h.nimi === 'Sanna')!.piirteet).toEqual([]);
	});

	it('palauttaa paikat omana listanaan (R14)', () => {
		const perhe = haePerhe(kylvetty());
		expect(perhe.paikat.map((p) => p.nimi).sort()).toEqual([
			'Havukallion koulu',
			'Havukallion päiväkoti',
			'Lehtomäen koulun kenttä',
			'Niittypuisto',
		]);
	});
});

describe('piirre rajaa, ei tunnista (R13)', () => {
	it('paivakoti antaa KAKSI ehdokasta, ei yhtä', () => {
		const osuneet = henkilotPiirteella(kylvetty(), 'Havukallion päiväkoti');
		expect(osuneet.map((h) => h.nimi).sort()).toEqual(['Aatos', 'Nelli']);
	});

	it('ryhmä erottaa saman päiväkodin lapset toisistaan', () => {
		const db = kylvetty();
		expect(henkilotPiirteella(db, 'kuuset').map((h) => h.nimi)).toEqual(['Aatos']);
		expect(henkilotPiirteella(db, 'vaahterat').map((h) => h.nimi)).toEqual(['Nelli']);
	});

	it('laji rajaa osuman: koulu ei osu päiväkotiin', () => {
		const db = kylvetty();
		expect(henkilotPiirteella(db, 'Havukallion päiväkoti', 'koulu')).toEqual([]);
		expect(henkilotPiirteella(db, 'Havukallion päiväkoti', 'paivakoti')).toHaveLength(2);
	});

	it('kontekstisanoja EI ole aliaksissa — se oli vanhan botin bugi', () => {
		const db = kylvetty();
		for (const sana of ['Havukallion päiväkoti', 'kuuset', 'vaahterat', 'koulu', 'KPS']) {
			expect(henkilotNimimuodolla(db, sana), `"${sana}" ei saa olla alias`).toEqual([]);
		}
	});
});

describe('nimimuotohaku', () => {
	it('löytää perusmuodolla ilman erillisiä aliaksia', () => {
		expect(henkilotNimimuodolla(kylvetty(), 'nelli').map((h) => h.nimi)).toEqual(['Nelli']);
	});

	it('alias-mekanismi kantaa taivutuksen kun alias on lisätty', () => {
		// Siemenessä ei ole taivutuksia (§C3: ei taivutustauluja ennen mittausta, T3b mittaa).
		// Tämä testi todistaa että mekanismi toimii, jos ja kun aliaksia lisätään.
		const db = kylvetty();
		const id = (db.prepare('SELECT id FROM henkilot WHERE nimi = ?').get('Nelli') as { id: number }).id;
		db.prepare(
			"INSERT INTO henkilo_aliakset (henkilo_id, alias, alias_norm, laji) VALUES (?, 'Nellillä', ?, 'taivutus')",
		).run(id, norm('Nellillä'));

		expect(henkilotNimimuodolla(db, 'NELLILLÄ').map((h) => h.nimi)).toEqual(['Nelli']);
	});

	it('normalisointi on symmetrinen ja säilyttää ääkköset', () => {
		expect(norm('  Nellillä   ')).toBe('nellillä');
		expect(norm('Lehtomäen  koulun\tkenttä')).toBe('lehtomäen koulun kenttä');
		expect(norm('päiväkoti')).not.toBe('paivakoti');
	});
});

describe('perhe on dataa, ei koodia (VISION §C7)', () => {
	// **Vartalot, ei perusmuodot** (T67 2026-08-23). Vanha vartija etsi nimiä sellaisenaan, ja
	// suomen astevaihtelu meni siitä läpi: `src/`:ään kirjoitettu genetiivi ei sisällä nominatiivia
	// merkkijonona lainkaan, joten portti oli vihreä nimestä joka oli koodissa. Sama ilmiö kuin
	// §B57:ssä (kartan vartalo ei osunut väärin kirjoitettuun nimeen) — julkaisurajan portit
	// osuvat vartaloon tai eivät osu ollenkaan.
	//
	// Skannaus Nodessa eikä `grep`illä, jotta vartija ei riipu ympäristön työkaluista, ja
	// itsetesti alla todistaa että se oikeasti hälyttää — vihreä portti joka ei katso mitään on
	// tämän projektin toistuvin virhe (§C2).
	function nimiOsumat(): string[] {
		const juuri = new URL('../src/', import.meta.url);
		// Vartalo **sanan alusta**: ilman rajaa `nell` osuu sanoihin kuten "kenellä" ja
		// "perheenjäsenelle", ja väärä hälytys joka ajolla on portin pahin vika (§B60).
		const nimet = /\b(aato|eero|nell|sanna)/i;
		const osumat: string[] = [];
		const kayLapi = (hakemisto: URL) => {
			for (const rivi of readdirSync(hakemisto, { withFileTypes: true })) {
				const polku = new URL(`${rivi.name}${rivi.isDirectory() ? '/' : ''}`, hakemisto);
				if (rivi.isDirectory()) kayLapi(polku);
				else if (/\.(ts|js|mjs|json|md)$/.test(rivi.name)) {
					readFileSync(polku, 'utf8')
						.split('\n')
						.forEach((teksti, i) => {
							if (nimet.test(teksti)) osumat.push(`${rivi.name}:${i + 1}: ${teksti.trim()}`);
						});
				}
			}
		};
		kayLapi(juuri);
		return osumat;
	}

	it('nimiä ei esiinny src/-logiikassa', () => {
		expect(nimiOsumat()).toEqual([]);
	});

	it('vartija itse hälyttää istutetusta nimestä', () => {
		// Ilman tätä edellinen testi on vihreä myös silloin kun se ei katso mitään.
		const koe = new URL('../src/_vartijakoe.ts', import.meta.url);
		// Taivutettu muoto tarkoituksella: perusmuoto olisi todistanut vain helpon tapauksen.
		writeFileSync(koe, 'export const koe = "Aatoksen ryhmä";\n');
		try {
			expect(nimiOsumat().some((o) => o.startsWith('_vartijakoe.ts'))).toBe(true);
		} finally {
			rmSync(koe);
		}
	});

	it('siemen kattaa gold-joukon eksplisiittiset henkilöt (T2)', () => {
		const gold = JSON.parse(
			readFileSync(join(process.cwd(), 'tests/fixtures/vanhat-viestit.json'), 'utf8'),
		);
		const siemenNimet = new Set(lueSiemen().henkilot.map((h) => h.nimi));
		const goldNimet = new Set<string>(
			gold.viestit.flatMap((v: { gold: { henkilot: string[] } }) => v.gold.henkilot),
		);
		for (const n of goldNimet) expect(siemenNimet).toContain(n);
	});
});
