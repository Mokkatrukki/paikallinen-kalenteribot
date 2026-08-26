import { afterEach, describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as v from 'valibot';
import { avaaKanta } from '../src/kanta.ts';
import {
	TunnistusSkeema,
	asetaStubi,
	auditoi,
	kutsuGemma,
	heratäIsomankeli,
	heratäJaKirjaa,
	lahetaWol,
	magicPacket,
	onYhteysvirhe,
	poimiJson,
	stubiPaalla,
} from '../src/gemma.ts';

// Agenttia ei kutsuta stubipolulla — se on vain osoite jonka `kutsuGemma` saa argumenttina.
function EiKutsuta(): string {
	throw new Error('stubipolun ei pidä ladata agenttia');
}

const palautukset: Array<() => void> = [];
afterEach(() => {
	while (palautukset.length) palautukset.pop()!();
});

function stub(vastaus: string | ((k: number) => string)) {
	let kerta = 0;
	palautukset.push(asetaStubi(() => (typeof vastaus === 'string' ? vastaus : vastaus(++kerta))));
}

function kanta() {
	return avaaKanta(':memory:');
}

function auditrivit(db: ReturnType<typeof kanta>) {
	return db.prepare('SELECT * FROM gemma_kutsut ORDER BY id').all() as Record<string, unknown>[];
}

describe('poimiJson (§R4)', () => {
	it('poimii JSONin ```json-aidasta', () => {
		expect(poimiJson('```json\n{"status": "ok"}\n```')).toEqual({ status: 'ok' });
	});

	it('poimii JSONin selittävän proosan välistä', () => {
		const teksti = 'Tässä vastaus:\n{"henkilot": ["Nelli"], "status": "ok"}\nToivottavasti auttaa.';
		expect(poimiJson(teksti)).toEqual({ henkilot: ['Nelli'], status: 'ok' });
	});

	it('poimii ensimmäisen lohkon kun malli palauttaa useita (T6, gold-viesti 29)', () => {
		// Monitapahtumainen viesti sai mallin tuottamaan neljä kelvollista lohkoa peräkkäin.
		// Uloin `{…}` liittäisi ne yhdeksi rikkinäiseksi merkkijonoksi.
		const monta =
			'```json\n{"otsikko": "Matikan koe", "status": "ok"}\n```\n```json\n{"otsikko": "Vappuhulinat", "status": "ok"}\n```';
		expect(poimiJson(monta)).toEqual({ otsikko: 'Matikan koe', status: 'ok' });
	});

	it('ei sekoa aaltosulkuun merkkijonon sisällä', () => {
		expect(poimiJson('{"kysymys": "Kenen {tämä} on?"}\n{"toinen": 1}')).toEqual({
			kysymys: 'Kenen {tämä} on?',
		});
	});

	it('palauttaa null kun JSONia ei ole tai se on rikki', () => {
		expect(poimiJson('en osaa sanoa')).toBeNull();
		expect(poimiJson('{"status": ')).toBeNull();
		expect(poimiJson('')).toBeNull();
	});
});

describe('kutsuGemma stubilla (§C6, §V3)', () => {
	it('stubi on päällä testeissä eikä verkkoa tarvita', () => {
		expect(stubiPaalla()).toBe(true);
	});

	it('unclear on ONNISTUMINEN, ei virhe (§C4, §V5)', async () => {
		stub('```json\n{"henkilot": [], "status": "unclear", "kysymys": "Kenen neuvola?"}\n```');
		const db = kanta();
		const tulos = await kutsuGemma({
			agentti: EiKutsuta,
			rooli: 'tunnista-henkilo-b',
			viesti: 'neuvola siirtyy keskiviikoksi',
			skeema: TunnistusSkeema,
			db,
		});

		expect(tulos.ok).toBe(true);
		if (!tulos.ok) return;
		expect(tulos.data.status).toBe('unclear');
		expect(tulos.data.kysymys).toBe('Kenen neuvola?');

		const [rivi] = auditrivit(db);
		expect(rivi.ok).toBe(1);
		expect(rivi.virhe).toBeNull();
	});

	it('kirjaa jokaisesta kutsusta auditrivin (§C8)', async () => {
		stub('{"henkilot": ["Nelli"], "status": "ok"}');
		const db = kanta();
		const tulos = await kutsuGemma({
			agentti: EiKutsuta,
			rooli: 'tunnista-henkilo-b',
			viesti: 'Nellillä neuvola 9.9',
			skeema: TunnistusSkeema,
			db,
		});

		const [rivi] = auditrivit(db);
		expect(rivi.id).toBe(tulos.kutsuId);
		expect(rivi.rooli).toBe('tunnista-henkilo-b');
		expect(rivi.prompt).toContain('Nellillä neuvola 9.9');
		expect(rivi.vastaus).toContain('Nelli');
		expect(rivi.yritykset).toBe(1);
		expect(rivi.ok).toBe(1);
		expect(Number(rivi.kesto_ms)).toBeGreaterThanOrEqual(0);
		expect(rivi.kutsuttu_at).toBeTruthy();
	});

	it('liittää auditrivin syötteeseen kun sellainen on', async () => {
		stub('{"henkilot": ["Eero"], "status": "ok"}');
		const db = kanta();
		const syote = db
			.prepare("INSERT INTO syotteet (teksti, lahde) VALUES (?, 'cli')")
			.run('Eerolla peli lauantaina');
		await kutsuGemma({
			agentti: EiKutsuta,
			rooli: 'tunnista-henkilo-b',
			viesti: 'Eerolla peli lauantaina',
			skeema: TunnistusSkeema,
			db,
			syoteId: Number(syote.lastInsertRowid),
		});

		const [rivi] = auditrivit(db);
		expect(rivi.syote_id).toBe(Number(syote.lastInsertRowid));
	});
});

describe('vikatyypit erotellaan toisistaan', () => {
	it('jäsentymätön vastaus EI muutu unclear:iksi', async () => {
		stub('En osaa sanoa kenestä on kyse.');
		const db = kanta();
		const tulos = await kutsuGemma({
			agentti: EiKutsuta,
			rooli: 'tunnista-henkilo-b',
			viesti: 'jotain',
			skeema: TunnistusSkeema,
			db,
		});

		expect(tulos.ok).toBe(false);
		if (tulos.ok) return;
		expect(tulos.syy).toBe('ei-jasentynyt');
		expect(auditrivit(db)[0].ok).toBe(0);
	});

	it('skeeman rikkova vastaus on skeemavirhe, ei läpimeno', async () => {
		stub('{"henkilot": "Nelli", "status": "kylla"}');
		const db = kanta();
		const tulos = await kutsuGemma({
			agentti: EiKutsuta,
			rooli: 'tunnista-henkilo-b',
			viesti: 'jotain',
			skeema: TunnistusSkeema,
			db,
		});

		expect(tulos.ok).toBe(false);
		if (tulos.ok) return;
		expect(tulos.syy).toBe('skeema');
		expect(auditrivit(db)[0].virhe).toContain('skeema');
	});

	it('yrittää muotovirheen uudestaan ja onnistuu toisella kerralla', async () => {
		stub((kerta) => (kerta === 1 ? 'roskaa' : '{"henkilot": ["Aatos"], "status": "ok"}'));
		const db = kanta();
		const tulos = await kutsuGemma({
			agentti: EiKutsuta,
			rooli: 'tunnista-henkilo-b',
			viesti: 'jotain',
			skeema: TunnistusSkeema,
			db,
		});

		expect(tulos.ok).toBe(true);
		if (!tulos.ok) return;
		expect(tulos.data.henkilot).toEqual(['Aatos']);
		expect(tulos.yritykset).toBe(2);

		// Yksi kutsu = yksi auditrivi, jonka `yritykset` kertoo montako kierrosta se vaati.
		const rivit = auditrivit(db);
		expect(rivit).toHaveLength(1);
		expect(rivit[0].yritykset).toBe(2);
	});

	it('kunnioittaa yritykset-rajaa', async () => {
		stub('roskaa');
		const db = kanta();
		const tulos = await kutsuGemma({
			agentti: EiKutsuta,
			rooli: 'tunnista-henkilo-b',
			viesti: 'jotain',
			skeema: TunnistusSkeema,
			db,
			yritykset: 3,
		});

		expect(tulos.yritykset).toBe(3);
		expect(auditrivit(db)[0].yritykset).toBe(3);
	});
});

describe('skeema on kutsupaikan sopimus', () => {
	it('toimii millä tahansa valibot-skeemalla, ei vain tunnistuksella', async () => {
		stub('{"paiva": "2026-09-09", "alku": "08:15"}');
		const Aika = v.object({ paiva: v.string(), alku: v.string() });
		const db = kanta();
		const tulos = await kutsuGemma({
			agentti: EiKutsuta,
			rooli: 'aika',
			viesti: '9.9 klo 8.15',
			skeema: Aika,
			db,
		});

		expect(tulos.ok).toBe(true);
		if (!tulos.ok) return;
		expect(tulos.data.paiva).toBe('2026-09-09');
	});
});

describe('yhteysvirheen tunnistus (§R1)', () => {
	it('tunnistaa nukkuvan isomankelin virheet', () => {
		expect(onYhteysvirhe(new Error('connect ECONNREFUSED 10.0.0.26:8080'))).toBe(true);
		expect(onYhteysvirhe(new Error('fetch failed'))).toBe(true);
		expect(onYhteysvirhe(new Error('x', { cause: new Error('EHOSTUNREACH') }))).toBe(true);
	});

	it('ei luule mallin virhettä yhteysvirheeksi — herätys maksaisi minuutteja turhaan', () => {
		expect(onYhteysvirhe(new Error('400 Bad Request: invalid role'))).toBe(false);
		expect(onYhteysvirhe(new Error('vastauksesta ei löytynyt JSON-lohkoa'))).toBe(false);
	});

	/**
	 * §B8: mitattu nukkuvaa isomankelia vasten 2026-08-18. Fluen agenttipolku ei päästä
	 * alkuperäistä `ECONNREFUSED`ia läpi lainkaan — se kääriytyy `OperationFailedError`iin
	 * jonka `message` puhuu vain "agent run failed" ja jonka `cause` on tyhjä. Ennen korjausta
	 * tämä luokittui mallivirheeksi, joten herätystä ei yritetty ja `kutsuAgentti` palautti
	 * `ok:false` 3,2 sekunnissa vaikka ainoa vika oli nukkuva kone.
	 *
	 * Virhe rakennetaan tässä samasta muodosta kuin Flue sen tuottaa, koska aitoa virhettä ei
	 * saa ilman että kone sammutetaan — ja testin pitää olla vihreä myös hereillä olevaa
	 * konetta vasten. Ketjun kokonaisuuden todistaa `scripts/wol-toipuminen.mjs`.
	 */
	it('näkee Fluen OperationFailedErrorin läpi — muuten nukkuva kone näyttää mallivirheeltä (§B8)', () => {
		const flueVirhe = Object.assign(new Error('[flue] Agent run failed (submission sub_01M0BG).'), {
			type: 'operation_failed',
			details: '',
			meta: { operation: 'dispatch(sub_01M0BG)', reason: 'Connection error.' },
		});
		expect(onYhteysvirhe(flueVirhe)).toBe(true);
	});

	it('lukee syyn myös olio-causesta, ei vain Error-ketjusta', () => {
		expect(onYhteysvirhe(new Error('kääre', { cause: { reason: 'Connection error.' } }))).toBe(true);
		expect(onYhteysvirhe(new Error('kääre', { cause: { reason: 'invalid role' } }))).toBe(false);
	});
});

describe('WoL-paketti (§R1)', () => {
	it('rakentaa magic-paketin: 6 × 0xFF + MAC 16 kertaa', () => {
		const paketti = magicPacket('aa:bb:cc:dd:ee:ff');
		expect(paketti).toHaveLength(102);
		expect([...paketti.subarray(0, 6)]).toEqual([0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
		const mac = [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff];
		for (let i = 0; i < 16; i++) {
			expect([...paketti.subarray(6 + i * 6, 12 + i * 6)]).toEqual(mac);
		}
	});

	it('hylkää kelvottoman MACin ennen lähetystä', () => {
		expect(() => magicPacket('aa:bb:cc')).toThrow(/Kelvoton MAC/);
		expect(() => magicPacket('zz:bb:cc:dd:ee:ff')).toThrow(/Kelvoton MAC/);
	});

	// §V55 / §R211. Testi ei lähetä oikeaa magic-pakettia: ilman MACia lähetystä ei edes
	// yritetä, ja juuri se on mitattava asia.
	it('ilman MACia herätystä ei yritetä eikä sitä väitetä yritetyksi', async () => {
		expect(await lahetaWol('', '255.255.255.255')).toBe(false);
	});

	it('konfiguroimaton herätys ei jää odottamaan kolmea minuuttia tyhjää', async () => {
		const alkoi = Date.now();
		// MAC annetaan eksplisiittisesti tyhjänä: muuten testi lähettäisi oikean magic-paketin
		// koneella jonka ympäristössä ISOMANKELI_MAC sattuu olemaan (testi-isolaatio).
		const tulos = await heratäIsomankeli(180_000, '');
		// Paluu on välitön, koska kukaan ei ole heräämässä — R211:ssä tämä polku odotti
		// koko timeoutin ja kirjasi sitten "ei vastannut", erottumatta nukkuvasta koneesta.
		expect(Date.now() - alkoi).toBeLessThan(2_000);
		expect(tulos).toEqual({ yritettiin: false, herasi: false });
	});
});

/**
 * §V55 kutsupolulla. Edelliset testit todistavat että `lahetaWol()` kertoo yrittämättä
 * jättämisestä; tämä todistaa että kutsupolku **kuulee** sen. R211:n vika ei ollut siinä ettei
 * tietoa ollut, vaan siinä ettei kukaan kirjannut sitä mihinkään.
 */
describe('konfiguroimaton herätys kutsupolulla (§V55)', () => {
	it('kirjaa varoituksen joka nimeää seurauksen, ei vain muuttujaa', async () => {
		const kansio = mkdtempSync(join(tmpdir(), 'valmius-gemma-'));
		const db = avaaKanta(join(kansio, 'test.db'));
		try {
			// ISOMANKELI_MAC on tyhjä tässä ajossa (vitest ei lataa `.env`:iä), joten tämä on
			// täsmälleen R211:n tilanne. Mitään ei lähde verkkoon.
			const tulos = await heratäJaKirjaa(db, 'testi');
			expect(tulos).toEqual({ yritettiin: false, herasi: false });

			const rivit = db
				.prepare("SELECT viesti FROM loki WHERE lahde = 'gemma' AND taso = 'varoitus'")
				.all() as { viesti: string }[];
			const herätys = rivit.filter((r) => r.viesti.includes('ISOMANKELI_MAC'));
			expect(herätys).toHaveLength(1);
			// "ISOMANKELI_MAC puuttuu" ei kerro lukijalle mitä rikkoutui — seuraus kertoo.
			expect(herätys[0].viesti).toMatch(/ei herää itsestään/);
		} finally {
			db.close();
			rmSync(kansio, { recursive: true, force: true });
		}
	});

	it('ei kirjaa varoitusta kun herätys oikeasti lähti', async () => {
		const kansio = mkdtempSync(join(tmpdir(), 'valmius-gemma-'));
		const db = avaaKanta(join(kansio, 'test.db'));
		try {
			// Broadcast on tämän koneen loopback: paketti ei lähde lähiverkkoon.
			expect(await lahetaWol('aa:bb:cc:dd:ee:ff', '127.0.0.1')).toBe(true);
			const rivit = db.prepare("SELECT viesti FROM loki WHERE lahde = 'gemma'").all();
			expect(rivit).toHaveLength(0);
		} finally {
			db.close();
			rmSync(kansio, { recursive: true, force: true });
		}
	});

	// Kirjaava kääre on hyödytön jos kutsupolku kiertää sen. Tämä on se regressio jota vastaan
	// §V55 oikeasti suojaa: `heratäIsomankeli()` suoraan uudelleenyrityshaarasta olisi hiljainen.
	it('§V55: kumpikin uudelleenyrityshaara herättää kirjaavan kääreen kautta', () => {
		const lahde = readFileSync('src/gemma.ts', 'utf8');
		const haarat = [...lahde.matchAll(/onYhteysvirhe\(e\)[^}]*?(herat[\p{L}]*)\(/gu)].map(
			(m) => m[1],
		);
		expect(haarat).toHaveLength(2);
		for (const h of haarat) expect(h).toBe('heratäJaKirjaa');
	});
});

describe('invariantit', () => {
	it('§V2: vain kutsukerros puhuu Fluen mallikerrokselle', () => {
		// `init(`-kutsu agenttiin on se hetki jolloin malli oikeasti kutsutaan. Jos toinen
		// moduuli tekee sen ohi, kutsu ei auditoidu eikä saa WoL-toipumista.
		const osumat = execSync("grep -rl \"from '@flue/runtime'\" src/ | sort", { encoding: 'utf8' })
			.trim()
			.split('\n');
		const kutsuvat = osumat.filter((t) => {
			const sisalto = execSync(`grep -c "init(" ${t} || true`, { encoding: 'utf8' }).trim();
			return Number(sisalto) > 0;
		});
		expect(kutsuvat).toEqual(['src/gemma.ts']);
	});

	it('§C7: kutsukerros ei lue eikä rakenna promptteja', () => {
		// Prompti tulee agenttimoduulista joka lukee `roles/*.md`:n. Jos kutsukerros lukisi
		// tiedostoja itse, promptille syntyisi toinen koti — ja kaksi kotia tarkoittaa että
		// mitattu variantti ja ajettu variantti voivat erota huomaamatta.
		const luku = execSync('grep -c "readFileSync\\|readFile(" src/gemma.ts || true', {
			encoding: 'utf8',
		}).trim();
		expect(Number(luku)).toBe(0);
	});

	it('auditoi() kirjaa myös kaatuneen kutsun', () => {
		const db = kanta();
		const id = auditoi(db, {
			rooli: 'tunnista-henkilo-b',
			prompt: 'p',
			vastaus: null,
			promptTokenit: null,
			completionTokenit: null,
			kestoMs: 12,
			yritykset: 2,
			ok: false,
			virhe: 'virhe: fetch failed',
		});
		const rivi = auditrivit(db).find((r) => r.id === id)!;
		expect(rivi.ok).toBe(0);
		expect(rivi.vastaus).toBeNull();
		expect(rivi.virhe).toContain('fetch failed');
	});
});

describe('aikaraja mittaa koneen työtä, ei ihmisen miettimisaikaa (T28)', () => {
	it('ihmisen odotus siirtää rajaa saman verran', async () => {
		const { asetaKanta, lisaaIhmisenOdotus, ihmisenOdotusMs } = await import('../src/konteksti.ts');
		const db = avaaKanta(':memory:');
		asetaKanta(db); // nollaa ajon kulkutilan
		expect(ihmisenOdotusMs()).toBe(0);
		lisaaIhmisenOdotus(90_000);
		expect(ihmisenOdotusMs()).toBe(90_000);
		// Uusi ajo alkaa nollasta: edellisen viestin odotus ei saa venyttää seuraavan rajaa.
		asetaKanta(db);
		expect(ihmisenOdotusMs()).toBe(0);
		db.close();
	});

	it('kysy_ihmiselta kirjaa odotetun ajan', async () => {
		const { asetaKanta, ihmisenOdotusMs } = await import('../src/konteksti.ts');
		const { asetaKanava } = await import('../src/kanava.ts');
		const db = avaaKanta(':memory:');
		asetaKanta(db);
		asetaKanava({
			nimi: 'hidas',
			async kysy() {
				await new Promise((r) => setTimeout(r, 60));
				return { vastattiin: true, vastaus: 'Nelli' };
			},
		});
		const { kysyIhmiselta } = await import('../src/tools/kysy.ts');
		await kysyIhmiselta.run({
			data: { kysymys: 'Kuka?' },
			log: { info() {}, warn() {}, error() {}, debug() {} },
		} as never);
		expect(ihmisenOdotusMs()).toBeGreaterThanOrEqual(50);
		asetaKanava(null);
		db.close();
	});
});
