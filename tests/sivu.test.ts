// T27: sivu. Testit ajavat `:memory:`-kantaa vasten ilman mallia ja ilman kiinteää porttia (§V3).
import { describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { avaaKanta } from '../src/kanta.ts';
import { escape, kaynnistaSivu, KUVA_RAJA, muotoilePvm, type AjoYhteenveto } from '../src/sivu.ts';
import { sivuKanava, type Kanava } from '../src/kanava.ts';
import { haePerhe, haePerheHallinta, kylvaPerhe, lisaaNimimuoto } from '../src/perhe.ts';
import { luoTapahtumaPortista } from '../src/putki.ts';
import { haeLoki, info, varoitus, virhe } from '../src/loki.ts';

type Kanta = ReturnType<typeof avaaKanta>;

function kanta(): Kanta {
	const db = avaaKanta(':memory:');
	db.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES ('Neuvola', 'ajallinen', ?)").run(
		'2099-09-09T08:15',
	);
	db.prepare(
		"INSERT INTO tapahtumat (otsikko, laji, alku, lahde, kuvaus) VALUES ('Hiihto', 'koko_paiva', ?, 'tuonti-gcal', ?)",
	).run('2020-02-27', 'Toiston loppu ARVATTU tuonnissa');
	return db;
}

async function palvelin(db: Kanta, aja?: SivuAjo, kanava?: ReturnType<typeof sivuKanava>) {
	return kaynnistaSivu({ db, portti: 0, osoite: '127.0.0.1', aja, kanava });
}
type SivuAjo = (teksti: string, db: Kanta, kanava: Kanava) => Promise<AjoYhteenveto>;

const TYHJA: AjoYhteenveto = { ok: true, teksti: '', luodut: [], siirretyt: [], kestoMs: 1 };

function lomake(url: string, polku: string, kentat: Record<string, string>) {
	// `s.url` päättyy kauttaviivaan: `${url}/syote` tekisi `//syote` eikä reitti osu.
	return fetch(new URL(polku, url), {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams(kentat),
		redirect: 'manual',
	});
}

/** Odottaa ehtoa pollaten — ajo on taustalla, joten sivun tila muuttuu pyyntöjen välissä. */
async function kunnes(ehto: () => boolean | Promise<boolean>, ms = 2000) {
	const loppu = Date.now() + ms;
	while (Date.now() < loppu) {
		if (await ehto()) return;
		await new Promise((r) => setTimeout(r, 20));
	}
	throw new Error('ehto ei toteutunut ajoissa');
}

