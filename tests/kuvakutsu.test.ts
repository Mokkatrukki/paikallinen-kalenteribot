import { execSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { asetaStubi, kutsuGemma, JulisteSkeema } from '../src/gemma.ts';
import { lueKuva, type Kuvaliite } from '../src/kuva.ts';
import { PoimiJuliste, rakennaPrompt } from '../src/agents/poimi-juliste.ts';
import { avaaKanta } from '../src/kanta.ts';

// T58: kuva repon oman kutsukerroksen läpi. Testit ajavat `GEMMA_STUB=true`:lla ja omaa
// kantaa vasten (§C6) — malli ei ole tässä testattava asia, vaan se että kuva päätyy
// kutsuun ja että auditointi kirjaa siitä luettavan rivin eikä base64-möykkyä.

/** Yhden pikselin PNG. Sisältö ei ole kiinnostava, tavut ovat: niistä lasketaan sha256. */
const PNG_B64 =
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let kansio: string;
let kuvaPolku: string;
let db: ReturnType<typeof avaaKanta>;
let palauta: () => void;

beforeEach(() => {
	process.env.GEMMA_STUB = 'true';
	kansio = mkdtempSync(join(tmpdir(), 'kuvakutsu-'));
	kuvaPolku = join(kansio, 'kuva5.png');
	writeFileSync(kuvaPolku, Buffer.from(PNG_B64, 'base64'));
	db = avaaKanta(join(kansio, 'test.db'));
});

afterEach(() => {
	palauta?.();
	db.close();
	delete process.env.GEMMA_STUB;
});

describe('lueKuva', () => {
	it('lukee tavut, mimen ja tiivisteen — ei polkua', () => {
		const k = lueKuva(kuvaPolku);
		expect(k.tiedostonimi).toBe('kuva5.png');
		expect(k.mimeType).toBe('image/png');
		expect(k.data).toBe(PNG_B64);
		expect(k.sha256).toMatch(/^[0-9a-f]{64}$/);
		expect(k.tavuja).toBe(Buffer.from(PNG_B64, 'base64').byteLength);
		// Tiiviste on sama minkä `sha256sum` antaa — gold sitoo kuvat tällä (§R146).
		const odotettu = execSync(`sha256sum ${kuvaPolku}`, { encoding: 'utf8' }).slice(0, 64);
		expect(k.sha256).toBe(odotettu);
	});

	it('kieltäytyy tuntemattomasta kuvatyypistä sen sijaan että arvaisi mimen', () => {
		const outo = join(kansio, 'kuva.tiff');
		writeFileSync(outo, 'ei väliä');
		expect(() => lueKuva(outo)).toThrow(/tuntematon kuvatyyppi/);
	});
});

describe('kutsuGemma kuvalla', () => {
	it('vie kuvaliitteen kutsupolkuun asti', async () => {
		let nakyi: Kuvaliite[] | undefined;
		palauta = asetaStubi((_rooli, _viesti, kuvat) => {
			nakyi = kuvat;
			return '```json\n{"tapahtumat": [], "kysymykset": []}\n```';
		});

		const kuva = lueKuva(kuvaPolku);
		const tulos = await kutsuGemma({
			agentti: PoimiJuliste,
			rooli: 'poimi-juliste',
			viesti: 'Poimi tapahtumat.',
			kuvat: [kuva],
			skeema: JulisteSkeema,
			db,
		});

		expect(tulos.ok).toBe(true);
		expect(nakyi).toHaveLength(1);
		expect(nakyi?.[0].tiedostonimi).toBe('kuva5.png');
		expect(nakyi?.[0].sha256).toBe(kuva.sha256);
	});

	it('kirjaa kuvakutsun gemma_kutsut-tauluun kuten tekstikutsun (§C8)', async () => {
		palauta = asetaStubi(() => '```json\n{"tapahtumat": [], "kysymykset": []}\n```');

		const tulos = await kutsuGemma({
			agentti: PoimiJuliste,
			rooli: 'poimi-juliste',
			viesti: 'Poimi tapahtumat.',
			kuvat: [lueKuva(kuvaPolku)],
			skeema: JulisteSkeema,
			db,
		});

		const rivi = db
			.prepare('SELECT rooli, prompt, vastaus, kesto_ms, yritykset, ok FROM gemma_kutsut WHERE id = ?')
			.get(tulos.kutsuId) as Record<string, unknown>;
		expect(rivi.rooli).toBe('poimi-juliste');
		expect(rivi.ok).toBe(1);
		expect(rivi.yritykset).toBe(1);
		expect(String(rivi.vastaus)).toContain('tapahtumat');
	});

	it('hyväksyy null-kentät ja säilyttää tuntemattomat (§V44)', async () => {
		palauta = asetaStubi(
			() =>
				'```json\n{"tapahtumat": [{"otsikko": "Konsertti", "alku": "2026-09-26T15:30", ' +
				'"loppu": null, "paikka": null, "toistuu": "viikoittain", "toisto_loppu": null, ' +
				'"lipunmyynti": "ovelta"}], "kysymykset": ["Mihin asti sarja jatkuu (toisto_loppu)?"]}\n```',
		);

		const tulos = await kutsuGemma({
			agentti: PoimiJuliste,
			rooli: 'poimi-juliste',
			viesti: 'Poimi tapahtumat.',
			kuvat: [lueKuva(kuvaPolku)],
			skeema: JulisteSkeema,
			db,
		});

		expect(tulos.ok).toBe(true);
		if (!tulos.ok) return;
		const t = tulos.data.tapahtumat[0];
		expect(t.loppu).toBeNull();
		expect(t.toisto_loppu).toBeNull();
		// `looseObject`: kenttä jota sopimus ei tunne ei saa kadota hiljaa.
		expect((t as Record<string, unknown>).lipunmyynti).toBe('ovelta');
		expect(tulos.data.kysymykset).toHaveLength(1);
	});
});

describe('julisteagentti', () => {
	it('täyttää viitepäivän promptiin eikä muuta roolitiedostoa', () => {
		const p = rakennaPrompt(new Date('2026-08-21T12:00:00'));
		expect(p).toContain('2026-08-21');
		expect(p).toContain('perjantai');
		expect(p).not.toContain('{{TANAAN}}');
		// T57:n voittaneen muodon kaksi mitattua ominaisuutta.
		expect(p).toContain('`null` on oikea vastaus');
		expect(p).toContain('toisto_loppu');
	});
});

describe('§V38: kuva ei poistu koneelta', () => {
	it('kutsukerros ei tunne muuta kohdetta kuin LLAMA_URL', () => {
		const osumat = execSync(
			`grep -rnoE "https?://[a-zA-Z0-9.-]+" src/ --include=*.ts | grep -v "LLAMA_URL" || true`,
			{ encoding: 'utf8' },
		)
			.trim()
			.split('\n')
			.filter(Boolean)
			// Paikallinen osoite on sallittu; ulkopuolinen ei. Kalenteriadapterit (gcal) ovat
			// oma polkunsa eivätkä näe kuvaa — ne rajataan tiedostonimellä, ei osoitteella,
			// jotta rajaus on luettavissa eikä piiloudu regexiin.
			.filter((r) => !/^src\/(gcal|ics|ics-palvelin|sivu)\.ts/.test(r))
			.filter((r) => !/127\.0\.0\.1|localhost/.test(r));
		expect(osumat).toEqual([]);
	});
});

describe('auditointi: base64 ei mene kantaan', () => {
	it('riisuu kuvatavut promptista mutta säilyttää tiivisteen ja tiedostonimen', async () => {
		const { kokoaPrompt } = await import('../src/gemma.ts');
		const iso = Buffer.alloc(4096, 7).toString('base64');
		const prompt = kokoaPrompt({
			systemPrompt: 'Luet ilmoitustaulun julisteen.',
			messages: [
				{
					role: 'user',
					content: [
						{ type: 'text', text: 'Poimi tapahtumat.' },
						{ type: 'image', data: iso, mimeType: 'image/jpeg', filename: 'kuva5.jpg' },
					],
				},
			],
		});

		expect(prompt).toContain('Luet ilmoitustaulun julisteen.');
		expect(prompt).toContain('Poimi tapahtumat.');
		// Tiedostonimi jää: se on se mitä ihminen lukee `/kutsut`-näkymästä.
		expect(prompt).toContain('kuva5.jpg');
		// Tavut eivät: muuten yksi julistekutsu kirjoittaisi satoja kilotavuja per rivi.
		expect(prompt).not.toContain(iso);
		expect(prompt).toContain('binääri riisuttu');
		expect(prompt).toMatch(/sha256:[0-9a-f]{64}/);
		expect(prompt.length).toBeLessThan(1000);
	});

	it('ei riisu tavallista tekstiä joka sattuu olemaan `data`-kentässä', async () => {
		const { kokoaPrompt } = await import('../src/gemma.ts');
		const prompt = kokoaPrompt({ messages: [{ role: 'user', data: 'lyhyt arvo' }] });
		expect(prompt).toContain('lyhyt arvo');
	});
});
