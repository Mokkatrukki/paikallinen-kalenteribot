import { describe, expect, it } from 'vitest';
import { ajaMigraatiot, avaaKanta } from '../src/kanta.ts';
import {
	aloitaAjo,
	haeAjo,
	haeKeskustelu,
	keskenOleva,
	lisaaKeskustelu,
	luoAjo,
	merkitseKatkenneet,
	paataAjo,
	seuraavaJonosta,
} from '../src/ajot.ts';
import { haeLoki, info, loki, lokinLahteet, nielty, virhe } from '../src/loki.ts';

function kanta() {
	return avaaKanta(':memory:');
}

describe('migraatio 007', () => {
	it('luo keskustelun, ajot ja lokin', () => {
		const db = kanta();
		const taulut = db
			.prepare("SELECT name FROM sqlite_master WHERE type='table'")
			.all()
			.map((r) => String(r.name));
		for (const t of ['ajot', 'keskustelu', 'loki']) expect(taulut).toContain(t);
		db.close();
	});

	it('on idempotentti: toinen ajo ei muuta skeemaa eikä heitä', () => {
		const db = kanta();
		const ennen = db.prepare('SELECT name, sql FROM sqlite_master ORDER BY name').all();
		// Ajetaan migraatiot uudestaan samaan kantaan: kahdesti ajettu migraatio ei saa muuttaa
		// mitään eikä heittää.
		expect(ajaMigraatiot(db)).toEqual([]);
		expect(db.prepare('SELECT versio FROM schema_migrations WHERE versio = 7').all().length).toBe(1);
		expect(db.prepare('SELECT name, sql FROM sqlite_master ORDER BY name').all()).toEqual(ennen);
		db.close();
	});

	it('ei salli mahdotonta tilaa, roolia eikä tasoa', () => {
		const db = kanta();
		expect(() => db.prepare("INSERT INTO ajot (teksti, tila) VALUES ('x', 'lentaa')").run()).toThrow();
		expect(() =>
			db.prepare("INSERT INTO keskustelu (rooli, teksti) VALUES ('koira', 'x')").run(),
		).toThrow();
		expect(() =>
			db.prepare("INSERT INTO loki (taso, lahde, viesti) VALUES ('kohtalokas', 'x', 'y')").run(),
		).toThrow();
		db.close();
	});

	it('indeksoi lokin uusimman ja suodatuksen niin ettei kysely skannaa koko taulua', () => {
		const db = kanta();
		for (let i = 0; i < 50; i++) info(db, i % 2 ? 'sivu' : 'vienti', `rivi ${i}`);
		const suunnitelma = db
			.prepare("EXPLAIN QUERY PLAN SELECT * FROM loki WHERE taso = 'virhe' ORDER BY id DESC LIMIT 20")
			.all()
			.map((r) => String(r.detail))
			.join(' ');
		expect(suunnitelma).toContain('idx_loki_taso');
		expect(suunnitelma).not.toContain('SCAN loki');
		db.close();
	});
});

