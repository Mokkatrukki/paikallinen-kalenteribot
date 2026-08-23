// T56: kuittausnäkymä. Testit ajavat `:memory:`-kantaa vasten ilman mallia ja ilman kiinteää
// porttia (§V3). Testattava on että **ihmisen päätös kulkee `src/kuittaus.ts`:n läpi** ja että
// näkymä näyttää sen mitä ilman päätöstä ei voi tehdä — ei se miltä se näyttää.
import { describe, expect, it } from 'vitest';
import { avaaKanta } from '../src/kanta.ts';
import { kaynnistaSivu } from '../src/sivu.ts';
import { luoEhdotukset, haeEhdotus, haeAvoimet, type JulisteRivi } from '../src/ehdotukset.ts';
import { haePerhe, kylvaPerhe } from '../src/perhe.ts';
import { haeLahitapahtumat } from '../src/tapahtumat.ts';
import { haeVientiin } from '../src/ics.ts';
import { lisaaKeskustelu, luoAjo, merkitseLuokka } from '../src/ajot.ts';

type Kanta = ReturnType<typeof avaaKanta>;

const KUVA = { polku: 'kuvat/abc123.jpg', sha256: 'abc123', tavuja: 4096 };
const VIITE = new Date('2026-06-01T12:00:00');

function kanta(): Kanta {
	const db = avaaKanta(':memory:');
	kylvaPerhe(db);
	return db;
}

function palvelin(db: Kanta) {
	return kaynnistaSivu({ db, portti: 0, osoite: '127.0.0.1' });
}

function rivi(yli: Partial<JulisteRivi> = {}): JulisteRivi {
	return {
		otsikko: 'Kesäteatteri',
		alku: '2026-06-12T19:00',
		loppu: '2026-06-12T20:15',
		paikka: 'Kesäpuisto',
		kokopaiva: false,
		henkilo: null,
		...yli,
	} as JulisteRivi;
}

function ehdotus(db: Kanta, yli: Partial<JulisteRivi> = {}, kysymykset: string[] = []) {
	return luoEhdotukset(db, [rivi(yli)], { kuva: KUVA, kysymykset })[0]!;
}

function laheta(url: string, kentat: Record<string, string> | URLSearchParams) {
	return fetch(new URL('/ehdotus', url), {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams(kentat as Record<string, string>),
		redirect: 'manual',
	});
}

