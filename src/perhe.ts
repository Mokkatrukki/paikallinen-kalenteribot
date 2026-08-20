// Perhetiedon luku- ja kylvöpolku: henkilöt, nimialiakset, piirteet, paikat.
//
// Tämä moduuli EI päätä kenen tapahtuma on. Se tarjoilee mallille sen mitä päätökseen
// tarvitaan, raakana ja karsimatta (SPEC §C3). Karsinta on päätös, ja päätökset kuuluvat
// Gemmalle — tooli joka palauttaa yhden ehdokkaan on jo päättänyt.
//
// Kanta avataan vain `src/kanta.ts`:n kautta (SPEC §V6); tämä moduuli ei avaa kantaa itse.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { avaaKanta } from './kanta.ts';

// Kannan kahva otetaan `avaaKanta()`:lta ja tyyppi johdetaan siitä, ei importata node:sqlitesta.
// §V6 tarkistetaan grepillä, joten pelkkä tyyppi-importti näyttäisi siltä että tämä moduuli
// avaa kannan — ja invariantin pitää olla luettavissa ilman että lukija arvioi kumpi se on.
type Kanta = ReturnType<typeof avaaKanta>;

export const SIEMEN_POLKU = resolve(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'siemen',
	'perhe.json',
);

/**
 * Normalisointi hakua varten. Sama funktio molemmilla poluilla — jos kirjoitus ja haku
 * normalisoivat eri tavalla, osuma katoaa hiljaa eikä mikään kaadu.
 *
 * Ääkköset SÄILYVÄT: suomessa ASCII-taitto tuhoaa merkityksen (taivutettu etunimi ei ole
 * sama sana ilman ääkkösiä), ja `laji`-arvot ovat erikseen ASCII-avaimia koska ne elävät
 * CHECK-rajoitteessa.
 */
