// Ajon elinkaari ja keskusteluvirta kannassa (T31). Prosessimuistissa saa olla vain se mikä on
// aidosti ajonaikaista — elävä ajo ja avoin kysymyksen lupaus (§C5).
//
// Kaksi lukijaa, kaksi kysymystä: `ajot` vastaa "mitä koneelle on annettu ja missä se menee",
// `keskustelu` vastaa "mitä minulle sanottiin". Kirjoitus kulkee tästä moduulista, ei raakana
// SQL:nä kutsupaikoissa — muuten tilasiirtymä 'kesken' → lopputila olisi jokaisen kutsujan oma
// tulkinta ja §V22 tarkistettavissa vain lukemalla ne kaikki.
import type { avaaKanta } from './kanta.ts';

type Kanta = ReturnType<typeof avaaKanta>;

export type AjoTila = 'jonossa' | 'kesken' | 'valmis' | 'kaatui' | 'katkesi';
export type Rooli = 'ihminen' | 'malli' | 'kysymys' | 'vastaus' | 'jarjestelma';

/** Tilat joista ajo ei enää jatku. Jonon nosto ja restart-siivous lukevat tätä. */
export const LOPPUTILAT: AjoTila[] = ['valmis', 'kaatui', 'katkesi'];

export type Ajo = {
	id: number;
	teksti: string;
	tila: AjoTila;
	luotu_at: string;
	alkoi_at: string | null;
	paattyi_at: string | null;
	virhe: string | null;
};

export type KeskusteluRivi = {
	id: number;
	ajo_id: number | null;
	rooli: Rooli;
	teksti: string;
	luotu_at: string;
};

function rivinaAjo(r: Record<string, unknown>): Ajo {
	return {
		id: Number(r.id),
		teksti: String(r.teksti),
		tila: String(r.tila) as AjoTila,
		luotu_at: String(r.luotu_at),
		alkoi_at: r.alkoi_at === null ? null : String(r.alkoi_at),
		paattyi_at: r.paattyi_at === null ? null : String(r.paattyi_at),
		virhe: r.virhe === null ? null : String(r.virhe),
	};
}

/**
 * Ihmisen viesti jonoon. Ajo ja sen ensimmäinen puheenvuoro syntyvät **samassa
 * transaktiossa**: viesti joka näkyy chatissa mutta jota mikään ajo ei omista olisi juuri se
 * hiljainen hylkäys jota §V22 kieltää.
 */
export function luoAjo(db: Kanta, teksti: string): Ajo {
	db.exec('BEGIN');
	try {
		const { lastInsertRowid } = db.prepare('INSERT INTO ajot (teksti) VALUES (?)').run(teksti);
		const id = Number(lastInsertRowid);
		db.prepare('INSERT INTO keskustelu (ajo_id, rooli, teksti) VALUES (?, ?, ?)').run(
			id,
			'ihminen',
			teksti,
		);
		db.exec('COMMIT');
		return haeAjo(db, id)!;
	} catch (e) {
		db.exec('ROLLBACK');
		throw e;
	}
}

export function haeAjo(db: Kanta, id: number): Ajo | undefined {
	const r = db.prepare('SELECT * FROM ajot WHERE id = ?').get(id) as Record<string, unknown> | undefined;
	return r ? rivinaAjo(r) : undefined;
}

/** Vanhin jonossa oleva. Ajot ajetaan yksi kerrallaan: malli ja isomankeli ovat yksi resurssi. */
export function seuraavaJonosta(db: Kanta): Ajo | undefined {
	const r = db
		.prepare("SELECT * FROM ajot WHERE tila = 'jonossa' ORDER BY id LIMIT 1")
		.get() as Record<string, unknown> | undefined;
	return r ? rivinaAjo(r) : undefined;
}

/** Onko jokin ajo tällä hetkellä käynnissä (kannan mukaan, ei muuttujan). */
export function keskenOleva(db: Kanta): Ajo | undefined {
	const r = db.prepare("SELECT * FROM ajot WHERE tila = 'kesken' ORDER BY id LIMIT 1").get() as
		| Record<string, unknown>
		| undefined;
	return r ? rivinaAjo(r) : undefined;
}

/**
 * Jonossa → kesken. Palauttaa `false` jos rivi ei ollut enää jonossa (toinen nosto ehti ensin) —
 * ehto on WHERE-lauseessa eikä kutsujan tarkistuksessa, jotta kaksi nostoa ei aja samaa viestiä.
 */
export function aloitaAjo(db: Kanta, id: number): boolean {
	const { changes } = db
		.prepare("UPDATE ajot SET tila = 'kesken', alkoi_at = datetime('now') WHERE id = ? AND tila = 'jonossa'")
		.run(id);
	return Number(changes) === 1;
}

/** Kesken → lopputila. `virhe` säilyy rivillä; se on lopputulos josta kerrotaan, ei poikkeus joka katoaa. */
export function paataAjo(
	db: Kanta,
	id: number,
	tila: Extract<AjoTila, 'valmis' | 'kaatui' | 'katkesi'>,
	virhe?: string | null,
): void {
	db.prepare("UPDATE ajot SET tila = ?, paattyi_at = datetime('now'), virhe = ? WHERE id = ?").run(
		tila,
		virhe ?? null,
		id,
	);
}

/**
 * Käynnistyssiivous: prosessin kuollessa 'kesken'-tilaan jääneet ajot merkitään katkenneiksi.
 * Ilman tätä rivi jäisi ikuisesti kesken ja jono seisoisi hiljaa (§V16, §V22).
 * Palauttaa merkittyjen määrän.
 */
export function merkitseKatkenneet(db: Kanta, syy = 'Prosessi käynnistyi uudelleen kesken ajon'): number {
	const { changes } = db
		.prepare("UPDATE ajot SET tila = 'katkesi', paattyi_at = datetime('now'), virhe = ? WHERE tila = 'kesken'")
		.run(syy);
	return Number(changes);
}

export function lisaaKeskustelu(
	db: Kanta,
	rivi: { ajoId?: number | null; rooli: Rooli; teksti: string },
): number {
	const { lastInsertRowid } = db
		.prepare('INSERT INTO keskustelu (ajo_id, rooli, teksti) VALUES (?, ?, ?)')
		.run(rivi.ajoId ?? null, rivi.rooli, rivi.teksti);
	return Number(lastInsertRowid);
}

/**
 * Keskusteluvirta aikajärjestyksessä. `raja` leikkaa **vanhimmasta päästä** (viimeiset N),
 * koska chat luetaan lopusta: uusin viesti on se jota ihminen odottaa näkevänsä.
 */
export function haeKeskustelu(db: Kanta, optiot: { raja?: number; ajoId?: number } = {}): KeskusteluRivi[] {
	const rivit =
		optiot.ajoId === undefined
			? db
					.prepare('SELECT * FROM (SELECT * FROM keskustelu ORDER BY luotu_at DESC, id DESC LIMIT ?) ORDER BY luotu_at, id')
					.all(optiot.raja ?? 200)
			: db.prepare('SELECT * FROM keskustelu WHERE ajo_id = ? ORDER BY luotu_at, id').all(optiot.ajoId);

	return (rivit as Record<string, unknown>[]).map((r) => ({
		id: Number(r.id),
		ajo_id: r.ajo_id === null ? null : Number(r.ajo_id),
		rooli: String(r.rooli) as Rooli,
		teksti: String(r.teksti),
		luotu_at: String(r.luotu_at),
	}));
}
