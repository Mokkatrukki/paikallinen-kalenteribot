import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { asetaStubi } from '../src/gemma.ts';
import { ajaKuva, ajaKuvatiedosto, kutsuViesti } from '../src/kuva-ajo.ts';
import { lueKuva } from '../src/kuva.ts';
import { avaaKanta } from '../src/kanta.ts';

// T60: kuva-ajon **luokittelu**. Malli ei ole tässä testattava asia (§C6, GEMMA_STUB) — testattava
// on että jokainen kolmesta lopputuloksesta syntyy ajokerroksessa ja tulee ulos paluuarvossa
// ihmiselle kelpaavan rivin kanssa (§V47, §C8).

const PNG_B64 =
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

let kansio: string;
let kuvaPolku: string;
let db: ReturnType<typeof avaaKanta>;
let palauta: (() => void) | undefined;

beforeEach(() => {
	process.env.GEMMA_STUB = 'true';
	kansio = mkdtempSync(join(tmpdir(), 'kuva-ajo-'));
	kuvaPolku = join(kansio, 'kuva5.png');
	writeFileSync(kuvaPolku, Buffer.from(PNG_B64, 'base64'));
	db = avaaKanta(join(kansio, 'test.db'));
});

afterEach(() => {
	palauta?.();
	palauta = undefined;
	db.close();
	delete process.env.GEMMA_STUB;
});

const vastaus = (data: unknown) => `\`\`\`json\n${JSON.stringify(data)}\n\`\`\``;

describe('luokka tapahtumia', () => {
	it('palauttaa ehdotukset, kysymykset ja ihmiselle kelpaavan rivin', async () => {
		palauta = asetaStubi(() =>
			vastaus({
				tapahtumat: [
					{ otsikko: 'Kesäteatteri', alku: '2026-08-25T18:00', loppu: null, paikka: 'Ranta', toisto_loppu: null },
				],
				kysymykset: ['Mihin asti näytöksiä on?'],
			}),
		);
		const t = await ajaKuva(lueKuva(kuvaPolku), { db });
		expect(t.luokka).toBe('tapahtumia');
		expect(t.ok).toBe(true);
		expect(t.ehdotukset).toHaveLength(1);
		expect(t.kysymykset).toEqual(['Mihin asti näytöksiä on?']);
		expect(t.teksti).toMatch(/1 tapahtuman/);
		expect(t.teksti).toMatch(/auki/);
	});

	it('ei kirjoita kalenteriin — kuvasta syntyy ehdotus, ei tapahtuma (§C3)', async () => {
		palauta = asetaStubi(() =>
			vastaus({ tapahtumat: [{ otsikko: 'Konsertti', alku: '2026-09-01T19:00' }], kysymykset: [] }),
		);
		const t = await ajaKuva(lueKuva(kuvaPolku), { db });
		expect(t.luodut).toEqual([]);
		expect(t.siirretyt).toEqual([]);
		const { n } = db.prepare('SELECT COUNT(*) AS n FROM tapahtumat').get() as { n: number };
		expect(n).toBe(0);
	});

	it('kysymys ei tee ajosta epäonnistunutta (§C7)', async () => {
		palauta = asetaStubi(() =>
			vastaus({ tapahtumat: [{ otsikko: 'Syyskausi', alku: '2026-08-24T17:00', toisto_loppu: null }], kysymykset: ['Milloin kausi päättyy?'] }),
		);
		const t = await ajaKuva(lueKuva(kuvaPolku), { db });
		expect(t.ok).toBe(true);
		expect(t.luokka).toBe('tapahtumia');
	});
});

describe('luokka tyhja', () => {
	it('nolla tapahtumaa → tyhja, ei virhe eikä hiljaisuus (§C8)', async () => {
		palauta = asetaStubi(() => vastaus({ tapahtumat: [], kysymykset: [] }));
		const t = await ajaKuva(lueKuva(kuvaPolku), { db });
		expect(t.luokka).toBe('tyhja');
		// Tyhjä on kelvollinen lopputulos (§V10) — ajo onnistui, tulos oli tyhjä.
		expect(t.ok).toBe(true);
		expect(t.teksti).toMatch(/En saanut tästä kuvasta yhtään tapahtumaa irti/);
	});

	it('rivi jossa kaikki kentät ovat null on tyhjä, ei ehdotus', async () => {
		palauta = asetaStubi(() =>
			vastaus({
				tapahtumat: [{ otsikko: '', alku: null, loppu: null, paikka: null, toistuu: null, toisto_loppu: null }],
				kysymykset: [],
			}),
		);
		const t = await ajaKuva(lueKuva(kuvaPolku), { db });
		expect(t.luokka).toBe('tyhja');
		expect(t.ehdotukset).toHaveLength(0);
	});

	it('otsikollinen mutta ajaton rivi EI ole tyhjä — se on ehdotus jolta puuttuu kenttiä', async () => {
		palauta = asetaStubi(() =>
			vastaus({ tapahtumat: [{ otsikko: 'Kirpputori', alku: null, paikka: null }], kysymykset: ['Milloin?'] }),
		);
		const t = await ajaKuva(lueKuva(kuvaPolku), { db });
		expect(t.luokka).toBe('tapahtumia');
		expect(t.ehdotukset).toHaveLength(1);
	});
});

