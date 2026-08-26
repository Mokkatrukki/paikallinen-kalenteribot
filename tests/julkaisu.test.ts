// Julkaisuportin oma testi (SPEC V5 §T48, §V32). Ajaa skannerin väliaikaisessa hakemistossa
// omalla kartalla — ei koske prod-kantaan, oikeaan `~/.secrets`-karttaan eikä tähän repoon.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const SKANNERI = resolve('scripts/julkaisutarkistus.mjs');
let hakemisto: string;
let karttaPolku: string;

function aja() {
	return spawnSync(process.execPath, [SKANNERI], {
		cwd: hakemisto,
		encoding: 'utf8',
		env: { ...process.env, PSEUDONYYMIT: karttaPolku },
	});
}

beforeAll(() => {
	hakemisto = mkdtempSync(join(tmpdir(), 'julkaisuportti-'));
	// Kartta EI ole skannattavassa puussa — muuten skanneri löytäisi vartalot omasta kartastaan.
	karttaPolku = join(mkdtempSync(join(tmpdir(), 'julkaisukartta-')), 'kartta.json');
	writeFileSync(karttaPolku, JSON.stringify({ vartalot_skannerille: ['Salanimi'] }));
	writeFileSync(join(hakemisto, '.gitignore'), 'node_modules/\ndata/\n*.db\n.env\ndocs/paikallinen-muistiinpano.md\n');
	mkdirSync(join(hakemisto, 'docs'));
});

afterAll(() => rmSync(hakemisto, { recursive: true, force: true }));

describe('julkaisutarkistus', () => {
	it('on vihreä puhtaassa puussa', () => {
		writeFileSync(join(hakemisto, 'README.md'), 'Data asuu `data/`-hakemistossa, asetukset `.env`:issä.\n');
		expect(aja().status).toBe(0);
	});

	it('löytää istutetun viittauksen ignoretttuun tiedostoon ja on vihreä sen poiston jälkeen', () => {
		writeFileSync(join(hakemisto, 'VISION.md'), 'Tausta: ks. docs/paikallinen-muistiinpano.md\n');
		const punainen = aja();
		expect(punainen.status).toBe(1);
		expect(punainen.stderr).toContain('viittaus paikalliseen tiedostoon');

		writeFileSync(join(hakemisto, 'VISION.md'), 'Tausta: vanha botti on ideapankki.\n');
		expect(aja().status).toBe(0);
	});

	it('ei tulkitse geneerisiä ignore-rivejä viittauksiksi', () => {
		writeFileSync(join(hakemisto, 'ohje.md'), 'Kanta on `data/kalenteri.db`, avaimet `.env`:issä.\n');
		expect(aja().status).toBe(0);
	});

	// §V41: portti lukee tekstiä, joten binäärin sisällölle se on sokea. Sokeus ei saa näyttää
	// puhtaudelta ⇒ ignoroimaton kuva on itsessään löytö.
	it('löytää kuvatiedoston jota git ei ignoroi', () => {
		const kuva = join(hakemisto, 'docs', 'juliste.jpg');
		writeFileSync(kuva, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));
		const punainen = aja();
		expect(punainen.status).toBe(1);
		expect(punainen.stderr).toContain('binääri jonka sisältöä portti ei näe');
		rmSync(kuva);
		expect(aja().status).toBe(0);
	});

	it('ei valita kuvasta joka on .gitignoressa — muuten portti olisi käyttökelvoton', () => {
		spawnSync('git', ['init', '-q'], { cwd: hakemisto });
		mkdirSync(join(hakemisto, 'kuvat'), { recursive: true });
		writeFileSync(join(hakemisto, 'kuvat', 'juliste.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
		writeFileSync(join(hakemisto, '.gitignore'), 'node_modules/\ndata/\n*.db\n.env\ndocs/paikallinen-muistiinpano.md\nkuvat/\n');
		expect(aja().status).toBe(0);
	});

	// §B78: portti suojaa julkaisurajaa, eikä ignoretussa tiedostossa ole rajaa suojattavana.
	// Löytö sieltä ei ole vain kohinaa: portin oma korjausohje kirjoittaisi `.env`:n yli ja
	// katkaisisi Gemma-yhteyden. Sääntö koskee tekstiä samoin kuin binäärejä.
	it('ei skannaa ignoretun tekstitiedoston sisältöä (.env ei ole julkaisuraja)', () => {
		writeFileSync(join(hakemisto, '.env'), 'NIMI=Salanimi\nOSOITE=10.0.0.26\n');
		expect(aja().status).toBe(0);

		// Sama sisältö seuratussa tiedostossa on yhä löytö — ignoreen nojaava ohitus ei saa
		// vaimentaa vartaloa muualta.
		writeFileSync(join(hakemisto, 'vuoto.md'), 'NIMI=Salanimi\n');
		const punainen = aja();
		expect(punainen.status).toBe(1);
		expect(punainen.stderr).toContain('nimi tai osoite kartasta');
		rmSync(join(hakemisto, 'vuoto.md'));
		expect(aja().status).toBe(0);
	});

	it('kaatuu jos kartta puuttuu — sokea skanneri ei ole vihreä', () => {
		const r = spawnSync(process.execPath, [SKANNERI], {
			cwd: hakemisto,
			encoding: 'utf8',
			env: { ...process.env, PSEUDONYYMIT: join(hakemisto, 'ei-ole.json') },
		});
		expect(r.status).toBe(2);
	});
});

// §V33: kannasta repoon kirjoittava skripti ei saa kirjoittaa ilman skrubbausta.
describe('poimi-vanha-kanta portti', () => {
	it('kieltäytyy kirjoittamasta jos pseudonyymikarttaa ei ole', () => {
		const ulos = join(hakemisto, 'ei-saa-syntya.json');
		const r = spawnSync(process.execPath, [resolve('scripts/poimi-vanha-kanta.mjs')], {
			encoding: 'utf8',
			env: {
				...process.env,
				PSEUDONYYMIT: join(hakemisto, 'ei-ole.json'),
				VANHA_DB_PATH: join(hakemisto, 'ei-ole.db'),
				ULOS: ulos,
			},
		});
		expect(r.status).not.toBe(0);
		expect(existsSync(ulos)).toBe(false);
	});
});