describe('ajon elinkaari', () => {
	it('luo ajon jonoon ja ihmisen puheenvuoron samalla kertaa', () => {
		const db = kanta();
		const ajo = luoAjo(db, 'Aatos hammaslääkäriin tiistaina');
		expect(ajo.tila).toBe('jonossa');
		const virta = haeKeskustelu(db);
		expect(virta.map((r) => [r.rooli, r.teksti])).toEqual([
			['ihminen', 'Aatos hammaslääkäriin tiistaina'],
		]);
		expect(virta[0]!.ajo_id).toBe(ajo.id);
		db.close();
	});

	it('nostaa jonosta vanhimman ensin ja vain kerran', () => {
		const db = kanta();
		const a = luoAjo(db, 'eka');
		const b = luoAjo(db, 'toka');
		expect(seuraavaJonosta(db)!.id).toBe(a.id);
		expect(aloitaAjo(db, a.id)).toBe(true);
		// Toinen nosto samalle riville ei onnistu: ehto on WHERE-lauseessa.
		expect(aloitaAjo(db, a.id)).toBe(false);
		expect(keskenOleva(db)!.id).toBe(a.id);
		expect(seuraavaJonosta(db)!.id).toBe(b.id);
		db.close();
	});

	it('päättää ajon lopputilaan ja säilyttää virheen', () => {
		const db = kanta();
		const a = luoAjo(db, 'x');
		aloitaAjo(db, a.id);
		paataAjo(db, a.id, 'kaatui', 'isomankeli nukkuu');
		const jalkeen = haeAjo(db, a.id)!;
		expect(jalkeen.tila).toBe('kaatui');
		expect(jalkeen.virhe).toBe('isomankeli nukkuu');
		expect(jalkeen.paattyi_at).not.toBeNull();
		expect(keskenOleva(db)).toBeUndefined();
		db.close();
	});

	it('merkitsee käynnistyksessä kesken jääneet katkenneiksi', () => {
		const db = kanta();
		const a = luoAjo(db, 'x');
		aloitaAjo(db, a.id);
		const jonossa = luoAjo(db, 'y');
		expect(merkitseKatkenneet(db)).toBe(1);
		expect(haeAjo(db, a.id)!.tila).toBe('katkesi');
		expect(haeAjo(db, a.id)!.virhe).toContain('uudelleen');
		// Jonossa odottava EI katkea — se ei ole vielä ehtinyt alkaa.
		expect(haeAjo(db, jonossa.id)!.tila).toBe('jonossa');
		db.close();
	});

	it('ei jätä ajoa ilman lopputilaa vaikka keskustelu kirjoitettaisiin kesken', () => {
		const db = kanta();
		const a = luoAjo(db, 'x');
		aloitaAjo(db, a.id);
		lisaaKeskustelu(db, { ajoId: a.id, rooli: 'kysymys', teksti: 'Kumpaa lasta tarkoitat?' });
		lisaaKeskustelu(db, { ajoId: a.id, rooli: 'vastaus', teksti: 'Nelliä' });
		paataAjo(db, a.id, 'valmis');
		const roolit = haeKeskustelu(db, { ajoId: a.id }).map((r) => r.rooli);
		expect(roolit).toEqual(['ihminen', 'kysymys', 'vastaus']);
		db.close();
	});

	it('sallii järjestelmärivin ilman ajoa', () => {
		const db = kanta();
		lisaaKeskustelu(db, { rooli: 'jarjestelma', teksti: 'Palvelu käynnistyi' });
		expect(haeKeskustelu(db)[0]!.ajo_id).toBeNull();
		db.close();
	});

	it('viittaus olemattomaan ajoon heittää', () => {
		const db = kanta();
		expect(() =>
			db.prepare("INSERT INTO keskustelu (ajo_id, rooli, teksti) VALUES (999, 'malli', 'x')").run(),
		).toThrow();
		db.close();
	});
});

describe('ajon poisto', () => {
	it('vie keskustelun mukanaan mutta jättää lokin todisteeksi', () => {
		const db = kanta();
		const a = luoAjo(db, 'x');
		lisaaKeskustelu(db, { ajoId: a.id, rooli: 'malli', teksti: 'tehty' });
		info(db, 'ajojono', 'ajo alkoi', { ajoId: a.id });
		db.prepare('DELETE FROM ajot WHERE id = ?').run(a.id);

		expect(haeKeskustelu(db, { ajoId: a.id })).toEqual([]);
		const rivit = haeLoki(db);
		expect(rivit.length).toBe(1);
		expect(rivit[0]!.ajo_id).toBeNull();
		db.close();
	});
});

describe('loki', () => {
	it('suodattaa tasolla, lähteellä ja ajolla, uusin ensin', () => {
		const db = kanta();
		const a = luoAjo(db, 'x');
		info(db, 'sivu', 'yksi');
		virhe(db, 'vienti', 'kaksi', { ajoId: a.id });
		info(db, 'vienti', 'kolme');

		expect(haeLoki(db).map((r) => r.viesti)).toEqual(['kolme', 'kaksi', 'yksi']);
		expect(haeLoki(db, { taso: 'virhe' }).map((r) => r.viesti)).toEqual(['kaksi']);
		expect(haeLoki(db, { lahde: 'vienti' }).map((r) => r.viesti)).toEqual(['kolme', 'kaksi']);
		expect(haeLoki(db, { ajoId: a.id }).map((r) => r.viesti)).toEqual(['kaksi']);
		expect(lokinLahteet(db)).toEqual(['sivu', 'vienti']);
		db.close();
	});

	it('tallentaa rakenteisen datan ja palauttaa sen jäsennettynä', () => {
		const db = kanta();
		loki(db, 'info', 'vienti', 'vienti ok', { data: { tapahtumaId: 7, kestoMs: 120 } });
		expect(haeLoki(db)[0]!.data).toEqual({ tapahtumaId: 7, kestoMs: 120 });
		db.close();
	});

	it('nielty virhe kirjaa syyn eikä heitä', () => {
		const db = kanta();
		expect(() => nielty(db, 'sivu', 'vienti epäonnistui', new Error('ECONNREFUSED'))).not.toThrow();
		const rivi = haeLoki(db)[0]!;
		expect(rivi.taso).toBe('virhe');
		expect(rivi.viesti).toContain('ECONNREFUSED');
		expect((rivi.data as { virhe: string }).virhe).toBe('ECONNREFUSED');
		db.close();
	});

	it('ei kaada kutsujaa jos kirjoitus kantaan epäonnistuu', () => {
		const db = kanta();
		db.close();
		expect(() => info(db, 'sivu', 'kanta on kiinni')).not.toThrow();
	});
});