describe('sivu', () => {
	it('tulevat-sivu näyttää tulevat, menneet-sivu menneet', async () => {
		const db = kanta();
		const s = await palvelin(db);
		// T33: `/` on chat; tapahtumalista on omana näkymänään navigaation takana.
		const etu = await (await fetch(`${s.url}tulevat`)).text();
		expect(etu).toContain('Neuvola');
		expect(etu).not.toContain('Hiihto'); // mennyt ei täytä tulevia (tuonti toi menneisyyttä)

		const menneet = await (await fetch(`${s.url}menneet`)).text();
		expect(menneet).toContain('Hiihto');
		expect(menneet).toContain('tuotu'); // lähde näkyy merkkinä
		expect(menneet).toContain('loppu arvattu'); // §B26:n arvaus ei katoa dataan
		await s.sulje();
		db.close();
	});

	it('yhä käynnissä oleva toistuva sarja on tuleva, vaikka alku on menneisyydessä', async () => {
		const db = kanta();
		db.prepare(
			`INSERT INTO tapahtumat (otsikko, laji, alku, toisto_saanto, toisto_loppu_pvm)
			 VALUES ('Tanssi', 'ajallinen', '2020-01-04T10:00', 'FREQ=WEEKLY;BYDAY=SA', '2099-12-31')`,
		).run();
		const s = await palvelin(db);
		expect(await (await fetch(`${s.url}tulevat`)).text()).toContain('Tanssi');
		expect(await (await fetch(`${s.url}menneet`)).text()).not.toContain('Tanssi');
		await s.sulje();
		db.close();
	});

	it('otsikko on dataa eikä merkkausta — escapaus oikealla hyökkäysmerkkijonolla', async () => {
		const db = kanta();
		db.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES (?, 'koko_paiva', ?)").run(
			'<script>alert(1)</script>',
			'2099-01-01',
		);
		const s = await palvelin(db);
		const html = await (await fetch(`${s.url}tulevat`)).text();
		expect(html).not.toContain('<script>alert(1)</script>');
		expect(html).toContain('&lt;script&gt;');
		await s.sulje();
		db.close();
	});

	it('syöte ajaa saman polun kuin CLI eikä sivu tulkitse mitään itse', async () => {
		const db = kanta();
		const nahdyt: string[] = [];
		const s = await palvelin(db, async (teksti) => {
			nahdyt.push(teksti);
			return { ok: true, teksti: 'Loin tapahtuman.', luodut: [], siirretyt: [], kestoMs: 1200 };
		});
		const vastaus = await fetch(`${s.url}syote`, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ teksti: 'Nellillä neuvola 9.9 klo 8.15' }),
			redirect: 'manual',
		});
		expect(vastaus.status).toBe(303); // POST → 303 → GET: selaimen päivitys ei aja uudestaan
		expect(nahdyt).toEqual(['Nellillä neuvola 9.9 klo 8.15']);

		// T33: mallin vastaus jää keskusteluvirtaan eikä katoa yhden latauksen kuittina.
		await kunnes(async () => (await (await fetch(s.url)).text()).includes('Loin tapahtuman.'));
		expect(await (await fetch(s.url)).text()).toContain('Loin tapahtuman.');
		await s.sulje();
		db.close();
	});

	it('T28: kysymys näkyy sivulla ja vastaus palautuu SAMAAN ajoon', async () => {
		const db = kanta();
		const kanava = sivuKanava();
		let saatu: string | null = null;
		const s = await palvelin(db, async (teksti, _db, k) => {
			// Sama polku kuin toolilla: kanava resolvoidaan ajon aikana (§C6).
			const vastaus = await k.kysy({ kysymys: 'Kenen neuvola on kyseessä?' });
			saatu = vastaus.vastattiin ? vastaus.vastaus : null;
			return { ...TYHJA, teksti: `Vastaus: ${saatu}` };
		}, kanava);

		await lomake(s.url, '/syote', { teksti: 'Neuvola 9.9 klo 8.15' });
		await kunnes(async () => (await (await fetch(s.url)).text()).includes('Gemma kysyy'));

		const html = await (await fetch(s.url)).text();
		expect(html).toContain('Kenen neuvola on kyseessä?');
		// §B38: ei `<meta refresh>` — mitattu että se pyyhkii kesken kirjoitetun vastauksen.
		expect(html).not.toContain('http-equiv="refresh"');

		await lomake(s.url, '/vastaus', { id: '1', vastaus: 'Nelli' });
		await kunnes(() => saatu === 'Nelli');
		await kunnes(async () => (await (await fetch(s.url)).text()).includes('Vastaus: Nelli'));
		await s.sulje();
		db.close();
	});

	it('T28: tyhjä vastaus on ei-vastaus eikä tyhjä merkkijono (§V10)', async () => {
		const db = kanta();
		const kanava = sivuKanava();
		let tulos: unknown;
		const s = await palvelin(db, async (_t, _db, k) => {
			tulos = await k.kysy({ kysymys: 'Kenestä on kyse?' });
			return TYHJA;
		}, kanava);

		await lomake(s.url, '/syote', { teksti: 'jotain' });
		await kunnes(() => kanava.avoin() !== null);
		await lomake(s.url, '/vastaus', { id: String(kanava.avoin()!.id), vastaus: '   ' });
		await kunnes(() => tulos !== undefined);
		expect(tulos).toEqual({ vastattiin: false, syy: 'tyhja' });
		await s.sulje();
		db.close();
	});

	it('T32: kesken olevan ajon aikana lähetetty viesti menee jonoon ja ajetaan sitten', async () => {
		const db = kanta();
		const kanava = sivuKanava();
		const ajetut: string[] = [];
		const s = await palvelin(db, async (teksti, _db, k) => {
			ajetut.push(teksti);
			await k.kysy({ kysymys: `Odota: ${teksti}` });
			return TYHJA;
		}, kanava);

		await lomake(s.url, '/syote', { teksti: 'eka' });
		await kunnes(() => kanava.avoin() !== null);
		await lomake(s.url, '/syote', { teksti: 'toka' });

		// Yksi ajo kerrallaan — mutta toinen viesti on tallessa ja **näkyy** jonossa.
		expect(ajetut).toEqual(['eka']);
		const keskenSivu = await (await fetch(s.url)).text();
		expect(keskenSivu).toContain('Jonossa (1)');
		expect(keskenSivu).toContain('toka');

		kanava.vastaa(kanava.avoin()!.id, 'ok');
		// Jono etenee itsestään: toinen viesti ajetaan kun ensimmäinen on päätetty.
		await kunnes(() => ajetut.length === 2);
		expect(ajetut).toEqual(['eka', 'toka']);
		kanava.vastaa(kanava.avoin()!.id, 'ok');
		await kunnes(() => db.prepare("SELECT COUNT(*) c FROM ajot WHERE tila = 'valmis'").get()!.c === 2);
		await s.sulje();
		db.close();
	});

	it('T28: kaatunut ajo kerrotaan sivulla eikä katoa lokiin', async () => {
		const db = kanta();
		const s = await palvelin(db, async () => {
			throw new Error('isomankeli ei vastaa');
		});
		await lomake(s.url, '/syote', { teksti: 'jotain' });
		await kunnes(async () => (await (await fetch(s.url)).text()).includes('isomankeli ei vastaa'));
		await s.sulje();
		db.close();
	});

	it('poisto poistaa rivin — tuonnin roska on ihmisen siivottavissa (§B30)', async () => {
		const db = kanta();
		const id = db.prepare("SELECT id FROM tapahtumat WHERE otsikko = 'Hiihto'").get()!.id;
		const s = await palvelin(db);
		await fetch(`${s.url}poista`, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ id: String(id) }),
			redirect: 'manual',
		});
		expect(db.prepare('SELECT COUNT(*) c FROM tapahtumat').get()!.c).toBe(1);
		await s.sulje();
		db.close();
	});

	it('tapahtumasivu vastaa kysymykseen "miksi tämä on tässä"', async () => {
		const db = kanta();
		const syoteId = db
			.prepare("INSERT INTO syotteet (teksti, lahde) VALUES ('Nellillä neuvola 9.9', 'cli')")
			.run().lastInsertRowid;
		const id = db
			.prepare("INSERT INTO tapahtumat (otsikko, laji, alku, syote_id) VALUES ('Neuvola2','ajallinen',?,?)")
			.run('2099-09-09T08:15', syoteId).lastInsertRowid;
		const s = await palvelin(db);
		const html = await (await fetch(`${s.url}tapahtuma/${id}`)).text();
		expect(html).toContain('Nellillä neuvola 9.9');
		expect((await fetch(`${s.url}tapahtuma/99999`)).status).toBe(404);
		await s.sulje();
		db.close();
	});

	it('ICS tarjoillaan samasta prosessista', async () => {
		const db = kanta();
		const s = await palvelin(db);
		const vastaus = await fetch(`${s.url}kalenteri.ics`);
		expect(vastaus.headers.get('content-type')).toContain('text/calendar');
		expect(await vastaus.text()).toContain('BEGIN:VCALENDAR');
		await s.sulje();
		db.close();
	});

	it('päivämäärä näkyy ihmisen muodossa', () => {
		expect(muotoilePvm('2026-02-27T09:00')).toBe('pe 27.2. 09.00') // nolla säilyy: sarake on tabular-nums ja rivit pysyvät kohdakkain;
		expect(muotoilePvm('2026-02-26')).toBe('to 26.2.');
	});

	it('escape kattaa myös lainausmerkit attribuuteissa', () => {
		expect(escape('a"b\'c&d')).toBe('a&quot;b&#39;c&amp;d');
	});

	it('§V18: sivu ei kirjoita tapahtumaa ohi kirjoituspolun', () => {
		const osumat = execSync('grep -ci "insert into tapahtumat" src/sivu.ts || true', {
			encoding: 'utf8',
		}).trim();
		expect(Number(osumat)).toBe(0);
	});
});