describe('luokka virhe', () => {
	it('jäsentymätön vastaus → virhe ja syy, ei valeonnistumista', async () => {
		palauta = asetaStubi(() => 'Tämä on proosaa eikä JSONia.');
		const t = await ajaKuva(lueKuva(kuvaPolku), { db });
		expect(t.luokka).toBe('virhe');
		expect(t.ok).toBe(false);
		expect(t.syy).toBe('ei-jasentynyt');
		expect(t.teksti).toMatch(/Yritä uudelleen/);
	});

	it('nukkuva isomankeli erottuu muusta viasta ja kertoo että kuva on tallessa (§V49)', async () => {
		palauta = asetaStubi(() => {
			throw new Error('Connection error.');
		});
		// `yritykset: 1`, koska oletuspolku herättää isomankelin ja odottaa konetta jota
		// testiympäristössä ei ole. Luokittelu on sama molemmilla.
		const t = await ajaKuva(lueKuva(kuvaPolku), { db, yritykset: 1 });
		expect(t.luokka).toBe('virhe');
		expect(t.teksti).toMatch(/isomankeli voi nukkua/);
		expect(t.teksti).toMatch(/tallessa/);
	});

	it('tuntematon kuvatyyppi on näkyvä virhe, ei heitto kutsujalle', async () => {
		const outo = join(kansio, 'kuva.tiff');
		writeFileSync(outo, 'ei väliä');
		const t = await ajaKuvatiedosto(outo, { db });
		expect(t.luokka).toBe('virhe');
		expect(t.syy).toBe('luku');
		expect(t.teksti).toMatch(/JPEG, PNG tai WebP/);
		expect(t.kuva.tiedostonimi).toBe('kuva.tiff');
	});

	it('puuttuva tiedosto luokittuu virheeksi eikä tyhjäksi', async () => {
		const t = await ajaKuvatiedosto(join(kansio, 'ei-ole.png'), { db });
		expect(t.luokka).toBe('virhe');
		expect(t.syy).toBe('luku');
	});
});

describe('luokka syntyy ajokerroksessa (§V47)', () => {
	it('jokainen ajo palauttaa täsmälleen yhden kolmesta luokasta', async () => {
		const tapaukset: [string, string][] = [
			['tapahtumia', vastaus({ tapahtumat: [{ otsikko: 'X', alku: '2026-09-01T10:00' }], kysymykset: [] })],
			['tyhja', vastaus({ tapahtumat: [], kysymykset: [] })],
			['virhe', 'ei jsonia'],
		];
		for (const [odotettu, stubiVastaus] of tapaukset) {
			const p = asetaStubi(() => stubiVastaus);
			const t = await ajaKuva(lueKuva(kuvaPolku), { db });
			p();
			expect(t.luokka).toBe(odotettu);
			expect(t.teksti.trim()).not.toBe('');
			expect(['tapahtumia', 'tyhja', 'virhe']).toContain(t.luokka);
		}
	});
});

describe('auditointi (§C8, §V46)', () => {
	it('kirjaa kutsun kantaan ilman base64-möykkyä', async () => {
		palauta = asetaStubi(() => vastaus({ tapahtumat: [{ otsikko: 'X', alku: '2026-09-01T10:00' }], kysymykset: [] }));
		const t = await ajaKuva(lueKuva(kuvaPolku), { db });
		const rivi = db.prepare('SELECT prompt, vastaus FROM gemma_kutsut WHERE id = ?').get(t.kutsuId) as {
			prompt: string;
			vastaus: string;
		};
		expect(rivi).toBeTruthy();
		// Stubipolulla auditrivin prompt on kutsun viesti (mallikerrosta ei ajeta), joten tämä
		// testi todistaa vain ettei kuva vuoda auditriviin. Se että **liite** näkyy riisuttuna
		// (`‹binääri riisuttu: … sha256:…›`) on todistettu oikealla kutsulla T58:ssa (§R165) ja
		// mitattavissa uudestaan `npm run juliste`lla.
		expect(/[A-Za-z0-9+/]{512,}/.test(rivi.prompt)).toBe(false);
		expect(/[A-Za-z0-9+/]{512,}/.test(rivi.vastaus ?? '')).toBe(false);
	});

	it('liite tunnistuu auditrivistä nimellä, tiivisteellä ja koolla (§V46)', async () => {
		palauta = asetaStubi(() => vastaus({ tapahtumat: [], kysymykset: [] }));
		const t = await ajaKuva(lueKuva(kuvaPolku), { db });
		const rivi = db.prepare('SELECT prompt FROM gemma_kutsut WHERE id = ?').get(t.kutsuId) as { prompt: string };
		// Ilman tätä auditrivi tunnistaa liitteen vain Fluen omalla `att_…`-id:llä, joka ei
		// sido riviä mihinkään tavuihin (mitattu T60:ssa oikealla kuvakutsulla).
		expect(rivi.prompt).toContain('kuva5.png');
		expect(rivi.prompt).toContain(t.kuva.sha256);
		expect(rivi.prompt).toContain(`${t.kuva.tavuja} tavua`);
	});

	it('paluuarvossa on kuvan tunniste muttei tavuja (§V46)', async () => {
		palauta = asetaStubi(() => vastaus({ tapahtumat: [], kysymykset: [] }));
		const t = await ajaKuva(lueKuva(kuvaPolku), { db });
		expect(t.kuva.tiedostonimi).toBe('kuva5.png');
		expect(t.kuva.sha256).toMatch(/^[0-9a-f]{64}$/);
		expect(JSON.stringify(t)).not.toContain(PNG_B64);
	});

	it('kuva-ajon vaiheet näkyvät lokissa', async () => {
		palauta = asetaStubi(() => vastaus({ tapahtumat: [], kysymykset: [] }));
		await ajaKuva(lueKuva(kuvaPolku), { db });
		const rivit = db.prepare("SELECT viesti FROM loki WHERE lahde = 'kuva-ajo'").all() as { viesti: string }[];
		expect(rivit.map((r) => r.viesti)).toEqual(
			expect.arrayContaining(['Kuva-ajo alkoi', 'Kuva-ajo päättyi']),
		);
	});
});


