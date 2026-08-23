// Ehdotus: kuvasta luettu rivi joka odottaa ihmisen kuittausta (SPEC V6, T69, §C3).
//
// Ehdotus **ei ole tapahtuma**. Ihmisen kuittaus on se hetki jolloin rivistä tulee
// kalenteritotuus, ja siihen asti se asuu omassa taulussaan — ei `tapahtumat`in
// tilasarakkeena. Syy on §V37: ICS-vienti ja muistutusajo lukevat `tapahtumat`ia, ja
// kuittaamattoman rivin pitää olla niiden ulottumattomissa **rakenteesta**, ei siitä että
// jokainen kysely muistaa suodattaa.
//
// Tämä moduuli on pelkkä talletus: taulu, luku, kirjoitus, tilasiirtymä. Se ei päätä mitä
// mallin lukemasta rivistä tulee kalenteriin (T55, `kalenteri-kalenteri`) eikä sitä onko rivi
// duplikaatti (T70/T71 — se on mallin päätös eikä koodivertailu, §C2).
import type { avaaKanta } from './kanta.ts';
import type { Kuvaviite } from './ajot.ts';
import type { JulisteTulos } from './gemma.ts';

type Kanta = ReturnType<typeof avaaKanta>;

export type EhdotusTila = 'avoin' | 'kuitattu' | 'hylatty';

/** Tilat joista ehdotus ei enää palaa avoimeksi. Kuittausnäkymä (T56) lukee tätä. */
export const RATKAISTUT: EhdotusTila[] = ['kuitattu', 'hylatty'];

/** Mallin lukema tapahtumarivi sellaisenaan (`JulisteTapahtumaSkeema`). */
export type JulisteRivi = JulisteTulos['tapahtumat'][number];

/**
 * Mistä ehdotus tuli. Kaikki valinnaisia, koska sama talletuspolku palvelee sekä tuotantoajoa
 * (ajo + kuva + auditrivi) että testejä ja mittauksia joissa niitä ei ole.
 */
export type EhdotuksenLahde = {
	ajoId?: number | null;
	/** Kuvaviite, **ei koskaan tavuja** (§V46, §V48). */
	kuva?: Kuvaviite | null;
	gemmaKutsuId?: number | null;
	/**
	 * Ajon avoimet kysymykset (§C7). Ne syntyvät koko vastauksen tasolla mutta talletetaan
	 * riville, koska ihminen näkee ja ratkaisee ne rivi kerrallaan (T56) — ja koska hylätty
	 * rivi on arvoton jälkikäteen jos siitä ei näy mitä siinä jäi auki.
	 */
	kysymykset?: JulisteTulos['kysymykset'];
};

export type Ehdotus = {
	id: number;
	ajoId: number | null;
	kuva: Kuvaviite | null;
	gemmaKutsuId: number | null;
	otsikko: string;
	alku: string | null;
	loppu: string | null;
	paikka: string | null;
	/** Ihmisen saatteesta, ei julisteesta (T68). `null` on tavallinen tila, ei puute (§B69). */
	henkilo: string | null;
	kokopaiva: boolean | null;
	toistuu: string | null;
	viikonpaiva: string | null;
	ensimmainenKerta: string | null;
	toistoLoppu: string | null;
	kysymykset: JulisteTulos['kysymykset'];
	/**
	 * Mallin merkintä siitä että rivi on jo tiedossa (T70): mihin se viittaa, mallin omin
	 * sanoin. `null` = ei duplikaatti. Rivi on avoin merkinnästä riippumatta — ihminen näkee
	 * *"tämä on jo kalenterissa"* ja päättää itse (§C8).
	 */
	duplikaatti: string | null;
	/** Mallin rivi sellaisenaan: `looseObject`in tuntemattomat kentät eivät katoa kannassa. */
	raaka: Record<string, unknown> | null;
	tila: EhdotusTila;
	tapahtumaId: number | null;
	luotu_at: string;
	ratkaistu_at: string | null;
};

function teksti(arvo: unknown): string | null {
	if (arvo === null || arvo === undefined) return null;
	const s = String(arvo).trim();
	return s === '' ? null : s;
}

function rivina(r: Record<string, unknown>): Ehdotus {
	return {
		id: Number(r.id),
		ajoId: r.ajo_id === null || r.ajo_id === undefined ? null : Number(r.ajo_id),
		// Kolme saraketta yhtenä kenttänä, kuten `ajot`issa: kutsujan ei kuulu koota viitettä
		// palasista eikä päätellä nullien yhdistelmästä onko tämä kuvasta syntynyt rivi.
		kuva:
			r.kuva_polku === null || r.kuva_polku === undefined
				? null
				: {
						polku: String(r.kuva_polku),
						sha256: String(r.kuva_sha256 ?? ''),
						tavuja: Number(r.kuva_tavuja ?? 0),
					},
		gemmaKutsuId: r.gemma_kutsu_id === null || r.gemma_kutsu_id === undefined ? null : Number(r.gemma_kutsu_id),
		otsikko: String(r.otsikko),
		alku: teksti(r.alku),
		loppu: teksti(r.loppu),
		paikka: teksti(r.paikka),
		henkilo: teksti(r.henkilo),
		kokopaiva: r.kokopaiva === null || r.kokopaiva === undefined ? null : Number(r.kokopaiva) === 1,
		toistuu: teksti(r.toistuu),
		viikonpaiva: teksti(r.viikonpaiva),
		ensimmainenKerta: teksti(r.ensimmainen_kerta),
		toistoLoppu: teksti(r.toisto_loppu),
		kysymykset: jasennaLista(r.kysymykset),
		duplikaatti: teksti(r.duplikaatti),
		raaka: jasennaOlio(r.raaka),
		tila: String(r.tila) as EhdotusTila,
		tapahtumaId: r.tapahtuma_id === null || r.tapahtuma_id === undefined ? null : Number(r.tapahtuma_id),
		luotu_at: String(r.luotu_at),
		ratkaistu_at: r.ratkaistu_at === null || r.ratkaistu_at === undefined ? null : String(r.ratkaistu_at),
	};
}