describe('vientinäkymä (T26)', () => {
	it('näyttää jonon ja poiston kulkee jonon kautta', async () => {
		const db = avaaKanta(':memory:');
		kylvaPerhe(db);
		const t = luoTapahtumaPortista(
			db,
			{ otsikko: 'Vientiin', alku: '2026-03-14T09:00' },
			new Date('2026-02-12T12:00:00'),
		);
		if (!t.ok) throw new Error(t.syy);

		const p = await kaynnistaSivu({ portti: 0, osoite: '127.0.0.1', db });
		try {
			const sivu = await (await fetch(`${p.url}vienti`)).text();
			// Luonti merkitsi rivin jonoon (§V16): sivu kertoo mitä puuttuu kalenterista.
			expect(sivu).toContain('Jonossa (1)');
			expect(sivu).toContain('Vientiin');
			expect(sivu).toContain('0 / 1 tapahtumaa viety');

			const vastaus = await fetch(`${p.url}poista`, {
				method: 'POST',
				headers: { 'content-type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({ id: String(t.tapahtuma.id) }),
				redirect: 'manual',
			});
			expect(vastaus.status).toBe(303);
			expect(db.prepare('SELECT id FROM tapahtumat WHERE id = ?').get(t.tapahtuma.id)).toBeUndefined();
		} finally {
			await p.sulje();
		}
	});
});

describe('T33: chat-näkymä', () => {
	it('/ on keskusteluvirta kannasta: ihmisen viesti ja mallin vastaus aikajärjestyksessä', async () => {
		const db = kanta();
		const s = await palvelin(db, async () => ({ ...TYHJA, teksti: 'Loin tapahtuman.' }));
		await lomake(s.url, '/syote', { teksti: 'Nellillä neuvola 9.9' });
		await kunnes(async () => (await (await fetch(s.url)).text()).includes('Loin tapahtuman.'));

		const html = await (await fetch(s.url)).text();
		expect(html.indexOf('Nellillä neuvola 9.9')).toBeLessThan(html.indexOf('Loin tapahtuman.'));
		expect(html).toContain('class="puhe ihminen"');
		expect(html).toContain('class="puhe malli"');
		await s.sulje();
		db.close();
	});

	it('virta säilyy uudelleenkäynnistyksen yli — se on kannassa, ei muistissa (§C5)', async () => {
		const db = kanta();
		const eka = await palvelin(db, async () => ({ ...TYHJA, teksti: 'Selvä.' }));
		await lomake(eka.url, '/syote', { teksti: 'muistatko tämän' });
		await kunnes(async () => (await (await fetch(eka.url)).text()).includes('Selvä.'));
		await eka.sulje();

		// Uusi palvelin, sama kanta = sama tilanne kuin prosessin uudelleenkäynnistys.
		const toka = await palvelin(db);
		const html = await (await fetch(toka.url)).text();
		expect(html).toContain('muistatko tämän');
		expect(html).toContain('Selvä.');
		await toka.sulje();
		db.close();
	});

	it('mallin kysymys on virrassa vastauskenttineen, ei erillisenä laatikkona', async () => {
		const db = kanta();
		const kanava = sivuKanava();
		const s = await palvelin(db, async (_t, _db, k) => {
			await k.kysy({ kysymys: 'Kumpaa lasta tarkoitat?' });
			return TYHJA;
		}, kanava);
		await lomake(s.url, '/syote', { teksti: 'lapsi neuvolaan' });
		await kunnes(() => kanava.avoin() !== null);

		const html = await (await fetch(s.url)).text();
		const virta = html.slice(html.indexOf('id="virta"'), html.indexOf('</div>', html.lastIndexOf('name="vastaus"')));
		// Sekä kysymys että sen vastauskenttä ovat virran sisällä.
		expect(virta).toContain('Kumpaa lasta tarkoitat?');
		expect(virta).toContain('name="vastaus"');
		await s.sulje();
		db.close();
	});

	it('/virta palauttaa saman sisällön ja kertoo otsakkeella milloin pollaus saa loppua', async () => {
		const db = kanta();
		let paasta: (() => void) | undefined;
		const s = await palvelin(db, async () => {
			await new Promise<void>((r) => (paasta = r));
			return { ...TYHJA, teksti: 'valmis' };
		});

		const tyhja = await fetch(`${s.url}virta`);
		expect(tyhja.headers.get('x-ajossa')).toBe('0'); // ei ajoa → selain lopettaa pollauksen

		await lomake(s.url, '/syote', { teksti: 'hidas viesti' });
		await kunnes(async () => (await fetch(`${s.url}virta`)).headers.get('x-ajossa') === '1');
		const kesken = await fetch(`${s.url}virta`);
		const sisalto = await kesken.text();
		expect(sisalto).toContain('hidas viesti');
		expect(sisalto).toContain('Ajo kesken');
		expect(sisalto).not.toContain('<html'); // fragmentti, ei kokonainen sivu
		expect(kesken.headers.get('cache-control')).toBe('no-store');

		paasta!();
		await kunnes(async () => (await fetch(`${s.url}virta`)).headers.get('x-ajossa') === '0');
		await s.sulje();
		db.close();
	});

	it('viesti on dataa eikä merkkausta myös chatissa', async () => {
		const db = kanta();
		const s = await palvelin(db, async () => ({ ...TYHJA, teksti: '<img src=x onerror=alert(1)>' }));
		await lomake(s.url, '/syote', { teksti: '<script>alert(1)</script>' });
		await kunnes(async () => (await (await fetch(s.url)).text()).includes('&lt;img'));
		const html = await (await fetch(s.url)).text();
		expect(html).not.toContain('<script>alert(1)</script>');
		expect(html).not.toContain('<img src=x');
		expect(html).toContain('&lt;script&gt;');
		await s.sulje();
		db.close();
	});

	it('jokainen näkymä on yksi palsta ilman kiinteitä pikselileveyksiä (§V25)', async () => {
		const db = kanta();
		const s = await palvelin(db);
		for (const polku of ['', 'tulevat', 'menneet', 'kutsut', 'vienti', 'loki', 'tapahtuma/1']) {
			const html = await (await fetch(`${s.url}${polku}`)).text();
			expect(html).toContain('width=device-width');
			// Kiinteä pikselileveys on ainoa asia joka takuulla pakottaa vaakavierityksen
			// 390 px:n näytöllä. Fonttikoot (16px) eivät ole leveyksiä.
			expect(html).not.toMatch(/(?<!max-|min-)width: *[0-9.]+px/);
		}
		await s.sulje();
		db.close();
	});
});

describe('T34: loki', () => {
	it('/loki näyttää rivit uusimmasta ja suodattaa tasolla ja lähteellä', async () => {
		const db = kanta();
		info(db, 'testi', 'vanha tapahtuma');
		varoitus(db, 'vienti', 'kalenteri ei vastannut');
		info(db, 'testi', 'uusin tapahtuma');
		const s = await palvelin(db);

		const kaikki = await (await fetch(`${s.url}loki`)).text();
		// Uusin ensin: järjestys on lokin koko käyttötapa ("mitä juuri tapahtui").
		expect(kaikki.indexOf('uusin tapahtuma')).toBeLessThan(kaikki.indexOf('vanha tapahtuma'));
		expect(kaikki).toContain('kalenteri ei vastannut');

		const vainVaroitus = await (await fetch(`${s.url}loki?taso=varoitus`)).text();
		expect(vainVaroitus).toContain('kalenteri ei vastannut');
		expect(vainVaroitus).not.toContain('uusin tapahtuma');

		const vainTesti = await (await fetch(`${s.url}loki?lahde=testi`)).text();
		expect(vainTesti).toContain('uusin tapahtuma');
		expect(vainTesti).not.toContain('kalenteri ei vastannut');

		// Kelvoton suodatin ei kaada näkymää eikä päädy kyselyyn.
		expect((await fetch(`${s.url}loki?taso=<script>`)).status).toBe(200);
		await s.sulje();
		db.close();
	});

	it('ajon loki ja keskustelu ovat luettavissa samasta paikasta (/ajo/:id)', async () => {
		const db = kanta();
		const s = await palvelin(db, async () => ({ ...TYHJA, teksti: 'Kirjattu.' }));
		await lomake(s.url, '/syote', { teksti: 'neuvola huomenna' });
		await kunnes(async () => (await (await fetch(s.url)).text()).includes('Kirjattu.'));

		const ajoId = Number(db.prepare('SELECT id FROM ajot ORDER BY id DESC').get()!.id);
		const sivu = await (await fetch(`${s.url}ajo/${ajoId}`)).text();
		expect(sivu).toContain('neuvola huomenna'); // keskustelu
		expect(sivu).toContain('Ajo valmis'); // koneen jälki
		expect(sivu).toContain('kesto');

		// Lokinäkymän ajo-linkki vie tänne: ilman sitä ajo-id on numero jota ei voi seurata.
		expect(await (await fetch(`${s.url}loki`)).text()).toContain(`/ajo/${ajoId}`);
		expect((await fetch(`${s.url}ajo/99999`)).status).toBe(404);
		await s.sulje();
		db.close();
	});

	it('kaatunut pyyntö kirjaa lokirivin eikä katoa 500-sivulle (§V23)', async () => {
		const db = kanta();
		const s = await palvelin(db);
		// Rikotaan luku niin että näkymä heittää: sivu näyttää virheen, mutta se häviää heti kun
		// ihminen navigoi pois — lokirivi on se joka jää.
		db.exec('DROP TABLE gemma_kutsut');
		expect((await fetch(`${s.url}kutsut`)).status).toBe(500);

		const rivi = haeLoki(db, { taso: 'virhe', lahde: 'sivu' })[0];
		expect(rivi.viesti).toContain('Pyyntö kaatui');
		expect((rivi.data as { polku: string }).polku).toBe('/kutsut');
		await s.sulje();
		db.close();
	});

	it('lokidata on dataa eikä merkkausta', async () => {
		const db = kanta();
		virhe(db, '<script>alert(1)</script>', 'viesti <img onerror=x>', { data: { paha: '</table><script>' } });
		const s = await palvelin(db);
		const html = await (await fetch(`${s.url}loki`)).text();
		expect(html).not.toContain('<script>alert(1)</script>');
		expect(html).not.toContain('<img onerror=x>');
		expect(html).toContain('&lt;script&gt;');
		await s.sulje();
		db.close();
	});

	it('§B39: yksi ajo tuottaa mitattavan määrän lokirivejä', async () => {
		const db = kanta();
		const s = await palvelin(db, async () => ({ ...TYHJA, teksti: 'ok' }));
		await lomake(s.url, '/syote', { teksti: 'yksi viesti' });
		await kunnes(async () => (await (await fetch(s.url)).text()).includes('ok'));

		const rivit = haeLoki(db, { raja: 1000 });
		// Ei tavoiteluku vaan **mittari**: jos tämä kasvaa moninkertaiseksi, lokin retentio (§B39)
		// on ratkaistava ennen kuin se on ongelma eikä sen jälkeen.
		expect(rivit.length).toBeLessThanOrEqual(6);
		expect(rivit.some((r) => r.viesti === 'Ajo valmis')).toBe(true);
		await s.sulje();
		db.close();
	});
});

describe('T36: perhenäkymä', () => {
	/** Perhe + yksi tapahtuma joka viittaa henkilöön ja paikkaan (pehmeän poiston koe). */
	function perhekanta(): Kanta {
		const db = avaaKanta(':memory:');
		kylvaPerhe(db);
		return db;
	}

	it('näyttää henkilöt, aliakset, piirteet ja paikat', async () => {
		const db = perhekanta();
		const s = await palvelin(db);
		const sivu = await (await fetch(`${s.url}perhe`)).text();
		const { henkilot, paikat } = haePerheHallinta(db);
		expect(henkilot.length).toBeGreaterThan(0);
		for (const h of henkilot) expect(sivu).toContain(escape(h.nimi));
		for (const p of paikat) expect(sivu).toContain(escape(p.nimi));
		const alias = henkilot.flatMap((h) => h.aliakset)[0];
		if (alias) expect(sivu).toContain(escape(alias.alias));
		await s.sulje();
		db.close();
	});

	it('näyttää lähteen per rivi: siemen, käsin ja malli erottuvat', async () => {
		const db = perhekanta();
		const nimi = haePerheHallinta(db).henkilot[0].nimi;
		// Mallin kirjoittama rivi ja ihmisen kirjoittama rivi samaan tauluun (§C6, §R98).
		lisaaNimimuoto(db, nimi, 'Mallinlisäämä', 'lempinimi', 'tarkennus', 'agentti');
		const s = await palvelin(db);
		await lomake(s.url, 'perhe', { toimi: 'lisaa-alias', henkilo: nimi, muoto: 'Käsinlisätty', laji: 'lempinimi' });

		const sivu = await (await fetch(`${s.url}perhe`)).text();
		// Rivi ja sen kirjaaja ovat samassa palasessa — muuten "kuka tämän lisäsi" on arvaus.
		expect(/Mallinlisäämä[\s\S]{0,200}?agentti/.test(sivu)).toBe(true);
		expect(/Käsinlisätty[\s\S]{0,200}?kasin/.test(sivu)).toBe(true);
		expect(sivu).toContain('siemen');
		await s.sulje();
		db.close();
	});

	it('kirjoittaa vain perhe-moduulin kautta ja merkitsee sivun rivin käsin tehdyksi', async () => {
		const db = perhekanta();
		const s = await palvelin(db);
		await lomake(s.url, 'perhe', { toimi: 'lisaa-henkilo', nimi: 'Uusi Lapsi', rooli: 'lapsi' });
		await lomake(s.url, 'perhe', { toimi: 'lisaa-piirre', henkilo: 'Uusi Lapsi', laji: 'harrastus', arvo: 'Sirkus' });
		await lomake(s.url, 'perhe', { toimi: 'lisaa-paikka', nimi: 'Uimahalli', laji: '' });

		const { henkilot, paikat } = haePerheHallinta(db);
		const lisatty = henkilot.find((h) => h.nimi === 'Uusi Lapsi');
		expect(lisatty?.kirjaaja).toBe('kasin');
		expect(lisatty?.piirteet[0]).toMatchObject({ laji: 'harrastus', arvo: 'Sirkus', kirjaaja: 'kasin' });
		expect(paikat.find((p) => p.nimi === 'Uimahalli')?.kirjaaja).toBe('kasin');
		await s.sulje();
		db.close();
	});

	it('poisto on pehmeä: tapahtuma säilyy ja poistettu rivi näkyy näkymässä', async () => {
		const db = perhekanta();
		const h = haePerheHallinta(db).henkilot[0];
		db.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES ('Uinti', 'ajallinen', ?)").run(
			'2099-01-01T10:00',
		);
		const tapahtumaId = Number(
			(db.prepare('SELECT last_insert_rowid() id').get() as { id: number }).id,
		);
		db.prepare('INSERT INTO tapahtuma_henkilot (tapahtuma_id, henkilo_id) VALUES (?, ?)').run(
			tapahtumaId,
			h.id,
		);

		const s = await palvelin(db);
		await lomake(s.url, 'perhe', { toimi: 'poista-henkilo', id: String(h.id) });

		expect(
			db.prepare('SELECT COUNT(*) c FROM tapahtuma_henkilot WHERE tapahtuma_id = ?').get(tapahtumaId),
		).toMatchObject({ c: 1 });
		expect(haePerheHallinta(db).henkilot.find((x) => x.id === h.id)?.aktiivinen).toBe(false);
		// Mallille tarjoiltava perhe ei näe poistettua, hallintanäkymä näkee (§R99).
		expect(haePerhe(db).henkilot.some((x) => x.id === h.id)).toBe(false);
		const sivu = await (await fetch(`${s.url}perhe`)).text();
		expect(sivu).toContain('poistettu');
		expect(sivu).toContain(escape(h.nimi));

		// Palautus kulkee saman `lisaaHenkilo`n läpi kuin luonti.
		await lomake(s.url, 'perhe', { toimi: 'lisaa-henkilo', nimi: h.nimi, rooli: h.rooli });
		expect(haePerheHallinta(db).henkilot.find((x) => x.id === h.id)?.aktiivinen).toBe(true);
		await s.sulje();
		db.close();
	});

	it('hylätty kirjoitus näkyy lomakkeen vieressä ja kirjaa lokirivin', async () => {
		const db = perhekanta();
		const [a, b] = haePerheHallinta(db).henkilot;
		const s = await palvelin(db);
		// Sama nimimuoto kahdella henkilöllä on mahdoton (portti on perhe-moduulissa, ei sivulla).
		await lomake(s.url, 'perhe', { toimi: 'lisaa-alias', henkilo: a.nimi, muoto: 'Kaksoisolento', laji: 'lempinimi' });
		const v = await lomake(s.url, 'perhe', { toimi: 'lisaa-alias', henkilo: b.nimi, muoto: 'Kaksoisolento', laji: 'lempinimi' });
		expect(v.status).toBe(303);
		const kohde = v.headers.get('location') ?? '';
		expect(kohde.startsWith('/perhe?virhe=')).toBe(true);

		const sivu = await (await fetch(new URL(kohde, s.url))).text();
		expect(sivu).toContain('Kaksoisolento');
		expect(sivu).toContain('virhe');
		// `nielty` liittää syyn viestiin, joten lokista näkee myös MIKSI kirjoitus hylättiin.
		const rivi = haeLoki(db, { raja: 50 }).find((r) =>
			r.viesti.startsWith('Perhetiedon kirjoitus hylättiin'),
		);
		expect(rivi?.taso).toBe('virhe');
		expect(rivi?.viesti).toContain('Kaksoisolento');
		await s.sulje();
		db.close();
	});

	it('escapaa perhetiedon: nimi on dataa, ei merkkausta', async () => {
		const db = perhekanta();
		const s = await palvelin(db);
		await lomake(s.url, 'perhe', { toimi: 'lisaa-henkilo', nimi: '<script>paha()</script>', rooli: 'lapsi' });
		await lomake(s.url, 'perhe', { toimi: 'lisaa-paikka', nimi: '<img src=x onerror=paha()>', laji: '' });
		const sivu = await (await fetch(`${s.url}perhe`)).text();
		expect(sivu).not.toContain('<script>paha()');
		expect(sivu).not.toContain('<img src=x');
		expect(sivu).toContain('&lt;script&gt;paha()');
		await s.sulje();
		db.close();
	});

	it('muokkaus korjaa saman rivin: tapahtumien historia korjautuu mukana (B44)', async () => {
		const db = perhekanta();
		const h = haePerheHallinta(db).henkilot[0];
		db.prepare("INSERT INTO tapahtumat (otsikko, laji, alku) VALUES ('Jumppa', 'ajallinen', ?)").run(
			'2099-03-03T10:00',
		);
		const tapahtumaId = Number(
			(db.prepare('SELECT last_insert_rowid() id').get() as { id: number }).id,
		);
		db.prepare('INSERT INTO tapahtuma_henkilot (tapahtuma_id, henkilo_id) VALUES (?, ?)').run(
			tapahtumaId,
			h.id,
		);

		const s = await palvelin(db);
		await lomake(s.url, 'perhe', {
			toimi: 'muokkaa-henkilo',
			id: String(h.id),
			nimi: 'Korjattu Nimi',
			rooli: 'aikuinen',
		});

		// Sama rivi, ei uutta: poisto+lisäys olisi jättänyt vanhan nimen tapahtumaan kiinni (§R99).
		const jalkeen = haePerheHallinta(db).henkilot.find((x) => x.id === h.id);
		expect(jalkeen).toMatchObject({ nimi: 'Korjattu Nimi', rooli: 'aikuinen', aktiivinen: true });
		expect(haePerheHallinta(db).henkilot.filter((x) => x.nimi === 'Korjattu Nimi')).toHaveLength(1);
		expect(
			db
				.prepare(
					'SELECT h.nimi FROM tapahtuma_henkilot th JOIN henkilot h ON h.id = th.henkilo_id WHERE th.tapahtuma_id = ?',
				)
				.get(tapahtumaId),
		).toMatchObject({ nimi: 'Korjattu Nimi' });

		const p = haePerheHallinta(db).paikat[0];
		await lomake(s.url, 'perhe', { toimi: 'muokkaa-paikka', id: String(p.id), nimi: 'Uusi Paikka', laji: '' });
		expect(haePerheHallinta(db).paikat.find((x) => x.id === p.id)).toMatchObject({
			nimi: 'Uusi Paikka',
			laji: null,
		});
		await s.sulje();
		db.close();
	});

	it('muokkauksen portti on perhe-moduulissa: varattu nimi hylätään näkyvästi', async () => {
		const db = perhekanta();
		const [a, b] = haePerheHallinta(db).henkilot;
		const s = await palvelin(db);
		const v = await lomake(s.url, 'perhe', {
			toimi: 'muokkaa-henkilo',
			id: String(a.id),
			nimi: b.nimi,
			rooli: a.rooli,
		});
		expect(v.headers.get('location')?.startsWith('/perhe?virhe=')).toBe(true);
		expect(haePerheHallinta(db).henkilot.find((x) => x.id === a.id)?.nimi).toBe(a.nimi);
		await s.sulje();
		db.close();
	});

	it('sivu ei kirjoita perhetauluihin ohi moduulin (§V24)', () => {
		const osumat = execSync(
			`grep -rln "INSERT INTO henkilo\\|INSERT INTO paikat\\|INSERT INTO paikka_" src/ scripts/ || true`,
			{ encoding: 'utf8' },
		)
			.split('\n')
			.filter(Boolean);
		expect(osumat).toEqual(['src/perhe.ts']);
	});
});

