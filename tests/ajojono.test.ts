// T32: ajojono. Testit ajavat `:memory:`-kantaa vasten stub-ajolla — ei mallia, ei verkkoa (§C7).
import { describe, expect, it } from 'vitest';
import { avaaKanta } from '../src/kanta.ts';
import { haeAjo, haeKeskustelu, luoAjo, aloitaAjo } from '../src/ajot.ts';
import { haeLoki } from '../src/loki.ts';
import { luoJono, siivoaKatkenneet, type AjoYhteenveto } from '../src/ajojono.ts';
import { stubKanava, type Kanava } from '../src/kanava.ts';

type Kanta = ReturnType<typeof avaaKanta>;

const TYHJA: AjoYhteenveto = { ok: true, teksti: 'Valmis.', luodut: [], siirretyt: [], kestoMs: 1 };

function kanta(): Kanta {
	return avaaKanta(':memory:');
}

function jonoLla(db: Kanta, aja: (teksti: string, db: Kanta, k: Kanava) => Promise<AjoYhteenveto>, kanava = stubKanava()) {
	return luoJono({ db, aja, kanava });
}

describe('jono ajaa järjestyksessä', () => {
	it('kaksi viestiä peräkkäin ajetaan molemmat, vanhin ensin', async () => {
		const db = kanta();
		const ajetut: string[] = [];
		let paastaEka: (() => void) | undefined;
		const jono = jonoLla(db, async (teksti) => {
			ajetut.push(teksti);
			if (teksti === 'eka') await new Promise<void>((r) => (paastaEka = r));
			return TYHJA;
		});

		jono.lisaa('eka');
		await new Promise((r) => setTimeout(r, 10));
		const toka = jono.lisaa('toka');

		// Ensimmäinen on kesken, toinen odottaa näkyvästi jonossa — ei hylätty (§V22).
		expect(ajetut).toEqual(['eka']);
		expect(haeAjo(db, toka.id)!.tila).toBe('jonossa');
		expect(jono.tila().jonossa.map((a) => a.teksti)).toEqual(['toka']);

		paastaEka!();
		await jono.tyhjenee();
		expect(ajetut).toEqual(['eka', 'toka']);
		expect(db.prepare("SELECT COUNT(*) c FROM ajot WHERE tila = 'valmis'").get()!.c).toBe(2);
		db.close();
	});

	it('ei aja kahta rinnakkain: malli on yksi resurssi', async () => {
		const db = kanta();
		let paallakkain = 0;
		let maksimi = 0;
		const jono = jonoLla(db, async () => {
			maksimi = Math.max(maksimi, ++paallakkain);
			await new Promise((r) => setTimeout(r, 10));
			paallakkain--;
			return TYHJA;
		});
		jono.lisaa('a');
		jono.lisaa('b');
		jono.lisaa('c');
		await jono.tyhjenee();
		expect(maksimi).toBe(1);
		db.close();
	});

	it('jokaisella ajolla on lopputila — hiljainen hylkäys on kielletty (§V22)', async () => {
		const db = kanta();
		const jono = jonoLla(db, async () => TYHJA);
		jono.lisaa('a');
		jono.lisaa('b');
		await jono.tyhjenee();
		const ilmanLopputilaa = db
			.prepare("SELECT COUNT(*) c FROM ajot WHERE tila NOT IN ('valmis', 'kaatui', 'katkesi')")
			.get()!.c;
		expect(ilmanLopputilaa).toBe(0);
		db.close();
	});
});

describe('ajon lopputulos', () => {
	it('kirjaa mallin vastauksen keskusteluun ihmisen viestin perään', async () => {
		const db = kanta();
		const jono = jonoLla(db, async () => ({ ...TYHJA, teksti: 'Loin tapahtuman.' }));
		jono.lisaa('Aatos hammaslääkäriin');
		await jono.tyhjenee();
		expect(haeKeskustelu(db).map((r) => [r.rooli, r.teksti])).toEqual([
			['ihminen', 'Aatos hammaslääkäriin'],
			['malli', 'Loin tapahtuman.'],
		]);
		db.close();
	});

	it('kaatunut ajo päättyy tilaan kaatui, syy säilyy kannassa eikä katoa stdoutiin', async () => {
		const db = kanta();
		const jono = jonoLla(db, async () => {
			throw new Error('isomankeli ei vastaa');
		});
		const ajo = jono.lisaa('jotain');
		await jono.tyhjenee();

		const jalkeen = haeAjo(db, ajo.id)!;
		expect(jalkeen.tila).toBe('kaatui');
		expect(jalkeen.virhe).toContain('isomankeli ei vastaa');
		expect(haeKeskustelu(db).at(-1)!.teksti).toContain('isomankeli ei vastaa');
		expect(haeLoki(db, { taso: 'virhe' })[0]!.viesti).toContain('isomankeli ei vastaa');
		// Kaatuminen ei pysäytä jonoa: seuraava ajetaan silti.
		const toinen = jono.lisaa('toinen');
		await jono.tyhjenee();
		expect(haeAjo(db, toinen.id)!.tila).toBe('kaatui');
		db.close();
	});

	it('mallin ok=false ei ole ajon kaatuminen — ajo kulki loppuun', async () => {
		const db = kanta();
		const jono = jonoLla(db, async () => ({ ...TYHJA, ok: false, teksti: 'En ymmärtänyt.' }));
		const ajo = jono.lisaa('höpö');
		await jono.tyhjenee();
		expect(haeAjo(db, ajo.id)!.tila).toBe('valmis');
		expect(haeKeskustelu(db).at(-1)!.teksti).toBe('En ymmärtänyt.');
		db.close();
	});

	it('kirjaa mallin kysymyksen ja ihmisen vastauksen keskusteluun', async () => {
		const db = kanta();
		const jono = jonoLla(
			db,
			async (_t, _db, k) => {
				const v = await k.kysy({ kysymys: 'Kumpaa lasta tarkoitat?' });
				return { ...TYHJA, teksti: v.vastattiin ? `Selvä: ${v.vastaus}` : 'En saanut vastausta.' };
			},
			stubKanava(['Nelliä']),
		);
		jono.lisaa('lapsi hammaslääkäriin');
		await jono.tyhjenee();
		expect(haeKeskustelu(db).map((r) => [r.rooli, r.teksti])).toEqual([
			['ihminen', 'lapsi hammaslääkäriin'],
			['kysymys', 'Kumpaa lasta tarkoitat?'],
			['vastaus', 'Nelliä'],
			['malli', 'Selvä: Nelliä'],
		]);
		db.close();
	});

	it('vastaamatta jättäminen näkyy keskustelussa syineen, ei tyhjänä rivinä (§V10)', async () => {
		const db = kanta();
		const jono = jonoLla(
			db,
			async (_t, _db, k) => {
				await k.kysy({ kysymys: 'Kumpaa?' });
				return TYHJA;
			},
			stubKanava([]),
		);
		jono.lisaa('x');
		await jono.tyhjenee();
		expect(haeKeskustelu(db).find((r) => r.rooli === 'vastaus')!.teksti).toBe('(ei vastausta: tyhja)');
		db.close();
	});
});