describe('migraatio 009: kuvaviite ajorivillä', () => {
	it('lisää kuvasarakkeet ajot-tauluun', () => {
		const db = kanta();
		const sarakkeet = db
			.prepare('SELECT name FROM pragma_table_info(?)')
			.all('ajot')
			.map((r) => String(r.name));
		for (const s of ['kuva_polku', 'kuva_sha256', 'kuva_tavuja']) expect(sarakkeet).toContain(s);
		db.close();
	});

	it('on idempotentti: toinen ajo ei muuta skeemaa eikä heitä', () => {
		const db = kanta();
		const ennen = db.prepare('SELECT name, sql FROM sqlite_master ORDER BY name').all();
		expect(ajaMigraatiot(db)).toEqual([]);
		expect(db.prepare('SELECT versio FROM schema_migrations WHERE versio = 9').all().length).toBe(1);
		expect(db.prepare('SELECT name, sql FROM sqlite_master ORDER BY name').all()).toEqual(ennen);
		db.close();
	});

	it('tekstiajon kuvaviite on null — vanha kutsumuoto ei muutu', () => {
		const db = kanta();
		const ajo = luoAjo(db, 'Aatokselle hammaslääkäri torstaina');
		expect(ajo.kuva).toBeNull();
		expect(haeAjo(db, ajo.id)!.kuva).toBeNull();
		db.close();
	});

	it('kuva-ajo kantaa viitteen ja säilyttää tekstin ihmiselle näytettävänä', () => {
		const db = kanta();
		const kuva = { polku: 'kuvat/abc123.jpg', sha256: 'abc123', tavuja: 45678 };
		const ajo = luoAjo(db, 'Kuva: ilmoitustaulu.jpg', kuva);
		expect(ajo.kuva).toEqual(kuva);
		// Teksti on yhä se mitä virta renderöi: viite on kone-kenttä sen rinnalla, ei korvaaja.
		expect(ajo.teksti).toBe('Kuva: ilmoitustaulu.jpg');
		expect(haeKeskustelu(db, { ajoId: ajo.id })[0]!.teksti).toBe('Kuva: ilmoitustaulu.jpg');
		// Jonosta nostettaessa viite tulee mukana — muuten jono ei tietäisi mitä ajaa.
		expect(seuraavaJonosta(db)!.kuva).toEqual(kuva);
		db.close();
	});

	it('viite säilyy rivillä myös kun ajo kaatuu (§V49)', () => {
		const db = kanta();
		const kuva = { polku: 'kuvat/def456.png', sha256: 'def456', tavuja: 12 };
		const ajo = luoAjo(db, 'Kuva: juliste.png', kuva);
		aloitaAjo(db, ajo.id);
		paataAjo(db, ajo.id, 'kaatui', 'isomankeli nukkuu');
		const jalkeen = haeAjo(db, ajo.id)!;
		expect(jalkeen.tila).toBe('kaatui');
		// Uudelleenajo lukee viitteen rivistä eikä vaadi uutta latausta puhelimesta.
		expect(jalkeen.kuva).toEqual(kuva);
		db.close();
	});

	it('kantaan ei kirjoiteta kuvan tavuja (§V48)', () => {
		const db = kanta();
		const sarakkeet = db
			.prepare('SELECT name FROM pragma_table_info(?)')
			.all('ajot')
			.map((r) => String(r.name));
		// Tiiviste ja koko kelpaavat, sisältö ei: base64-sarake tekisi ajoista lukukelvottoman.
		expect(sarakkeet).not.toContain('kuva_data');
		expect(sarakkeet.filter((s) => /data|base64|sisalto/.test(s))).toEqual([]);
		db.close();
	});

	it('puolikas kuvaviite ei mene kantaan eikä jätä orpoa riviä', () => {
		const db = kanta();
		expect(() => luoAjo(db, 'Kuva', { polku: '', sha256: 'abc', tavuja: 1 })).toThrow(/polun että sha256/);
		expect(() => luoAjo(db, 'Kuva', { polku: 'kuvat/a.jpg', sha256: '  ', tavuja: 1 })).toThrow();
		// Portti heittää ennen transaktiota: kantaan ei jää ajoa eikä keskustelurivin puolikasta.
		expect(db.prepare('SELECT COUNT(*) c FROM ajot').get()!.c).toBe(0);
		expect(db.prepare('SELECT COUNT(*) c FROM keskustelu').get()!.c).toBe(0);
		db.close();
	});
});