// ── T66: saate mallille kuvan rinnalle (§B66) ──────────────────────────────
//
// Testattava on **kulkeeko** saate kutsuun ja auditointiin sellaisenaan — ei se osaako malli
// käyttää sitä (§C2, se on T68:n mittaus). Stubi näkee saman viestin jonka malli näkisi.
describe('T66: saate kutsussa', () => {
	it('saate menee mallille sellaisenaan, ei tulkittuna', async () => {
		const nahdyt: string[] = [];
		palauta = asetaStubi((_rooli, viesti) => {
			nahdyt.push(viesti);
			return vastaus({ tapahtumat: [{ otsikko: 'Kerho', alku: '2026-09-01T17:00' }], kysymykset: [] });
		});
		await ajaKuva(lueKuva(kuvaPolku), { db, saate: 'tämä on Aatoksen ryhmän juttu' });
		// Sellaisenaan: ei poimintaa, ei normalisointia, ei karsintaa.
		expect(nahdyt[0]).toContain('tämä on Aatoksen ryhmän juttu');
		expect(nahdyt[0]).toContain('Poimi tämän kuvan tapahtumat.');
	});

	it('saatteeton kutsu on täsmälleen entisensä (regressio, vrt. R164)', async () => {
		const nahdyt: string[] = [];
		palauta = asetaStubi((_rooli, viesti) => {
			nahdyt.push(viesti);
			return vastaus({ tapahtumat: [], kysymykset: [] });
		});
		await ajaKuva(lueKuva(kuvaPolku), { db });
		await ajaKuva(lueKuva(kuvaPolku), { db, saate: '   ' });
		await ajaKuva(lueKuva(kuvaPolku), { db, saate: null });
		// Tyhjä saate ei ole saate: kolme kutsua, sama viesti kuin ennen T66:ta.
		expect(new Set(nahdyt)).toEqual(new Set(['Poimi tämän kuvan tapahtumat.']));
		expect(kutsuViesti()).toBe('Poimi tämän kuvan tapahtumat.');
	});

	it('saate näkyy auditrivillä eikä kuvan tavuja kirjoiteta (§V46, §V48)', async () => {
		palauta = asetaStubi(() => vastaus({ tapahtumat: [], kysymykset: [] }));
		await ajaKuva(lueKuva(kuvaPolku), { db, saate: 'katso vain syyskuun kerrat' });
		// Auditrivi luetaan kannasta, ei oleteta (R170).
		const rivi = db.prepare('SELECT prompt FROM gemma_kutsut ORDER BY id DESC LIMIT 1').get() as
			| { prompt: string }
			| undefined;
		expect(rivi?.prompt).toContain('katso vain syyskuun kerrat');
		expect(rivi?.prompt).toContain('sha256:');
		expect(rivi!.prompt.length).toBeLessThan(20_000);
		expect(rivi?.prompt).not.toContain(PNG_B64.slice(0, 40));
	});

	it('tiedostopolkuajo kantaa saatteen läpi', async () => {
		const nahdyt: string[] = [];
		palauta = asetaStubi((_rooli, viesti) => {
			nahdyt.push(viesti);
			return vastaus({ tapahtumat: [], kysymykset: [] });
		});
		await ajaKuvatiedosto(kuvaPolku, { db, saate: 'Aatoksen ryhmä' });
		expect(nahdyt[0]).toContain('Aatoksen ryhmä');
	});
});