/**
 * JSON-sarakkeet luetaan puolustavasti: rikkinäinen tai käsin kirjoitettu arvo ei saa kaataa
 * koko kuittausnäkymää — silloin yksi huono rivi piilottaisi kaikki muut.
 */
function jasennaLista(arvo: unknown): JulisteTulos['kysymykset'] {
	if (arvo === null || arvo === undefined) return [];
	try {
		const j = JSON.parse(String(arvo));
		return Array.isArray(j) ? j : [];
	} catch {
		// V23-poikkeus: lukupolku ilman kantakahvaa (`rivina` saa pelkän rivin), ja rikkinäinen
		// JSON on rivin ominaisuus eikä tapahtuma — lokirivi syntyisi joka kerta kun sama rivi
		// renderöidään. Puute näkyy kuittausnäkymässä tyhjänä kysymyslistana.
		return [];
	}
}

/** Mallin duplikaattiviittaus tekstiksi. Olio JSONiksi — mitään ei pudoteta, koska pudotettu
 *  merkintä näyttäisi täsmälleen siltä kuin malli ei olisi huomannut duplikaattia (§C8). */
function duplikaattina(arvo: unknown): string | null {
	if (arvo === null || arvo === undefined) return null;
	if (typeof arvo === 'object') return JSON.stringify(arvo);
	return teksti(arvo);
}

function jasennaOlio(arvo: unknown): Record<string, unknown> | null {
	if (arvo === null || arvo === undefined) return null;
	try {
		const j = JSON.parse(String(arvo));
		return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : null;
	} catch {
		// V23-poikkeus: sama kuin `jasennaLista` — rikkinäinen `raaka` ei saa kaataa koko
		// kuittausnäkymää, ja yksi huono rivi piilottaisi kaikki muut.
		return null;
	}
}

/**
 * Mallin lukemat rivit ehdotuksiksi, **yhdessä transaktiossa**: yhden kuvan ehdotukset ovat
 * yksi asia, ja puolikas erä kannassa näyttäisi kuittausnäkymässä täydeltä (§C4 — yksi kuva on
 * yksi ajo).
 *
 * Kentät talletetaan sellaisina kuin malli ne kirjoitti. Koodi ei tulkitse eikä normalisoi
 * (§C2): `kokopaiva` + `toistuu` → `laji` on kalenterin muoto, ja se tulkinta tehdään vasta
 * kuittaushetkellä T55:ssä — ei kirjoituspolun keskellä ilman että ihminen on nähnyt riviä.
 */