// ── T64: saate omana kenttänään (§B66) ─────────────────────────────────────
//
// Saate on **koneelle menevä syöte** ihmiselle näytettävän `teksti`n rinnalla. Testit vartioivat
// juuri sitä eroa: näyttöteksti ei saa kantaa saatetta eikä saate näyttötekstiä.
describe('T64: kuvan saateteksti ajorivillä', () => {
	const KUVA = { polku: 'kuvat/aaa111.jpg', sha256: 'aaa111', tavuja: 999 };

	it('saate säilyy rivillä eikä sekoitu näyttötekstiin', () => {
		const db = kanta();
		const ajo = luoAjo(db, 'Kuva: ilmoitustaulu.jpg', KUVA, { saate: 'tämä on Aatoksen juttu' });
		expect(ajo.saate).toBe('tämä on Aatoksen juttu');
		expect(ajo.teksti).toBe('Kuva: ilmoitustaulu.jpg');
		// Virtaan kirjoitettu puheenvuoro on näyttöteksti, ei saate: saate menee mallille (T66).
		expect(haeKeskustelu(db, { ajoId: ajo.id })[0]!.teksti).toBe('Kuva: ilmoitustaulu.jpg');
		// Jonosta nostettaessa saate tulee mukana — muuten kutsu tehtäisiin ilman tarkennusta.
		expect(seuraavaJonosta(db)!.saate).toBe('tämä on Aatoksen juttu');
		db.close();
	});

	it('tekstiajolla ja saatteettomalla kuvalla saate on null', () => {
		const db = kanta();
		expect(luoAjo(db, 'Aatokselle hammaslääkäri torstaina').saate).toBeNull();
		expect(luoAjo(db, 'Kuva: juliste.png', KUVA).saate).toBeNull();
		// Tyhjä kenttä lomakkeessa on sama kuin ei saatetta: tyhjä tarkennus mallille on eri
		// asia kuin ei tarkennusta, eikä ihminen tarkoittanut kumpaakaan kirjoittaessaan ei mitään.
		expect(luoAjo(db, 'Kuva: juliste.png', KUVA, { saate: '   ' }).saate).toBeNull();
		db.close();
	});

	it('uudelleenajo kantaa saman kuvan ja saman saatteen (T62 + T64)', () => {
		const db = kanta();
		const eka = luoAjo(db, 'Kuva: juliste.png', KUVA, { saate: 'Aatoksen ryhmä' });
		aloitaAjo(db, eka.id);
		paataAjo(db, eka.id, 'kaatui', 'isomankeli nukkuu');
		// Uudelleenajo lukee työn riviltä: sama kuva ilman saatetta olisi eri työ.
		const uusi = luoAjo(db, `${eka.teksti} — uudelleen`, haeAjo(db, eka.id)!.kuva!, {
			uudelleenAjosta: eka.id,
			saate: haeAjo(db, eka.id)!.saate,
		});
		expect(uusi.kuva).toEqual(KUVA);
		expect(uusi.saate).toBe('Aatoksen ryhmä');
		expect(uusi.uudelleenAjosta).toBe(eka.id);
		db.close();
	});

	it('saate on tekstiä, ei liitettä (§V48)', () => {
		const db = kanta();
		const tyypit = db
			.prepare('SELECT name, type FROM pragma_table_info(?)')
			.all('ajot') as { name: string; type: string }[];
		expect(tyypit.find((t) => t.name === 'saate')?.type).toBe('TEXT');
		db.close();
	});
});