describe('kuittausnäkymä', () => {
	it('listaa avoimet ehdotukset kuvineen ja kysymyksineen', async () => {
		const db = kanta();
		ehdotus(db, {}, ['loppuaika puuttuu julisteesta']);
		const s = await palvelin(db);
		const sivu = await (await fetch(`${s.url}ehdotukset`)).text();
		expect(sivu).toContain('Kesäteatteri');
		expect(sivu).toContain('abc123.jpg');
		expect(sivu).toContain('loppuaika puuttuu julisteesta');
		// "Mitä malli luki" sisältää myös sen mitä kuittaus ei vie tapahtumaan (§B72).
		expect(sivu).toContain('Kesäpuisto');
		await s.sulje();
	});

	it('duplikaattimerkintä näkyy eikä rivi katoa listalta (§C8)', async () => {
		const db = kanta();
		const e = ehdotus(db, { duplikaatti: 'tapahtuma 12' } as Partial<JulisteRivi>);
		const s = await palvelin(db);
		const sivu = await (await fetch(`${s.url}ehdotukset`)).text();
		expect(sivu).toContain('tapahtuma 12');
		expect(sivu).toContain('jo tiedossa');
		// Merkintä ei ole tila: rivi on yhä avoin ja kuitattavissa.
		expect(haeEhdotus(db, e.id)!.tila).toBe('avoin');
		expect(sivu).toContain(`value="${e.id}"`);
		await s.sulje();
	});

	it('kuittaus luo tapahtuman ja rivi poistuu avoimista', async () => {
		const db = kanta();
		const e = ehdotus(db);
		const s = await palvelin(db);
		const v = await laheta(s.url, {
			toimi: 'kuittaa',
			id: String(e.id),
			otsikko: 'Kesäteatteri',
			alku: '2026-06-12T19:00',
			loppu: '2026-06-12T20:15',
		});
		expect(v.status).toBe(303);
		expect(haeEhdotus(db, e.id)!.tila).toBe('kuitattu');
		const tapahtumat = haeLahitapahtumat(db, { viite: VIITE });
		expect(tapahtumat.map((t) => t.otsikko)).toEqual(['Kesäteatteri']);
		// §V37: vasta kuittaus vie rivin ICS-vientiin.
		expect(haeVientiin(db)).toHaveLength(1);
		expect(haeAvoimet(db)).toHaveLength(0);
		await s.sulje();
	});

	it('ihmisen korjaus voittaa mallin kentän, ja henkilön voi lisätä käsin (§B69)', async () => {
		const db = kanta();
		const e = ehdotus(db, { henkilo: null });
		const kohde = haePerhe(db).henkilot.find((h) => h.rooli === 'lapsi')!;
		const s = await palvelin(db);
		const runko = new URLSearchParams({
			toimi: 'kuittaa',
			id: String(e.id),
			otsikko: 'Kesäteatteri, ensi-ilta',
			alku: '2026-06-13T18:00',
			loppu: '',
		});
		runko.append('henkilot', kohde.nimi);
		await laheta(s.url, runko);
		const [t] = haeLahitapahtumat(db, { viite: VIITE });
		expect(t!.otsikko).toBe('Kesäteatteri, ensi-ilta');
		expect(t!.alku).toBe('2026-06-13T18:00');
		// Tyhjä kenttä tarkoittaa "ei loppuaikaa", ei "älä koske".
		expect(t!.loppu).toBeNull();
		expect(t!.henkilot).toEqual([kohde.nimi]);
		await s.sulje();
	});

	it('päivätön ehdotus palautuu kysymyksenä samalle kortille, ei virhesivuna (§C7)', async () => {
		const db = kanta();
		const e = ehdotus(db, { alku: null, loppu: null });
		const s = await palvelin(db);
		const v = await laheta(s.url, { toimi: 'kuittaa', id: String(e.id), otsikko: 'Kesäteatteri', alku: '' });
		expect(v.status).toBe(303);
		expect(v.headers.get('location')).toContain('/ehdotukset?id=');
		expect(haeEhdotus(db, e.id)!.tila).toBe('avoin');
		const sivu = await (await fetch(new URL(v.headers.get('location')!, s.url))).text();
		expect(sivu).toContain('alkuaika');
		await s.sulje();
	});

	it('toistuva sarja vaatii rakenteisen säännön ihmiseltä, ei koodin tulkintaa mallin tekstistä (§V40)', async () => {
		const db = kanta();
		const e = ehdotus(db, {
			otsikko: 'Tanssit',
			alku: '2026-06-08T17:45',
			loppu: null,
			toistuu: 'viikoittain',
			viikonpaiva: 'ma',
			ensimmainen_kerta: '2026-06-08T17:45',
			toisto_loppu: '2026-08-31',
		});
		const s = await palvelin(db);
		// Ilman toistokenttiä kuittaus ei mene läpi — sarja ilman loppuehtoa on ikuinen.
		const eka = await laheta(s.url, { toimi: 'kuittaa', id: String(e.id), otsikko: 'Tanssit', alku: '2026-06-08T17:45' });
		expect(eka.headers.get('location')).toContain('virhe=');
		expect(haeEhdotus(db, e.id)!.tila).toBe('avoin');

		const runko = new URLSearchParams({
			toimi: 'kuittaa',
			id: String(e.id),
			otsikko: 'Tanssit',
			alku: '2026-06-08T17:45',
			taajuus: 'WEEKLY',
			vali: '1',
			loppuehto: 'pvm',
			loppuarvo: '2026-08-31',
		});
		runko.append('viikonpaivat', 'MO');
		await laheta(s.url, runko);
		expect(haeEhdotus(db, e.id)!.tila).toBe('kuitattu');
		const [t] = haeLahitapahtumat(db, { viite: VIITE });
		expect(t!.toisto).toContain('viikoittain');
		await s.sulje();
	});

	it('hylkäys säilyttää rivin ja se näkyy ratkaistuissa', async () => {
		const db = kanta();
		const e = ehdotus(db);
		const s = await palvelin(db);
		await laheta(s.url, { toimi: 'hylkaa', id: String(e.id) });
		const jaljella = haeEhdotus(db, e.id)!;
		// Korjausmuisti on arvokkain yksittäinen datapiste: hylätty rivi säilyttää sen mitä
		// malli luki, eikä hylkäys saa hävittää sitä.
		expect(jaljella.tila).toBe('hylatty');
		expect(jaljella.raaka).toMatchObject({ otsikko: 'Kesäteatteri' });
		expect(haeLahitapahtumat(db, { viite: VIITE })).toHaveLength(0);
		const sivu = await (await fetch(`${s.url}ehdotukset`)).text();
		expect(sivu).toContain('Ratkaistut');
		expect(sivu).toContain('hylätty');
		await s.sulje();
	});

	it('jo ratkaistu rivi ei kuittaudu toiseen kertaan', async () => {
		const db = kanta();
		const e = ehdotus(db);
		const s = await palvelin(db);
		const kentat = { toimi: 'kuittaa', id: String(e.id), otsikko: 'Kesäteatteri', alku: '2026-06-12T19:00' };
		await laheta(s.url, kentat);
		const toinen = await laheta(s.url, kentat);
		expect(toinen.status).toBe(303);
		expect(toinen.headers.get('location')).toContain('virhe=');
		// Toinen kuittaus loisi toisen tapahtuman samasta rivistä.
		expect(haeLahitapahtumat(db, { viite: VIITE })).toHaveLength(1);
		await s.sulje();
	});

	it('onnistunut kuva-ajo tarjoaa chatissa polun kuittaukseen (§C8)', async () => {
		const db = kanta();
		const ajo = luoAjo(db, 'kuva.jpg', KUVA);
		merkitseLuokka(db, ajo.id, 'tapahtumia');
		lisaaKeskustelu(db, { ajoId: ajo.id, rooli: 'malli', teksti: 'Luin kuvasta 1 tapahtuman.' });
		const s = await palvelin(db);
		const chat = await (await fetch(s.url)).text();
		expect(chat).toContain('/ehdotukset');
		await s.sulje();
	});

	it('sivu ei kirjoita tapahtumaa ohi kuittauspolun', async () => {
		const lahde = await import('node:fs').then((fs) =>
			fs.readFileSync(new URL('../src/sivu.ts', import.meta.url), 'utf8'),
		);
		// §V1: kirjoitus kulkee putken portin läpi, ja kuittaus on sen kutsuja.
		expect(lahde).toContain('kuittaaEhdotus(db, id, kuittausMuutokset(runko))');
		expect(lahde).not.toContain('INSERT INTO tapahtumat');
	});

	it('mallin teksti escapataan: otsikko ja duplikaattiviittaus ovat dataa', async () => {
		const db = kanta();
		ehdotus(db, {
			otsikko: '<script>alert(1)</script>',
			duplikaatti: '<img src=x onerror=alert(2)>',
		} as Partial<JulisteRivi>);
		const s = await palvelin(db);
		const sivu = await (await fetch(`${s.url}ehdotukset`)).text();
		expect(sivu).not.toContain('<script>alert(1)</script>');
		expect(sivu).not.toContain('<img src=x onerror');
		expect(sivu).toContain('&lt;script&gt;');
		await s.sulje();
	});
});