// ── T61: kuvan lataus chatista ──────────────────────────────────────────────
//
// Testit ajavat oman tmp-hakemistonsa (`KALENTERI_KUVAT_DIR`) eivätkä koskaan repon `kuvat/`:ia:
// ignoroimaton binääri repossa olisi julkaisuportin löytö (§V41), ja testi joka jättää kuvia
// työpuuhun tuottaa juuri sellaisia.
import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { haeAjo } from '../src/ajot.ts';

/** Pienin kelvollinen PNG (1×1). Oikeaa kuvaa ei tarvita — talletus ei tulkitse pikseleitä. */
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
	'base64',
);

function kuvakansio(): string {
	const hakemisto = mkdtempSync(join(tmpdir(), 'kalenteri-kuvat-'));
	process.env.KALENTERI_KUVAT_DIR = hakemisto;
	return hakemisto;
}

/** Rakentaa multipart-rungon käsin: testi ei saa nojata samaan koodiin jota se testaa. */
function multipart(osat: { nimi: string; arvo: string | Buffer; tiedostonimi?: string; tyyppi?: string }[]) {
	const erotin = '----kalenteritesti12345';
	const palat: Buffer[] = [];
	for (const o of osat) {
		const disp = o.tiedostonimi === undefined
			? `form-data; name="${o.nimi}"`
			: `form-data; name="${o.nimi}"; filename="${o.tiedostonimi}"`;
		const tyyppi = o.tyyppi ? `\r\nContent-Type: ${o.tyyppi}` : '';
		palat.push(Buffer.from(`--${erotin}\r\nContent-Disposition: ${disp}${tyyppi}\r\n\r\n`));
		palat.push(Buffer.isBuffer(o.arvo) ? o.arvo : Buffer.from(o.arvo));
		palat.push(Buffer.from('\r\n'));
	}
	palat.push(Buffer.from(`--${erotin}--\r\n`));
	return { runko: Buffer.concat(palat), tyyppi: `multipart/form-data; boundary=${erotin}` };
}