export function luoEhdotukset(db: Kanta, rivit: JulisteRivi[], lahde: EhdotuksenLahde = {}): Ehdotus[] {
	// Kevyt portti (§C3): otsikoton rivi ei ole ehdotus jonka ihminen voisi kuitata — se on
	// tyhjä rivi listassa. Tämä ei arvostele mallin tulkintaa, se estää mahdottoman rivin.
	for (const r of rivit) {
		if (!String(r.otsikko ?? '').trim()) throw new Error('Ehdotus tarvitsee otsikon');
	}
	if (lahde.kuva && (!lahde.kuva.polku.trim() || !lahde.kuva.sha256.trim())) {
		throw new Error('Kuvaviite tarvitsee sekä polun että sha256:n');
	}
	if (rivit.length === 0) return [];

	const kysymykset = lahde.kysymykset?.length ? JSON.stringify(lahde.kysymykset) : null;
	const idt: number[] = [];
	db.exec('BEGIN');
	try {
		const lause = db.prepare(
			`INSERT INTO ehdotukset (
				ajo_id, kuva_polku, kuva_sha256, kuva_tavuja, gemma_kutsu_id,
				otsikko, alku, loppu, paikka, henkilo, kokopaiva,
				toistuu, viikonpaiva, ensimmainen_kerta, toisto_loppu,
				kysymykset, duplikaatti, raaka
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		);
		for (const r of rivit) {
			const { lastInsertRowid } = lause.run(
				lahde.ajoId ?? null,
				lahde.kuva?.polku ?? null,
				lahde.kuva?.sha256 ?? null,
				lahde.kuva?.tavuja ?? null,
				lahde.gemmaKutsuId ?? null,
				String(r.otsikko).trim(),
				teksti(r.alku),
				teksti(r.loppu),
				teksti(r.paikka),
				teksti(r.henkilo),
				r.kokopaiva === null || r.kokopaiva === undefined ? null : r.kokopaiva ? 1 : 0,
				teksti(r.toistuu),
				teksti(r.viikonpaiva),
				teksti(r.ensimmainen_kerta),
				teksti(r.toisto_loppu),
				kysymykset,
				// Malli saa kirjoittaa viittauksen merkkijonona tai oliona (`JulisteTapahtumaSkeema`);
				// kumpikin talletetaan luettavana tekstinä, koska muoto ei ole se mitä T71 mittaa.
				duplikaattina(r.duplikaatti),
				JSON.stringify(r),
			);
			idt.push(Number(lastInsertRowid));
		}
		db.exec('COMMIT');
	} catch (e) {
		db.exec('ROLLBACK');
		throw e;
	}
	return idt.map((id) => haeEhdotus(db, id)!);
}

export function haeEhdotus(db: Kanta, id: number): Ehdotus | undefined {
	const r = db.prepare('SELECT * FROM ehdotukset WHERE id = ?').get(id) as Record<string, unknown> | undefined;
	return r ? rivina(r) : undefined;
}

/**
 * Avoimet ehdotukset aikajärjestyksessä. Päivätön rivi (`alku IS NULL`) on yhtä lailla avoin —
 * se on juuri se tapaus jossa malli kysyy päivää (§C7), eikä se saa pudota listalta jolla
 * ihminen sen ratkaisisi.
 */
export function haeAvoimet(db: Kanta, raja = 200): Ehdotus[] {
	return (
		db
			.prepare(
				`SELECT * FROM ehdotukset WHERE tila = 'avoin'
				 ORDER BY alku IS NULL, alku, id LIMIT ?`,
			)
			.all(raja) as Record<string, unknown>[]
	).map(rivina);
}

/**
 * Ratkaistut ehdotukset, uusin ensin. **Hylätty rivi on tämän kyselyn tärkein sisältö**: se on
 * se aineisto josta näkee mitä malli luki väärin, ja ilman näkymää siihen korjausmuisti olisi
 * kannassa mutta ei kenenkään silmien edessä (VISION: korjausmuisti on arvokkain yksittäinen
 * datapiste).
 */
export function haeRatkaistut(db: Kanta, raja = 50): Ehdotus[] {
	return (
		db
			.prepare(
				`SELECT * FROM ehdotukset WHERE tila IN ('kuitattu', 'hylatty')
				 ORDER BY ratkaistu_at DESC, id DESC LIMIT ?`,
			)
			.all(raja) as Record<string, unknown>[]
	).map(rivina);
}

/** Yhden ajon tuottamat ehdotukset, myös ratkaistut: virta näyttää mitä kuvasta tuli. */
export function haeAjonEhdotukset(db: Kanta, ajoId: number): Ehdotus[] {
	return (
		db.prepare('SELECT * FROM ehdotukset WHERE ajo_id = ? ORDER BY id').all(ajoId) as Record<string, unknown>[]
	).map(rivina);
}

/**
 * Kuittaus: tämä ehdotus tuotti tämän tapahtuman. Tapahtuman **luominen** ei kuulu tänne (T55,
 * ja kirjoitus kulkee `src/putki.ts`:n portin läpi, §V1) — tämä sitoo lopputuloksen riviin.
 */
export function merkitseKuitatuksi(db: Kanta, id: number, tapahtumaId: number): Ehdotus {
	return ratkaise(db, id, 'kuitattu', tapahtumaId);
}

/**
 * Hylkäys **säilyttää rivin**. VISION: korjausmuisti on arvokkain yksittäinen datapiste
 * sovelluksessa, eikä se saa hukkua — hylätty ehdotus on tallessa se aineisto josta näkyy mitä
 * malli luki väärin, ja sitä ilman promptia korjattaisiin muistikuvien perusteella.
 */
export function merkitseHylatyksi(db: Kanta, id: number): Ehdotus {
	return ratkaise(db, id, 'hylatty', null);
}

function ratkaise(db: Kanta, id: number, tila: EhdotusTila, tapahtumaId: number | null): Ehdotus {
	const nyt = haeEhdotus(db, id);
	if (!nyt) throw new Error(`Ehdotusta ${id} ei ole`);
	// Kevyt portti: kerran ratkaistua ei ratkaista uudelleen. Toinen kuittaus loisi toisen
	// tapahtuman samasta rivistä, ja hylkäyksen ylikirjoittaminen hävittäisi juuri sen tiedon
	// jonka takia hylätty rivi säilytetään.
	if (RATKAISTUT.includes(nyt.tila)) throw new Error(`Ehdotus ${id} on jo ${nyt.tila}`);
	db.prepare("UPDATE ehdotukset SET tila = ?, tapahtuma_id = ?, ratkaistu_at = datetime('now') WHERE id = ?").run(
		tila,
		tapahtumaId,
		id,
	);
	return haeEhdotus(db, id)!;
}