describe('uudelleenkäynnistys', () => {
	it('kesken jäänyt ajo merkitään katkenneeksi syyn kanssa', async () => {
		const db = kanta();
		// Simuloitu restart: ajo jäi 'kesken'-tilaan kun prosessi kuoli.
		const kuollut = luoAjo(db, 'katkennut viesti');
		aloitaAjo(db, kuollut.id);

		const jono = jonoLla(db, async () => TYHJA);
		await jono.tyhjenee();

		const jalkeen = haeAjo(db, kuollut.id)!;
		expect(jalkeen.tila).toBe('katkesi');
		expect(jalkeen.virhe).toContain('käynnistyi uudelleen');
		expect(jalkeen.paattyi_at).not.toBeNull();
		// Ihminen näkee katkoksen keskustelussa: hiljainen ikuinen "kesken" olisi pahempi (§V16).
		expect(haeKeskustelu(db, { ajoId: kuollut.id }).at(-1)!.teksti).toContain('katkesi');
		expect(haeLoki(db, { taso: 'varoitus' })[0]!.viesti).toContain('katkesi');
		db.close();
	});

	it('jonossa odottava viesti ajetaan käynnistyksen jälkeen, ei katkaista', async () => {
		const db = kanta();
		// Viesti jäi jonoon kun prosessi kuoli — se ei ehtinyt alkaa.
		const odottava = luoAjo(db, 'odottanut viesti');

		const ajetut: string[] = [];
		const jono = jonoLla(db, async (teksti) => {
			ajetut.push(teksti);
			return TYHJA;
		});
		await jono.tyhjenee();

		expect(ajetut).toEqual(['odottanut viesti']);
		expect(haeAjo(db, odottava.id)!.tila).toBe('valmis');
		db.close();
	});

	it('siivous on turvallinen tyhjässä kannassa', () => {
		const db = kanta();
		expect(siivoaKatkenneet(db)).toBe(0);
		expect(haeLoki(db)).toEqual([]);
		db.close();
	});
});


// ── T66: saate kulkee ajoriviltä kuva-ajajalle (§B66) ──────────────────────
describe('kuva-ajon saate', () => {
	it('jono lukee saatteen ajoriviltä eikä kutsuhetken muuttujasta (§V22)', async () => {
		const db = kanta();
		const nahdyt: (string | null | undefined)[] = [];
		const jono = luoJono({
			db,
			aja: async () => TYHJA,
			ajaKuva: async (_polku, _db, saate) => {
				nahdyt.push(saate);
				return { ...TYHJA, luokka: 'tapahtumia' as const };
			},
			kanava: stubKanava(),
		});
		jono.lisaaKuva('Kuva: juliste.png (abc12345…)', { polku: 'kuvat/abc.png', sha256: 'abc', tavuja: 9 }, {
			saate: 'Aatoksen ryhmä',
		});
		jono.lisaaKuva('Kuva: toinen.png (def12345…)', { polku: 'kuvat/def.png', sha256: 'def', tavuja: 9 });
		await jono.tyhjenee();
		expect(nahdyt).toEqual(['Aatoksen ryhmä', null]);
		db.close();
	});

	it('jonossa odottanut kuva ajetaan saatteineen uudelleenkäynnistyksen jälkeen', async () => {
		const db = kanta();
		// Rivi on kannassa ennen kuin jonoa on olemassa: sama tilanne kuin restartin jälkeen.
		luoAjo(db, 'Kuva: juliste.png (abc12345…)', { polku: 'kuvat/abc.png', sha256: 'abc', tavuja: 9 }, {
			saate: 'katso vain syyskuun kerrat',
		});
		const nahdyt: (string | null | undefined)[] = [];
		const jono = luoJono({
			db,
			aja: async () => TYHJA,
			ajaKuva: async (_polku, _db, saate) => {
				nahdyt.push(saate);
				return { ...TYHJA, luokka: 'tyhja' as const };
			},
			kanava: stubKanava(),
		});
		await jono.tyhjenee();
		expect(nahdyt).toEqual(['katso vain syyskuun kerrat']);
		db.close();
	});
});
