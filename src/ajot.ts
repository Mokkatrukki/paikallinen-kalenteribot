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

/**
 * Viite levyllä olevaan kuvaan (T61). **Ei koskaan tavuja** (§V48): kuva elää `kuvat/`-hakemistossa
 * ja kanta kantaa vain sen minkä perusteella tiedosto löytyy ja tunnistetaan uudelleen.
 */
export type Kuvaviite = {
	/** Repojuureen suhteellinen polku, `kuvat/<sha256>.<pääte>`. */
	polku: string;
	sha256: string;
	tavuja: number;
};

/** Kuva-ajon näkyvä lopputulos (§V47). Sama kolmikko kuin `src/kuva-ajo.ts`:n `KuvaLuokka`. */
export type KuvaLuokka = 'tapahtumia' | 'tyhja' | 'virhe';

export type Ajo = {
	id: number;
	teksti: string;
	/** `null` = tekstiajo. Ei-null = jono ajaa tämän kuvana (`ajaKuvatiedosto`). */
	kuva: Kuvaviite | null;
	/**
	 * Kuva-ajon luokka, `null` kunnes ajo on päättynyt (ja aina tekstiajolla). Kannassa eikä
	 * muistissa, koska §C8:n näkyvä epäonnistuminen ei saa kadota sivun uudelleenlatauksessa.
	 */
	luokka: KuvaLuokka | null;
	/** Alkuperäinen ajo jos tämä on uudelleenajo (T62). `null` = ensimmäinen yritys. */
	uudelleenAjosta: number | null;
	/**
	 * Ihmisen saateteksti kuvalle (T64, §B66). **Koneelle menevä syöte**, ei näyttöteksti:
	 * `teksti` on se mitä virrassa lukee, tämä se mitä mallille kerrotaan kuvan rinnalla.
	 * `null` = ei saatetta.
	 */
	saate: string | null;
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
		// Kolme saraketta yhtenä kenttänä: kutsujan ei kuulu koota viitettä palasista eikä
		// päätellä "onko tämä kuva-ajo" kolmen erillisen nullin yhdistelmästä.
		kuva:
			r.kuva_polku === null || r.kuva_polku === undefined
				? null
				: { polku: String(r.kuva_polku), sha256: String(r.kuva_sha256 ?? ''), tavuja: Number(r.kuva_tavuja ?? 0) },
		luokka: r.kuva_luokka === null || r.kuva_luokka === undefined ? null : (String(r.kuva_luokka) as KuvaLuokka),
		uudelleenAjosta:
			r.uudelleen_ajosta === null || r.uudelleen_ajosta === undefined ? null : Number(r.uudelleen_ajosta),
		saate: r.saate === null || r.saate === undefined ? null : String(r.saate),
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
 *
 * `kuva` annettuna rivi on kuva-ajo: `teksti` on yhä se mitä ihminen näkee virrassa, viite on
 * se mitä jono ajaa. Viite säilyy rivillä myös kun ajo kaatuu (§V49) — uudelleenajo lukee sen
 * eikä vaadi uutta latausta puhelimesta.
 *
 * `lisat.saate` on ihmisen tarkennus kuvalle (§B66) ja `lisat.uudelleenAjosta` side alkuperäiseen
 * yritykseen (T62). Molemmat ovat rivillä eivätkä kutsuhetken muuttujassa, koska uudelleenajo ja
 * uudelleenkäynnistys lukevat työn kannasta.
 */
export type AjonLisat = {
	/** Alkuperäinen ajo jonka uusinta tämä on (T62). */
	uudelleenAjosta?: number | null;
	/** Ihmisen saateteksti kuvalle (T64). Menee mallille, ei virtaan. */
	saate?: string | null;
};

export function luoAjo(db: Kanta, teksti: string, kuva?: Kuvaviite | null, lisat: AjonLisat = {}): Ajo {
	// Kevyt portti: puolikas kuvaviite tuottaisi jonoon ajon jota ei voi ajaa eikä näyttää
	// syyksi mitään. Tämä ei arvostele sisältöä, se estää mahdottoman rivin.
	if (kuva && (!kuva.polku.trim() || !kuva.sha256.trim())) {
		throw new Error('Kuvaviite tarvitsee sekä polun että sha256:n');
	}
	db.exec('BEGIN');
	try {
		const { lastInsertRowid } = db
			.prepare(
				'INSERT INTO ajot (teksti, kuva_polku, kuva_sha256, kuva_tavuja, uudelleen_ajosta, saate) VALUES (?, ?, ?, ?, ?, ?)',
			)
			.run(
				teksti,
				kuva?.polku ?? null,
				kuva?.sha256 ?? null,
				kuva?.tavuja ?? null,
				lisat.uudelleenAjosta ?? null,
				// Tyhjä saate on sama kuin ei saatetta: rivi jossa lukee "" johtaisi kutsuun jossa
				// mallille annetaan tyhjä tarkennus, ja se on eri asia kuin ei tarkennusta.
				lisat.saate?.trim() ? lisat.saate.trim() : null,
			);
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

/**
 * Kuva-ajon luokka kantaan (§V47). Erillinen `paataAjo`sta koska ne vastaavat eri kysymykseen:
 * `tila` kertoo kulkiko ajo loppuun, `luokka` mitä kuvasta tuli. Epäonnistunut kuva-ajo on
 * `valmis` + `virhe` — ajo teki työnsä, malli tai kone ei.
 */
export function merkitseLuokka(db: Kanta, id: number, luokka: KuvaLuokka): void {
	db.prepare('UPDATE ajot SET kuva_luokka = ? WHERE id = ?').run(luokka, id);
}

/** Yhden kuva-ajon virrassa tarvittava tila: mitä siitä tuli ja onko se jo ajettu uudelleen. */
export type KuvaAjonTila = {
	id: number;
	kuva: Kuvaviite;
	luokka: KuvaLuokka | null;
	/** Ihmisen saate kuvalle (T65). Näkyy virrassa kuvarivin alla, menee mallille (T66). */
	saate: string | null;
	/** `true` kun jokin toinen ajo on tämän uudelleenajo — silloin nappia ei enää tarjota. */
	uudelleenAjettu: boolean;
};

/**
 * Kuva-ajot annetuista id:istä yhtenä kyselynä. Virta renderöi enintään sata puheenvuoroa,
 * eikä jokaisesta rivistä saa syntyä omaa kyselyään.
 */
export function haeKuvaAjot(db: Kanta, idt: number[]): Map<number, KuvaAjonTila> {
	const tulos = new Map<number, KuvaAjonTila>();
	if (idt.length === 0) return tulos;
	const paikat = idt.map(() => '?').join(',');
	const rivit = db
		.prepare(
			`SELECT a.id, a.kuva_polku, a.kuva_sha256, a.kuva_tavuja, a.kuva_luokka, a.saate,
				EXISTS (SELECT 1 FROM ajot b WHERE b.uudelleen_ajosta = a.id) AS uudelleen
			 FROM ajot a WHERE a.id IN (${paikat}) AND a.kuva_polku IS NOT NULL`,
		)
		.all(...idt) as Record<string, unknown>[];
	for (const r of rivit) {
		tulos.set(Number(r.id), {
			id: Number(r.id),
			kuva: {
				polku: String(r.kuva_polku),
				sha256: String(r.kuva_sha256 ?? ''),
				tavuja: Number(r.kuva_tavuja ?? 0),
			},
			luokka: r.kuva_luokka === null || r.kuva_luokka === undefined ? null : (String(r.kuva_luokka) as KuvaLuokka),
			saate: r.saate === null || r.saate === undefined ? null : String(r.saate),
			uudelleenAjettu: Number(r.uudelleen) === 1,
		});
	}
	return tulos;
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