export function norm(s: string): string {
	return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

export type PiirreLaji =
	| 'paivakoti'
	| 'koulu'
	| 'ryhma'
	| 'luokka'
	| 'harrastus'
	| 'joukkue'
	| 'hoitopaikka';

export type Siemen = {
	henkilot: {
		nimi: string;
		rooli: 'lapsi' | 'aikuinen';
		aliakset: string[];
		piirteet: { laji: PiirreLaji; arvo: string }[];
	}[];
	paikat: { nimi: string; laji: string | null; aliakset: string[] }[];
};

export function lueSiemen(polku: string = SIEMEN_POLKU): Siemen {
	return JSON.parse(readFileSync(polku, 'utf8')) as Siemen;
}

/**
 * Kylvää siemenperheen kantaan. Idempotentti: sama ajo kahdesti ei tuota kaksoiskappaleita
 * eikä heitä. Olemassa olevaa ei ylikirjoiteta — ihmisen chatista lisäämä tarkennus ei saa
 * kadota siitä että siemen ajetaan uudestaan.
 */
export function kylvaPerhe(db: Kanta, siemen: Siemen = lueSiemen()): {
	henkilot: number;
	aliakset: number;
	piirteet: number;
	paikat: number;
} {
	const lisaaHenkilo = db.prepare(
		'INSERT INTO henkilot (nimi, rooli) VALUES (?, ?) ON CONFLICT (nimi) DO NOTHING',
	);
	const haeHenkilo = db.prepare('SELECT id FROM henkilot WHERE nimi = ?');
	const lisaaAlias = db.prepare(
		`INSERT INTO henkilo_aliakset (henkilo_id, alias, alias_norm, laji, lahde)
		 VALUES (?, ?, ?, ?, 'siemen')
		 ON CONFLICT (henkilo_id, alias_norm) DO NOTHING`,
	);
	const lisaaPiirre = db.prepare(
		`INSERT INTO henkilo_piirteet (henkilo_id, laji, arvo, arvo_norm, lahde) VALUES (?, ?, ?, ?, 'siemen')
		 ON CONFLICT (henkilo_id, laji, arvo_norm) DO NOTHING`,
	);
	const lisaaPaikka = db.prepare(
		'INSERT INTO paikat (nimi, laji) VALUES (?, ?) ON CONFLICT (nimi) DO NOTHING',
	);
	const haePaikka = db.prepare('SELECT id FROM paikat WHERE nimi = ?');
	const lisaaPaikkaAlias = db.prepare(
		`INSERT INTO paikka_aliakset (paikka_id, alias, alias_norm) VALUES (?, ?, ?)
		 ON CONFLICT (paikka_id, alias_norm) DO NOTHING`,
	);

	const luvut = { henkilot: 0, aliakset: 0, piirteet: 0, paikat: 0 };

	db.exec('BEGIN');
	try {
		for (const h of siemen.henkilot) {
			luvut.henkilot += Number(lisaaHenkilo.run(h.nimi, h.rooli).changes);
			const id = (haeHenkilo.get(h.nimi) as { id: number }).id;
			for (const a of h.aliakset) luvut.aliakset += Number(lisaaAlias.run(id, a, norm(a), 'taivutus').changes);
			for (const p of h.piirteet) luvut.piirteet += Number(lisaaPiirre.run(id, p.laji, p.arvo, norm(p.arvo)).changes);
		}
		for (const p of siemen.paikat) {
			luvut.paikat += Number(lisaaPaikka.run(p.nimi, p.laji).changes);
			const id = (haePaikka.get(p.nimi) as { id: number }).id;
			for (const a of p.aliakset) lisaaPaikkaAlias.run(id, a, norm(a));
		}
		db.exec('COMMIT');
	} catch (e) {
		db.exec('ROLLBACK');
		throw e;
	}
	return luvut;
}

export type Henkilo = {
	id: number;
	nimi: string;
	rooli: 'lapsi' | 'aikuinen';
	aliakset: string[];
	piirteet: { laji: PiirreLaji; arvo: string }[];
};

export type Paikka = { id: number; nimi: string; laji: string | null; aliakset: string[] };

export type Perhe = { henkilot: Henkilo[]; paikat: Paikka[] };

/**
 * EHDOKASTOOLI. Palauttaa koko perheen piirteineen ja aliaksineen raakana.
 *
 * Ei pisteytystä, ei sumeaa hakua, ei karsintaa "todennäköisimpiin" — mallin pitää nähdä
 * myös ne joita se ei valitse, muuten se ei voi tietää olevansa epävarma (SPEC §C4, §V5).
 * Neljä henkilöä mahtuu promptiin (§C3), joten karsinnalle ei ole edes kustannussyytä.
 */
export function haePerhe(db: Kanta): Perhe {
	const henkilot = db
		.prepare('SELECT id, nimi, rooli FROM henkilot WHERE aktiivinen = 1 ORDER BY id')
		.all() as { id: number; nimi: string; rooli: 'lapsi' | 'aikuinen' }[];
	const aliakset = db
		.prepare('SELECT henkilo_id, alias FROM henkilo_aliakset ORDER BY id')
		.all() as { henkilo_id: number; alias: string }[];
	const piirteet = db
		.prepare('SELECT henkilo_id, laji, arvo FROM henkilo_piirteet ORDER BY id')
		.all() as { henkilo_id: number; laji: PiirreLaji; arvo: string }[];
	const paikat = db
		.prepare('SELECT id, nimi, laji FROM paikat WHERE aktiivinen = 1 ORDER BY id')
		.all() as {
		id: number;
		nimi: string;
		laji: string | null;
	}[];
	const paikkaAliakset = db
		.prepare('SELECT paikka_id, alias FROM paikka_aliakset ORDER BY id')
		.all() as { paikka_id: number; alias: string }[];

	return {
		henkilot: henkilot.map((h) => ({
			...h,
			aliakset: aliakset.filter((a) => a.henkilo_id === h.id).map((a) => a.alias),
			piirteet: piirteet
				.filter((p) => p.henkilo_id === h.id)
				.map((p) => ({ laji: p.laji, arvo: p.arvo })),
		})),
		paikat: paikat.map((p) => ({
			...p,
			aliakset: paikkaAliakset.filter((a) => a.paikka_id === p.id).map((a) => a.alias),
		})),
	};
}

/**
 * Piirreosuma → KAIKKI osuvat henkilöt. "päiväkoti" palauttaa kaksi, ei yhtä.
 *
 * Tämä on §R13:n rakennebugi vastassa: vanhassa botissa kontekstisana oli alias
 * `UNIQUE(alias)`-rajoitteella, jolloin "päiväkoti" saattoi kuulua vain yhdelle lapselle ja
 * toinen päiväkotilapsi jäi tunnistumatta kokonaan (0 tapahtumaa 54:stä). Piirre rajaa,
 * se ei tunnista.
 */
export function henkilotPiirteella(db: Kanta, arvo: string, laji?: PiirreLaji): Henkilo[] {
	const rivit = db
		.prepare(
			`SELECT DISTINCT henkilo_id FROM henkilo_piirteet
			 WHERE arvo_norm = ? ${laji ? 'AND laji = ?' : ''}`,
		)
		.all(...(laji ? [norm(arvo), laji] : [norm(arvo)])) as { henkilo_id: number }[];
	const osuneet = new Set(rivit.map((r) => r.henkilo_id));
	return haePerhe(db).henkilot.filter((h) => osuneet.has(h.id));
}

/** Nimimuoto → henkilöt joilla se on nimenä tai aliaksena. Aliasosuma on vahva ehdokas. */
export function henkilotNimimuodolla(db: Kanta, muoto: string): Henkilo[] {
	const n = norm(muoto);
	const rivit = db
		.prepare(
			`SELECT id AS henkilo_id FROM henkilot WHERE lower(nimi) = ?
			 UNION SELECT henkilo_id FROM henkilo_aliakset WHERE alias_norm = ?`,
		)
		.all(n, n) as { henkilo_id: number }[];
	const osuneet = new Set(rivit.map((r) => r.henkilo_id));
	return haePerhe(db).henkilot.filter((h) => osuneet.has(h.id));
}

// ---------------------------------------------------------------------------
// Kirjoituspolku: mallin itsensä lisäämä perhetieto (T11)
// ---------------------------------------------------------------------------

/**
 * Mistä rivi tuli — sama merkitys sekä piirteillä että nimimuodoilla (T18). `siemen` puuttuu
 * tarkoituksella: sen saa kirjoittaa vain `kylvaPerhe` (SPEC §V9). Jos mallin lisäykset voisivat
 * merkitä itsensä siemeneksi, kysymys "mitä me tiesimme ennen kuin malli arvasi" ei olisi enää
 * vastattavissa.
 */
export type Lahde = 'tarkennus' | 'korjaus';

/**
 * KUKA rivin kirjasi (migr. 008). Eri akseli kuin `Lahde`, joka kertoo *miksi* rivi syntyi:
 * ihmisen sivulta tekemä korjaus ja mallin ajon aikana tekemä korjaus ovat molemmat
 * `lahde='korjaus'`, ja juuri se ero on se jota `/perhe` näyttää (T36). `siemen` puuttuu
 * tästä tyypistä samasta syystä kuin `Lahde`sta: sen saa kirjoittaa vain `kylvaPerhe`.
 */
export type Kirjaaja = 'kasin' | 'agentti';

export const PIIRRE_LAJIT: PiirreLaji[] = [
	'paivakoti',
	'koulu',
	'ryhma',
	'luokka',
	'harrastus',
	'joukkue',
	'hoitopaikka',
];

export type LisaysTulos = {
	/** `false` = rivi oli jo olemassa. Idempotenssi on tulos, ei virhe. */
	lisattiin: boolean;
	henkiloId: number;
	nimi: string;
};

/**
 * Ratkaisee henkilön nimestä tai nimimuodosta. Tämä on se KEVYT PORTTI josta §C3 puhuu:
 * se estää mahdottoman (henkilöä ei ole, tai viittaus on kaksitulkintainen) eikä arvostele
 * sitä oliko tarkennus mielestämme järkevä.
 *
 * Heittää, koska heitto näkyy mallille tool-virheenä johon se voi reagoida — hiljainen
 * epäonnistuminen tekisi ei-mitään ja väittäisi onnistuneensa.
 */
export function ratkaiseHenkilo(db: Kanta, viittaus: string): Henkilo {
	const osumat = henkilotNimimuodolla(db, viittaus);
	if (osumat.length === 1) return osumat[0];
	if (osumat.length === 0) {
		const nimet = haePerhe(db).henkilot.map((h) => h.nimi).join(', ');
		throw new Error(
			`Perheessä ei ole henkilöä "${viittaus}". Tunnetut henkilöt: ${nimet}. ` +
				'Käytä täsmälleen jotakin näistä nimistä.',
		);
	}
	throw new Error(
		`"${viittaus}" osuu useaan henkilöön (${osumat.map((h) => h.nimi).join(', ')}). ` +
			'Käytä henkilön omaa nimeä.',
	);
}

/**
 * Lisää piirteen (päiväkoti, koulu, ryhmä, harrastus…). Idempotentti: sama piirre kahdesti
 * on yksi rivi, ja toinen kutsu palauttaa `lisattiin: false` eikä heitä.
 *
 * Ei ylikirjoita eikä poista mitään. Piirre RAJAA, se ei tunnista (§R13), joten uusi arvo ei
 * korvaa vanhaa: lapsella voi olla kaksi harrastusta ja päiväkoti voi vaihtua ilman että
 * vanha tieto katoaa kesken kauden.
 */
export function lisaaPiirre(
	db: Kanta,
	viittaus: string,
	laji: PiirreLaji,
	arvo: string,
	lahde: Lahde = 'tarkennus',
	kirjaaja: Kirjaaja = 'agentti',
): LisaysTulos {
	if (!PIIRRE_LAJIT.includes(laji)) {
		throw new Error(`Tuntematon piirrelaji "${laji}". Sallitut: ${PIIRRE_LAJIT.join(', ')}.`);
	}
	const siisti = arvo.trim();
	if (siisti === '') throw new Error('Piirteen arvo ei voi olla tyhjä.');

	const henkilo = ratkaiseHenkilo(db, viittaus);
	const tulos = db
		.prepare(
			`INSERT INTO henkilo_piirteet (henkilo_id, laji, arvo, arvo_norm, lahde, kirjaaja)
			 VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (henkilo_id, laji, arvo_norm) DO NOTHING`,
		)
		.run(henkilo.id, laji, siisti, norm(siisti), lahde, kirjaaja);
	return { lisattiin: Number(tulos.changes) > 0, henkiloId: henkilo.id, nimi: henkilo.nimi };
}

/**
 * Lisää nimimuodon (lempinimi, taivutus, kirjoitusvirhe). VAIN nimimuotoja — kontekstisana
 * ("päiväkoti") ei kuulu tänne vaan piirteisiin, koska `UNIQUE (henkilo_id, alias_norm)`
 * ei estä sitä ja se näyttäisi sitten vahvalta nimiosumalta (§R13).
 *
 * Idempotentti samalla tavalla kuin `lisaaPiirre`.
 */
export function lisaaNimimuoto(
	db: Kanta,
	viittaus: string,
	muoto: string,
	laji: 'lempinimi' | 'taivutus' | 'kirjoitusvirhe' = 'lempinimi',
	lahde: Lahde = 'tarkennus',
	kirjaaja: Kirjaaja = 'agentti',
): LisaysTulos {
	const siisti = muoto.trim();
	if (siisti === '') throw new Error('Nimimuoto ei voi olla tyhjä.');

	const henkilo = ratkaiseHenkilo(db, viittaus);

	// Sama nimimuoto toisella henkilöllä on MAHDOTON, ei makuasia: aliasosuma on vahva
	// ehdokas, ja jos kaksi henkilöä jakaa saman nimimuodon, osuma osoittaa molempiin eikä
	// kerro kummastakaan mitään. Portti estää sen; se ei arvioi oliko muoto järkevä.
	const muualla = henkilotNimimuodolla(db, siisti).filter((h) => h.id !== henkilo.id);
	if (muualla.length > 0) {
		throw new Error(
			`Nimimuoto "${siisti}" on jo henkilöllä ${muualla.map((h) => h.nimi).join(', ')}. ` +
				'Sama nimimuoto ei voi kuulua kahdelle.',
		);
	}

	const tulos = db
		.prepare(
			`INSERT INTO henkilo_aliakset (henkilo_id, alias, alias_norm, laji, lahde, kirjaaja)
			 VALUES (?, ?, ?, ?, ?, ?)
			 ON CONFLICT (henkilo_id, alias_norm) DO NOTHING`,
		)
		.run(henkilo.id, siisti, norm(siisti), laji, lahde, kirjaaja);
	return { lisattiin: Number(tulos.changes) > 0, henkiloId: henkilo.id, nimi: henkilo.nimi };
}

// ---------------------------------------------------------------------------
// Kirjoitusrajapinta käsin muokkaukselle (T35)
//
// Yksi moduuli, kaksi kirjoittajaa: sivun lomake (`kasin`) ja mallin toolit (`agentti`).
// Sivu ei ole uusi päätöspaikka (§C1) — se kutsuu näitä samoja funktioita, joten validointi
// on sama molemmille ja ero näkyy vain `kirjaaja`-sarakkeessa.
//
// Validointi estää vain MAHDOTTOMAN: tyhjä nimi, sama nimimuoto kahdella henkilöllä, viittaus
// olemattomaan henkilöön tai paikkaan. Se ei arvostele sitä oliko ihmisen kirjoittama alias
// järkevä, eikä koodi taivuta tai normalisoi syötettä uuteen muotoon (VISION §C3): `alias`
// tallennetaan täsmälleen kirjoitetussa asussa, ja `alias_norm` on vain hakuavain samasta
// merkkijonosta samalla `norm()`-funktiolla jota hakupolku käyttää.
//
// Poisto on PEHMEÄ henkilölle ja paikalle: `tapahtuma_henkilot.henkilo_id` on ON DELETE CASCADE
// ja `tapahtumat.paikka_id` ON DELETE SET NULL, joten kova poisto muuttaisi menneitä tapahtumia
// takautuvasti. Alias ja piirre poistetaan kovasti — mikään tapahtuma ei viittaa niihin.
// ---------------------------------------------------------------------------

export type HenkiloRivi = {
	id: number;
	nimi: string;
	rooli: 'lapsi' | 'aikuinen';
	aktiivinen: boolean;
	kirjaaja: string;
	aliakset: { id: number; alias: string; laji: string; lahde: string; kirjaaja: string }[];
	piirteet: { id: number; laji: PiirreLaji; arvo: string; lahde: string; kirjaaja: string }[];
};

export type PaikkaRivi = {
	id: number;
	nimi: string;
	laji: string | null;
	aktiivinen: boolean;
	kirjaaja: string;
	aliakset: { id: number; alias: string; kirjaaja: string }[];
};

/**
 * HALLINTANÄKYMÄ: kaikki rivit id:llä, lähteellä ja kirjaajalla — myös poistetut (`aktiivinen`
 * epätosi), koska ihmisen pitää nähdä mitä hän poisti.
 *
 * Erillään `haePerhe`sta tarkoituksella: mallille menevä muoto on raaka perhetieto ilman
 * kirjanpitoa. Jos id:t, lähteet ja kirjaajat menisivät promptiin, ne olisivat kohinaa jonka
 * malli joutuisi ohittamaan joka kutsulla.
 */
export function haePerheHallinta(db: Kanta): { henkilot: HenkiloRivi[]; paikat: PaikkaRivi[] } {
	const henkilot = db
		.prepare('SELECT id, nimi, rooli, aktiivinen, kirjaaja FROM henkilot ORDER BY id')
		.all() as { id: number; nimi: string; rooli: 'lapsi' | 'aikuinen'; aktiivinen: number; kirjaaja: string }[];
	const aliakset = db
		.prepare('SELECT id, henkilo_id, alias, laji, lahde, kirjaaja FROM henkilo_aliakset ORDER BY id')
		.all() as { id: number; henkilo_id: number; alias: string; laji: string; lahde: string; kirjaaja: string }[];
	const piirteet = db
		.prepare('SELECT id, henkilo_id, laji, arvo, lahde, kirjaaja FROM henkilo_piirteet ORDER BY id')
		.all() as { id: number; henkilo_id: number; laji: PiirreLaji; arvo: string; lahde: string; kirjaaja: string }[];
	const paikat = db
		.prepare('SELECT id, nimi, laji, aktiivinen, kirjaaja FROM paikat ORDER BY id')
		.all() as { id: number; nimi: string; laji: string | null; aktiivinen: number; kirjaaja: string }[];
	const paikkaAliakset = db
		.prepare('SELECT id, paikka_id, alias, kirjaaja FROM paikka_aliakset ORDER BY id')
		.all() as { id: number; paikka_id: number; alias: string; kirjaaja: string }[];

	return {
		henkilot: henkilot.map((h) => ({
			id: h.id,
			nimi: h.nimi,
			rooli: h.rooli,
			aktiivinen: h.aktiivinen === 1,
			kirjaaja: h.kirjaaja,
			aliakset: aliakset
				.filter((a) => a.henkilo_id === h.id)
				.map(({ id, alias, laji, lahde, kirjaaja }) => ({ id, alias, laji, lahde, kirjaaja })),
			piirteet: piirteet
				.filter((p) => p.henkilo_id === h.id)
				.map(({ id, laji, arvo, lahde, kirjaaja }) => ({ id, laji, arvo, lahde, kirjaaja })),
		})),
		paikat: paikat.map((p) => ({
			id: p.id,
			nimi: p.nimi,
			laji: p.laji,
			aktiivinen: p.aktiivinen === 1,
			kirjaaja: p.kirjaaja,
			aliakset: paikkaAliakset
				.filter((a) => a.paikka_id === p.id)
				.map(({ id, alias, kirjaaja }) => ({ id, alias, kirjaaja })),
		})),
	};
}

function vaadiTeksti(arvo: string, mika: string): string {
	const siisti = arvo.trim();
	if (siisti === '') throw new Error(`${mika} ei voi olla tyhjä.`);
	return siisti;
}

/**
 * Lisää henkilön. Idempotentti nimen yli (`UNIQUE (nimi)`): toinen kutsu palauttaa
 * `lisattiin: false` eikä heitä — sama sopimus kuin `lisaaPiirre`lla.
 *
 * Jos nimi osuu aiemmin poistettuun (`aktiivinen = 0`) henkilöön, rivi herätetään takaisin
 * käyttöön. Vaihtoehto olisi heittää "nimi on jo varattu" rivistä jota ihminen ei näe
 * listassaan — se olisi umpikuja, ei portti.
 */
export function lisaaHenkilo(
	db: Kanta,
	nimi: string,
	rooli: 'lapsi' | 'aikuinen',
	kirjaaja: Kirjaaja = 'kasin',
): LisaysTulos {
	const siisti = vaadiTeksti(nimi, 'Henkilön nimi');
	const tulos = db
		.prepare(
			'INSERT INTO henkilot (nimi, rooli, kirjaaja) VALUES (?, ?, ?) ON CONFLICT (nimi) DO NOTHING',
		)
		.run(siisti, rooli, kirjaaja);
	const rivi = db.prepare('SELECT id, aktiivinen FROM henkilot WHERE nimi = ?').get(siisti) as {
		id: number;
		aktiivinen: number;
	};
	if (rivi.aktiivinen === 0) {
		db.prepare('UPDATE henkilot SET aktiivinen = 1 WHERE id = ?').run(rivi.id);
		return { lisattiin: true, henkiloId: rivi.id, nimi: siisti };
	}
	return { lisattiin: Number(tulos.changes) > 0, henkiloId: rivi.id, nimi: siisti };
}

/** Muuttaa henkilön nimen ja/tai roolin. Muuttamaton kenttä jätetään pois. */
export function muokkaaHenkilo(
	db: Kanta,
	id: number,
	muutos: { nimi?: string; rooli?: 'lapsi' | 'aikuinen' },
): void {
	vaadiHenkilo(db, id);
	if (muutos.nimi !== undefined) {
		const siisti = vaadiTeksti(muutos.nimi, 'Henkilön nimi');
		const toinen = db.prepare('SELECT id FROM henkilot WHERE nimi = ? AND id != ?').get(siisti, id);
		if (toinen) throw new Error(`Nimi "${siisti}" on jo toisella henkilöllä.`);
		db.prepare('UPDATE henkilot SET nimi = ? WHERE id = ?').run(siisti, id);
	}
	if (muutos.rooli !== undefined) {
		db.prepare('UPDATE henkilot SET rooli = ? WHERE id = ?').run(muutos.rooli, id);
	}
}

function vaadiHenkilo(db: Kanta, id: number): void {
	if (!db.prepare('SELECT 1 FROM henkilot WHERE id = ?').get(id)) {
		throw new Error(`Henkilöä id=${id} ei ole.`);
	}
}

function vaadiPaikka(db: Kanta, id: number): void {
	if (!db.prepare('SELECT 1 FROM paikat WHERE id = ?').get(id)) {
		throw new Error(`Paikkaa id=${id} ei ole.`);
	}
}

/**
 * PEHMEÄ poisto: henkilö katoaa mallille tarjoiltavasta perheestä (`haePerhe` suodattaa
 * `aktiivinen = 1`), mutta rivi ja sen tapahtumalinkit säilyvät. Kova poisto veisi
 * `ON DELETE CASCADE`-ketjun kautta henkilön pois myös menneistä tapahtumista.
 *
 * Palauttaa montako tapahtumaa jäi koskematta — se on tämän funktion koko lupaus.
 */
export function poistaHenkilo(db: Kanta, id: number): { tapahtumia: number } {
	vaadiHenkilo(db, id);
	db.prepare('UPDATE henkilot SET aktiivinen = 0 WHERE id = ?').run(id);
	const rivi = db
		.prepare('SELECT COUNT(*) c FROM tapahtuma_henkilot WHERE henkilo_id = ?')
		.get(id) as { c: number };
	return { tapahtumia: Number(rivi.c) };
}

/** Poistaa yhden nimimuodon. Kova poisto: aliakseen ei viittaa mikään tapahtuma. */
export function poistaNimimuoto(db: Kanta, aliasId: number): void {
	const tulos = db.prepare('DELETE FROM henkilo_aliakset WHERE id = ?').run(aliasId);
	if (Number(tulos.changes) === 0) throw new Error(`Nimimuotoa id=${aliasId} ei ole.`);
}

/** Poistaa yhden piirteen. Kova poisto samasta syystä kuin nimimuodolla. */
export function poistaPiirre(db: Kanta, piirreId: number): void {
	const tulos = db.prepare('DELETE FROM henkilo_piirteet WHERE id = ?').run(piirreId);
	if (Number(tulos.changes) === 0) throw new Error(`Piirrettä id=${piirreId} ei ole.`);
}

export type PaikkaTulos = { lisattiin: boolean; paikkaId: number; nimi: string };

/** Lisää paikan. Idempotentti nimen yli ja herättää poistetun, kuten `lisaaHenkilo`. */
export function lisaaPaikka(
	db: Kanta,
	nimi: string,
	laji: string | null = null,
	kirjaaja: Kirjaaja = 'kasin',
): PaikkaTulos {
	const siisti = vaadiTeksti(nimi, 'Paikan nimi');
	const tulos = db
		.prepare(
			'INSERT INTO paikat (nimi, laji, kirjaaja) VALUES (?, ?, ?) ON CONFLICT (nimi) DO NOTHING',
		)
		.run(siisti, laji, kirjaaja);
	const rivi = db.prepare('SELECT id, aktiivinen FROM paikat WHERE nimi = ?').get(siisti) as {
		id: number;
		aktiivinen: number;
	};
	if (rivi.aktiivinen === 0) {
		db.prepare('UPDATE paikat SET aktiivinen = 1 WHERE id = ?').run(rivi.id);
		return { lisattiin: true, paikkaId: rivi.id, nimi: siisti };
	}
	return { lisattiin: Number(tulos.changes) > 0, paikkaId: rivi.id, nimi: siisti };
}

/** Muuttaa paikan nimen ja/tai lajin. */
export function muokkaaPaikka(
	db: Kanta,
	id: number,
	muutos: { nimi?: string; laji?: string | null },
): void {
	vaadiPaikka(db, id);
	if (muutos.nimi !== undefined) {
		const siisti = vaadiTeksti(muutos.nimi, 'Paikan nimi');
		const toinen = db.prepare('SELECT id FROM paikat WHERE nimi = ? AND id != ?').get(siisti, id);
		if (toinen) throw new Error(`Nimi "${siisti}" on jo toisella paikalla.`);
		db.prepare('UPDATE paikat SET nimi = ? WHERE id = ?').run(siisti, id);
	}
	if (muutos.laji !== undefined) {
		db.prepare('UPDATE paikat SET laji = ? WHERE id = ?').run(muutos.laji, id);
	}
}

/**
 * PEHMEÄ poisto samasta syystä kuin henkilöllä: `tapahtumat.paikka_id` on ON DELETE SET NULL,
 * joten kova poisto tyhjentäisi paikan menneistä tapahtumista.
 */
export function poistaPaikka(db: Kanta, id: number): { tapahtumia: number } {
	vaadiPaikka(db, id);
	db.prepare('UPDATE paikat SET aktiivinen = 0 WHERE id = ?').run(id);
	const rivi = db.prepare('SELECT COUNT(*) c FROM tapahtumat WHERE paikka_id = ?').get(id) as {
		c: number;
	};
	return { tapahtumia: Number(rivi.c) };
}

/**
 * Lisää paikalle aliaksen (`niittypuistossa` → Niittypuisto, §R14).
 *
 * Toisin kuin nimimuodolla, sama alias EI ole kielletty toisella paikalla: paikkaosuma on
 * rajaus samaan tapaan kuin piirre, eikä "keskusta" voi kuulua vain yhdelle paikalle.
 * Duplikaatti samalle paikalle on idempotentti, ei virhe.
 */
export function lisaaPaikkaAlias(
	db: Kanta,
	paikkaId: number,
	alias: string,
	kirjaaja: Kirjaaja = 'kasin',
): { lisattiin: boolean; paikkaId: number } {
	vaadiPaikka(db, paikkaId);
	const siisti = vaadiTeksti(alias, 'Paikan alias');
	const tulos = db
		.prepare(
			`INSERT INTO paikka_aliakset (paikka_id, alias, alias_norm, kirjaaja) VALUES (?, ?, ?, ?)
			 ON CONFLICT (paikka_id, alias_norm) DO NOTHING`,
		)
		.run(paikkaId, siisti, norm(siisti), kirjaaja);
	return { lisattiin: Number(tulos.changes) > 0, paikkaId };
}

/** Poistaa paikan aliaksen. Kova poisto: aliakseen ei viittaa mikään tapahtuma. */
export function poistaPaikkaAlias(db: Kanta, aliasId: number): void {
	const tulos = db.prepare('DELETE FROM paikka_aliakset WHERE id = ?').run(aliasId);
	if (Number(tulos.changes) === 0) throw new Error(`Paikan aliasta id=${aliasId} ei ole.`);
}