function laheta(url: string, osat: Parameters<typeof multipart>[0]) {
	const { runko, tyyppi } = multipart(osat);
	return fetch(new URL('/syote', url), {
		method: 'POST',
		headers: { 'content-type': tyyppi },
		body: runko,
		redirect: 'manual',
	});
}

describe('T61: kuvan lataus chatista', () => {
	it('tallentaa kuvan levylle, jonouttaa työn ja näyttää rivin virrassa', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const ajetut: string[] = [];
		// Stubattu kuva-ajo: testi ei kutsu mallia eikä verkkoa (§C7).
		const s = await kaynnistaSivu({
			db,
			portti: 0,
			osoite: '127.0.0.1',
			ajaKuva: async (polku) => {
				ajetut.push(polku);
				return { ok: true, luokka: 'tapahtumia', teksti: 'Luin kuvasta 2 tapahtumaa.', luodut: [], siirretyt: [], kestoMs: 5 };
			},
		});

		const vastaus = await laheta(s.url, [
			{ nimi: 'teksti', arvo: '' },
			{ nimi: 'kuva', arvo: PNG, tiedostonimi: 'ilmoitustaulu.png', tyyppi: 'image/png' },
		]);
		// Ajoa ei odoteta pyynnössä: vastaus on ohjaus takaisin chattiin (§V22, §C4).
		expect(vastaus.status).toBe(303);

		// (a) Kuva on levyllä sha256-nimellä, samoilla tavuilla kuin lähetettiin.
		const tiedostot = readdirSync(hakemisto);
		expect(tiedostot).toHaveLength(1);
		expect(tiedostot[0]).toMatch(/^[0-9a-f]{64}\.png$/);
		expect(readFileSync(join(hakemisto, tiedostot[0]!))).toEqual(PNG);

		// (b) Työ on jonossa kannassa — ei muistissa. Viite osoittaa levylle tallennettuun.
		const ajo = haeAjo(db, 1)!;
		expect(ajo.kuva).not.toBeNull();
		expect(ajo.kuva!.polku).toContain(ajo.kuva!.sha256);
		expect(ajo.kuva!.tavuja).toBe(PNG.byteLength);

		// (c) Rivi näkyy virrassa: tiedostonimi + tiiviste, **ei** base64:ää (§V48).
		const sivu = await (await fetch(s.url)).text();
		expect(sivu).toContain('ilmoitustaulu.png');
		expect(sivu).toContain(ajo.kuva!.sha256.slice(0, 8));
		expect(sivu).not.toContain(PNG.toString('base64'));

		// Jono ajaa työn T60:n funktiolla, levyllä olevaa polkua vasten.
		await kunnes(() => ajetut.length === 1);
		expect(ajetut[0]).toContain(ajo.kuva!.sha256);
		await kunnes(async () => (await (await fetch(s.url)).text()).includes('Luin kuvasta 2 tapahtumaa.'));

		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('sama kuva kahdesti on sama tiedosto, mutta oma ajonsa', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const s = await kaynnistaSivu({ db, portti: 0, osoite: '127.0.0.1', ajaKuva: async () => TYHJA });
		for (const nimi of ['eka.png', 'toka.png']) {
			await laheta(s.url, [{ nimi: 'kuva', arvo: PNG, tiedostonimi: nimi, tyyppi: 'image/png' }]);
		}
		// Nimi on sisällön tiiviste: uudelleenlataus ei kasvata hakemistoa.
		expect(readdirSync(hakemisto)).toHaveLength(1);
		// Ajo on silti kaksi: §C4 yksi kuva = yksi ajo, eikä jono niputa niitä.
		expect(db.prepare('SELECT COUNT(*) c FROM ajot').get()!.c).toBe(2);
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('liian iso runko on näkyvä virhe eikä katkaisu (§V50)', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const s = await kaynnistaSivu({ db, portti: 0, osoite: '127.0.0.1', ajaKuva: async () => TYHJA });
		const iso = Buffer.alloc(KUVA_RAJA + 1_000, 7);
		const vastaus = await laheta(s.url, [
			{ nimi: 'kuva', arvo: iso, tiedostonimi: 'iso.png', tyyppi: 'image/png' },
		]);
		expect(vastaus.headers.get('location')).toBe('/?virhe=iso');
		// Katkaisu näyttäisi onnistuneelta pyynnöltä jonka kuva on rikki: mitään ei jää levylle
		// eikä jonoon.
		expect(readdirSync(hakemisto)).toHaveLength(0);
		expect(db.prepare('SELECT COUNT(*) c FROM ajot').get()!.c).toBe(0);
		// Ihminen näkee syyn sivulla, ei tyhjää chattia.
		const sivu = await (await fetch(`${s.url}?virhe=iso`)).text();
		expect(sivu).toContain('liian iso');
		expect(haeLoki(db).some((r) => r.viesti.includes('ylitti rungon rajan'))).toBe(true);
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('tuntematon tiedostotyyppi ei päädy levylle eikä jonoon', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const s = await kaynnistaSivu({ db, portti: 0, osoite: '127.0.0.1', ajaKuva: async () => TYHJA });
		const vastaus = await laheta(s.url, [
			{ nimi: 'kuva', arvo: Buffer.from('%PDF-1.4'), tiedostonimi: 'juliste.pdf', tyyppi: 'application/pdf' },
		]);
		expect(vastaus.headers.get('location')).toBe('/?virhe=tyyppi');
		// Tyyppi tarkistetaan ennen kirjoitusta: hakemistoon ei jää tiedostoa jota ajo ei osaisi lukea.
		expect(readdirSync(hakemisto)).toHaveLength(0);
		expect(db.prepare('SELECT COUNT(*) c FROM ajot').get()!.c).toBe(0);
		expect(await (await fetch(`${s.url}?virhe=tyyppi`)).text()).toContain('JPEG, PNG tai WebP');
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('tekstisyöte toimii yhä — sekä multipartina että urlencodedina', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const ajetut: string[] = [];
		const s = await palvelin(db, async (teksti) => {
			ajetut.push(teksti);
			return TYHJA;
		});
		// Uusi lomake lähettää multipartina myös pelkän tekstin.
		await laheta(s.url, [{ nimi: 'teksti', arvo: 'Aatokselle hammaslääkäri torstaina' }]);
		// Vanha polku (`<noscript>`, curl) lähettää yhä urlencodedina eikä saa rikkoutua.
		await lomake(s.url, '/syote', { teksti: 'Nellille jalkapallo lauantaina' });
		await kunnes(() => ajetut.length === 2);
		expect(ajetut).toEqual(['Aatokselle hammaslääkäri torstaina', 'Nellille jalkapallo lauantaina']);
		// Kumpikaan ei ole kuva-ajo eikä jättänyt mitään levylle.
		expect(readdirSync(hakemisto)).toHaveLength(0);
		expect(haeAjo(db, 1)!.kuva).toBeNull();
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('tyhjä tiedostokenttä ei ole lataus eikä virhe', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const ajetut: string[] = [];
		const s = await palvelin(db, async (teksti) => {
			ajetut.push(teksti);
			return TYHJA;
		});
		// Selain lähettää tyhjän osan silloinkin kun ihminen ei valinnut tiedostoa.
		await laheta(s.url, [
			{ nimi: 'teksti', arvo: 'pelkkää tekstiä' },
			{ nimi: 'kuva', arvo: Buffer.alloc(0), tiedostonimi: '', tyyppi: 'application/octet-stream' },
		]);
		await kunnes(() => ajetut.length === 1);
		expect(readdirSync(hakemisto)).toHaveLength(0);
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('kuva säilyy levyllä kun ajo kaatuu (§V49)', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const s = await kaynnistaSivu({
			db,
			portti: 0,
			osoite: '127.0.0.1',
			ajaKuva: async () => {
				throw new Error('connection error: isomankeli nukkuu');
			},
		});
		await laheta(s.url, [{ nimi: 'kuva', arvo: PNG, tiedostonimi: 'juliste.png', tyyppi: 'image/png' }]);
		await kunnes(() => haeAjo(db, 1)?.tila === 'kaatui');
		const ajo = haeAjo(db, 1)!;
		// Uudelleenajo (T62) tarvitsee sekä viitteen rivillä että tavut levyllä — nukkuva kone
		// on odotettu tila, ei syy vaatia uutta latausta puhelimesta.
		expect(ajo.kuva).not.toBeNull();
		expect(existsSync(join(hakemisto, `${ajo.kuva!.sha256}.png`))).toBe(true);
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('lomakkeessa on tiedostokenttä joka avaa puhelimen kameran', async () => {
		const db = kanta();
		const s = await palvelin(db);
		const sivu = await (await fetch(s.url)).text();
		expect(sivu).toContain('enctype="multipart/form-data"');
		// `accept="image/*"` on se mikä puhelimessa tarjoaa kameran tiedostoselaimen rinnalla.
		expect(sivu).toContain('type="file" name="kuva" accept="image/*"');
		await s.sulje();
		db.close();
	});
});

// ── T62: epäonnistuminen näkyy ja on toistettavissa ─────────────────────────
//
// Kolme näkyvää luokkaa (§V47) tulevat ajokerrokselta valmiina — testi stubbaa luokan eikä
// päättele sitä sivulla (§C2). Testattava asia on **näkyykö se ihmiselle ja pääseekö samaa
// kuvaa ajamaan uudelleen ilman uutta latausta** (§C8, §V49).
describe('T62: epäonnistunut kuva-ajo virrassa', () => {
	async function lataaKuva(
		db: Kanta,
		ajaKuva: (polku: string) => Promise<AjoYhteenveto>,
		ajetut: string[] = [],
	) {
		const s = await kaynnistaSivu({
			db,
			portti: 0,
			osoite: '127.0.0.1',
			ajaKuva: async (polku) => {
				ajetut.push(polku);
				return await ajaKuva(polku);
			},
		});
		await laheta(s.url, [{ nimi: 'kuva', arvo: PNG, tiedostonimi: 'juliste.png', tyyppi: 'image/png' }]);
		return s;
	}

	it('tyhjä ajo näkyy ihmisen kielellä ja tarjoaa uudelleenajon', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const s = await lataaKuva(db, async () => ({
			ok: true,
			luokka: 'tyhja',
			teksti: 'En saanut tästä kuvasta yhtään tapahtumaa irti.',
			luodut: [],
			siirretyt: [],
			kestoMs: 5,
		}));
		await kunnes(() => haeAjo(db, 1)?.tila === 'valmis');
		// Luokka on kannassa, ei jonon muistissa: sivun uudelleenlataus näyttää saman.
		expect(haeAjo(db, 1)!.luokka).toBe('tyhja');
		const sivu = await (await fetch(s.url)).text();
		expect(sivu).toContain('En saanut tästä kuvasta yhtään tapahtumaa irti.');
		expect(sivu).toContain('action="/uudelleen"');
		expect(sivu).toContain('Yritä uudelleen');
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('virhe kertoo nukkuvasta koneesta eri tavalla kuin rikkinäisestä tiedostosta', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const s = await lataaKuva(db, async () => ({
			ok: false,
			luokka: 'virhe',
			teksti: 'En saanut yhteyttä malliin — isomankeli voi nukkua. Kuva on tallessa, yritä uudelleen hetken päästä.',
			luodut: [],
			siirretyt: [],
			kestoMs: 5,
		}));
		await kunnes(() => haeAjo(db, 1)?.tila === 'valmis');
		expect(haeAjo(db, 1)!.luokka).toBe('virhe');
		const sivu = await (await fetch(s.url)).text();
		expect(sivu).toContain('isomankeli voi nukkua');
		// Sama rivi ei saa väittää tiedostoa rikkinäiseksi: syy erottaa nämä kaksi (§C8).
		expect(sivu).not.toContain('En osaa lukea tämän tyyppistä tiedostoa');
		expect(sivu).toContain('Yritä uudelleen');
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('kaatunut kuva-ajo on yhtä lailla näkyvä virhe ja uudelleenajettava (§V47)', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const s = await lataaKuva(db, async () => {
			throw new Error('connection error: isomankeli nukkuu');
		});
		await kunnes(() => haeAjo(db, 1)?.tila === 'kaatui');
		expect(haeAjo(db, 1)!.luokka).toBe('virhe');
		const sivu = await (await fetch(s.url)).text();
		expect(sivu).toContain('Yritä uudelleen');
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('uudelleenajo ajaa saman levyllä olevan kuvan ilman uutta latausta (§V49)', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const ajetut: string[] = [];
		let luokka: 'virhe' | 'tapahtumia' = 'virhe';
		const s = await lataaKuva(
			db,
			async () =>
				luokka === 'virhe'
					? { ok: false, luokka: 'virhe', teksti: 'Kuvan ajo ei onnistunut.', luodut: [], siirretyt: [], kestoMs: 1 }
					: { ok: true, luokka: 'tapahtumia', teksti: 'Luin kuvasta 2 tapahtumaa.', luodut: [], siirretyt: [], kestoMs: 1 },
			ajetut,
		);
		await kunnes(() => haeAjo(db, 1)?.tila === 'valmis');
		luokka = 'tapahtumia';

		const vastaus = await lomake(s.url, '/uudelleen', { id: '1' });
		expect(vastaus.status).toBe(303);
		await kunnes(() => haeAjo(db, 2)?.tila === 'valmis');

		// Uusi ajo, sama kuva: ei uutta tiedostoa levylle eikä uutta latausta selaimesta.
		expect(readdirSync(hakemisto)).toHaveLength(1);
		expect(ajetut).toHaveLength(2);
		expect(ajetut[0]).toBe(ajetut[1]);
		const uusi = haeAjo(db, 2)!;
		expect(uusi.uudelleenAjosta).toBe(1);
		expect(uusi.kuva!.sha256).toBe(haeAjo(db, 1)!.kuva!.sha256);
		expect(uusi.luokka).toBe('tapahtumia');

		// Vanha epäonnistuminen jää historiaan, mutta nappia ei enää tarjota: sama kuva ei saa
		// lähteä ajoon kolmatta kertaa vahingossa.
		const sivu = await (await fetch(s.url)).text();
		expect(sivu).toContain('Luin kuvasta 2 tapahtumaa.');
		expect(sivu).toContain('Kuvan ajo ei onnistunut.');
		expect(sivu).not.toContain('Yritä uudelleen');
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('uudelleenajo ilman tiedostoa on näkyvä virhe, ei uusi epäonnistuva ajo', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const s = await lataaKuva(db, async () => ({
			ok: false,
			luokka: 'virhe',
			teksti: 'Kuvan ajo ei onnistunut.',
			luodut: [],
			siirretyt: [],
			kestoMs: 1,
		}));
		await kunnes(() => haeAjo(db, 1)?.tila === 'valmis');
		// Kuva katoaa levyltä (siivous, hakemiston vaihto): viite jää riville.
		rmSync(join(hakemisto, `${haeAjo(db, 1)!.kuva!.sha256}.png`));

		const vastaus = await lomake(s.url, '/uudelleen', { id: '1' });
		expect(vastaus.headers.get('location')).toBe('/?virhe=puuttuu');
		expect(haeAjo(db, 2)).toBeUndefined();
		const sivu = await (await fetch(`${s.url}?virhe=puuttuu`)).text();
		expect(sivu).toContain('Kuvaa ei löydy enää levyltä');
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('pitkä odotus kertoo herätyksestä eikä näytä jumilta (§B64)', async () => {
		const db = kanta();
		const s = await palvelin(db);
		// Kuva-ajo kesken jo minuutin: nukkuvan isomankelin herätys on juuri tämä tila.
		db.prepare(
			"INSERT INTO ajot (teksti, kuva_polku, kuva_sha256, kuva_tavuja, tila, alkoi_at) VALUES ('Kuva: juliste.png (abc12345…)', 'kuvat/abc.png', 'abc', 10, 'kesken', datetime('now', '-60 seconds'))",
		).run();
		const virta = await (await fetch(`${s.url}virta`)).text();
		expect(virta).toContain('Luen kuvaa');
		expect(virta).toContain('herätys on käynnissä');
		expect(virta).toContain('Kuva on tallessa');

		// Tuore ajo ei saa näyttää nukkuvalta: hereillä oleva kone vastaa sekunneissa.
		db.prepare("UPDATE ajot SET alkoi_at = datetime('now')").run();
		const tuore = await (await fetch(`${s.url}virta`)).text();
		expect(tuore).toContain('Luen kuvaa');
		expect(tuore).not.toContain('herätys on käynnissä');
		await s.sulje();
		db.close();
	});
});

// ── T65: kuva + saateteksti ovat yksi ajo (§B66) ───────────────────────────
//
// Ennen tätä sama lähetys tuotti kaksi ajoa: teksti tekstiputkeen ilman kuvaa ja kuva mallille
// ilman tarkennusta. Testattava asia on että **lähetys = työ**, ja että saate säilyy kone-kenttänä
// näyttötekstin rinnalla eikä sen sisässä.
describe('T65: kuvan saateteksti chatista', () => {
	it('kuva + teksti on yksi ajo jonka saate on se teksti', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const tekstiajot: string[] = [];
		const s = await kaynnistaSivu({
			db,
			portti: 0,
			osoite: '127.0.0.1',
			aja: async (teksti) => {
				tekstiajot.push(teksti);
				return TYHJA;
			},
			ajaKuva: async () => ({ ok: true, luokka: 'tapahtumia', teksti: 'Luin kuvasta 1 tapahtuman.', luodut: [], siirretyt: [], kestoMs: 1 }),
		});
		await laheta(s.url, [
			{ nimi: 'teksti', arvo: 'tämä on Aatoksen ryhmän juttu' },
			{ nimi: 'kuva', arvo: PNG, tiedostonimi: 'ilmoitustaulu.png', tyyppi: 'image/png' },
		]);
		await kunnes(() => haeAjo(db, 1)?.tila === 'valmis');

		// Yksi ajo, ei kaksi: saate ei ole oma työnsä eikä päädy tekstiputkeen.
		expect(db.prepare('SELECT COUNT(*) c FROM ajot').get()!.c).toBe(1);
		expect(tekstiajot).toEqual([]);
		const ajo = haeAjo(db, 1)!;
		expect(ajo.kuva).not.toBeNull();
		expect(ajo.saate).toBe('tämä on Aatoksen ryhmän juttu');
		// Näyttöteksti pysyy kuvarivinä: saate on sen rinnalla, ei sen sisässä.
		expect(ajo.teksti).toContain('ilmoitustaulu.png');
		expect(ajo.teksti).not.toContain('Aatoksen');

		// Virrassa ihminen näkee molemmat.
		const sivu = await (await fetch(s.url)).text();
		expect(sivu).toContain('ilmoitustaulu.png');
		expect(sivu).toContain('tämä on Aatoksen ryhmän juttu');
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('pelkkä kuva jättää saatteen nulliksi, pelkkä teksti on yhä tekstiajo', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const tekstiajot: string[] = [];
		const s = await kaynnistaSivu({
			db,
			portti: 0,
			osoite: '127.0.0.1',
			aja: async (teksti) => {
				tekstiajot.push(teksti);
				return TYHJA;
			},
			ajaKuva: async () => TYHJA,
		});
		await laheta(s.url, [{ nimi: 'kuva', arvo: PNG, tiedostonimi: 'juliste.png', tyyppi: 'image/png' }]);
		await laheta(s.url, [{ nimi: 'teksti', arvo: 'Nellille jalkapallo lauantaina' }]);
		await kunnes(() => tekstiajot.length === 1);
		expect(haeAjo(db, 1)!.saate).toBeNull();
		expect(haeAjo(db, 2)!.kuva).toBeNull();
		expect(tekstiajot).toEqual(['Nellille jalkapallo lauantaina']);
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('uudelleenajo ajaa saman kuvan ja saman saatteen (T62 + T65)', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const s = await kaynnistaSivu({
			db,
			portti: 0,
			osoite: '127.0.0.1',
			ajaKuva: async () => ({ ok: false, luokka: 'virhe', teksti: 'Kuvan ajo ei onnistunut.', luodut: [], siirretyt: [], kestoMs: 1 }),
		});
		await laheta(s.url, [
			{ nimi: 'teksti', arvo: 'Aatoksen ryhmä' },
			{ nimi: 'kuva', arvo: PNG, tiedostonimi: 'juliste.png', tyyppi: 'image/png' },
		]);
		await kunnes(() => haeAjo(db, 1)?.tila === 'valmis');
		await lomake(s.url, '/uudelleen', { id: '1' });
		await kunnes(() => haeAjo(db, 2)?.tila === 'valmis');
		// Sama kuva ilman saatetta olisi eri työ kuin alkuperäinen.
		expect(haeAjo(db, 2)!.saate).toBe('Aatoksen ryhmä');
		expect(haeAjo(db, 2)!.kuva!.sha256).toBe(haeAjo(db, 1)!.kuva!.sha256);
		expect(readdirSync(hakemisto)).toHaveLength(1);
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});

	it('saate on dataa eikä merkkausta', async () => {
		const hakemisto = kuvakansio();
		const db = kanta();
		const s = await kaynnistaSivu({
			db,
			portti: 0,
			osoite: '127.0.0.1',
			ajaKuva: async () => TYHJA,
		});
		await laheta(s.url, [
			{ nimi: 'teksti', arvo: '<img src=x onerror="alert(1)"> <script>paha()</script>' },
			{ nimi: 'kuva', arvo: PNG, tiedostonimi: 'juliste.png', tyyppi: 'image/png' },
		]);
		await kunnes(() => haeAjo(db, 1)?.tila === 'valmis');
		const sivu = await (await fetch(s.url)).text();
		expect(sivu).not.toContain('<img src=x');
		expect(sivu).not.toContain('<script>paha()');
		expect(sivu).toContain('&lt;img src=x');
		await s.sulje();
		db.close();
		rmSync(hakemisto, { recursive: true, force: true });
	});
});
