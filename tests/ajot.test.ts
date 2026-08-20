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
