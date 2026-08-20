// Tapahtumamuisti: se mitä kalenterissa jo on, mallin nähtäväksi.
//
// VISION sanoo tapahtumamuistin olevan tunnistuksen **tärkein** apu — *"neuvola siirtyy 16.9"*
// ratkeaa katsomalla kenellä on neuvola kalenterissa. Tämän moduulin ainoa tehtävä on tarjoilla
// se tieto raakana; päätös "mikä näistä" on mallin (§C3, §R33: 3 ajoa × 8/8 kun kalenteri
// annettiin karsimatta).
//
// **Ei otsikkomatchausta, ei pisteytystä, ei parasta osumaa.** Karsittu ehdokaslista ei voi olla
// monitulkintainen, joten karsinta veisi mallilta myös kyvyn huomata olevansa epävarma — ja
// silloin "kumpaa tarkoitat" -kysymys ei synny koskaan.
import type { avaaKanta } from './kanta.ts';
import { kuvaus as toistonKuvaus } from './toisto.ts';
import { merkitseJonoon, merkitsePoistoJonoon } from './vienti.ts';

type Kanta = ReturnType<typeof avaaKanta>;

export type MuistiTapahtuma = {
	id: number;
	otsikko: string;
	laji: 'ajallinen' | 'koko_paiva' | 'monipaivainen';
	alku: string;
	loppu: string | null;
	henkilot: string[];
	/**
	 * Toistuvuus ihmisluettavana ("toistuu viikoittain sa 2026-05-31 asti"), `null` jos kertaluontoinen.
	 * Malli näkee tämän muistilistassa: ilman sitä se ei voi tietää että rivi kattaa muitakin
	 * päiviä kuin `alku`n, ja "siirretäänkö tanssit" -kysymykset menisivät väärin.
	 */
	toisto: string | null;
};

/** Oletusikkuna viestin saapumispäivän ympärillä. Mitattava valinta, ei arvattu — ks. SKILL.md. */
export const IKKUNA_VRK = 60;

function paivaMuutos(viite: Date, vrk: number): string {
	const d = new Date(viite);
	d.setDate(d.getDate() + vrk);
	return d.toISOString().slice(0, 10);
}

/**
 * Tapahtumat aikaikkunalta, uusin ensin ei — **aikajärjestyksessä**, koska malli lukee listan
 * ylhäältä alas ja kalenterijärjestys on se jossa ihminenkin ne ajattelee.
 *
 * Vertailu tehdään päivätasolla (`alku` alkaa aina `YYYY-MM-DD`:llä), joten kellonaika ei
 * vaikuta ikkunan rajaan.
 */
export function haeLahitapahtumat(
	db: Kanta,
	optiot: { viite?: string | Date; ikkunaVrk?: number; raja?: number } = {},
): MuistiTapahtuma[] {
	const viite = optiot.viite ? new Date(optiot.viite) : new Date();
	const ikkuna = optiot.ikkunaVrk ?? IKKUNA_VRK;
	const alkuRaja = paivaMuutos(viite, -ikkuna);
	const loppuRaja = paivaMuutos(viite, ikkuna);

	const rivit = db
		.prepare(
			`SELECT id, otsikko, laji, alku, loppu, toisto_saanto, toisto_loppu_pvm, toisto_kerrat
			 FROM tapahtumat
			 WHERE substr(alku, 1, 10) BETWEEN ? AND ?
			 ORDER BY alku, id
			 LIMIT ?`,
		)
		.all(alkuRaja, loppuRaja, optiot.raja ?? 100) as ToistoRivi[];

	if (rivit.length === 0) return [];

	const linkit = db
		.prepare(
			`SELECT th.tapahtuma_id AS tid, h.nimi AS nimi
			 FROM tapahtuma_henkilot th JOIN henkilot h ON h.id = th.henkilo_id
			 ORDER BY th.tapahtuma_id, h.id`,
		)
		.all() as { tid: number; nimi: string }[];

	return rivit.map((r) => muistiRivi(r, linkit.filter((l) => l.tid === r.id).map((l) => l.nimi)));
}

type ToistoRivi = Omit<MuistiTapahtuma, 'henkilot' | 'toisto'> & {
	toisto_saanto: string | null;
	toisto_loppu_pvm: string | null;
	toisto_kerrat: number | null;
};

/**
 * Kannan rivi → mallille näytettävä muoto. Yksi muunnos molemmille lukupoluille: jos toisto
 * muotoiltaisiin kahdessa paikassa, ne eriytyisivät ensimmäisessä muutoksessa eikä mikään kaatuisi.
 */
function muistiRivi(r: ToistoRivi, henkilot: string[]): MuistiTapahtuma {
	const { toisto_saanto, toisto_loppu_pvm, toisto_kerrat, ...perus } = r;
	return {
		...perus,
		henkilot,
		toisto: toisto_saanto
			? toistonKuvaus(
					toisto_saanto,
					toisto_kerrat !== null
						? { loppuPvm: null, kerrat: toisto_kerrat }
						: { loppuPvm: toisto_loppu_pvm!, kerrat: null },
				)
			: null,
	};
}

/**
 * Tapahtumat mallille luettavana listana. Muoto on tarkoituksella tylsä: yksi rivi per
 * tapahtuma, `id` ensin, koska malli palauttaa juuri sen id:n takaisin.
 */
export function tapahtumatTekstina(tapahtumat: MuistiTapahtuma[]): string {
	if (tapahtumat.length === 0) return '(kalenteri on tyhjä)';
	return tapahtumat
		.map((t) => {
			const henkilot = t.henkilot.length > 0 ? t.henkilot.join(', ') : 'ei henkilöä';
			const aika = t.loppu ? `${t.alku} – ${t.loppu}` : t.alku;
			return `- id ${t.id}: ${t.otsikko} — ${henkilot} — ${aika}${t.toisto ? ` — ${t.toisto}` : ''}`;
		})
		.join('\n');
}

/** Yksi tapahtuma id:llä. Portti käyttää tätä varmistaakseen että mallin viittaus on olemassa. */
export function haeTapahtuma(db: Kanta, id: number): MuistiTapahtuma | null {
	const rivi = db
		.prepare(
			`SELECT id, otsikko, laji, alku, loppu, toisto_saanto, toisto_loppu_pvm, toisto_kerrat
			 FROM tapahtumat WHERE id = ?`,
		)
		.get(id) as ToistoRivi | undefined;
	if (!rivi) return null;
	const henkilot = db
		.prepare(
			`SELECT h.nimi AS nimi FROM tapahtuma_henkilot th JOIN henkilot h ON h.id = th.henkilo_id
			 WHERE th.tapahtuma_id = ? ORDER BY h.id`,
		)
		.all(id) as { nimi: string }[];
	return muistiRivi(rivi, henkilot.map((h) => h.nimi));
}

/**
 * Siirtää olemassa olevan tapahtuman. **Päivittää rivin, ei luo uutta** — vanha botti kaatui
 * juuri tähän (§R15: duplikaatteja 4 kpl). `muokattu_at` erottaa siirretyn tapahtuman
 * alkuperäisestä ilman että historiaa tarvitsee arvailla.
 */
export function siirraTapahtuma(
	db: Kanta,
	id: number,
	aika: { alku: string; loppu?: string | null; laji?: MuistiTapahtuma['laji'] },
): boolean {
	const nykyinen = haeTapahtuma(db, id);
	if (!nykyinen) return false;
	db.prepare(
		`UPDATE tapahtumat SET alku = ?, loppu = ?, laji = ?, muokattu_at = datetime('now') WHERE id = ?`,
	).run(aika.alku, aika.loppu ?? null, aika.laji ?? nykyinen.laji, id);
	// T26: siirto on muutos jonka kalenterin pitää nähdä. Merkintä ennen paluuta, jotta
	// siirto ei voi onnistua kannassa ja jäädä hiljaa viemättä.
	merkitseJonoon(db, id);
	return true;
}

/**
 * Poistaa tapahtuman kannasta ja **jonouttaa kalenterikopion poiston** (T26).
 *
 * Järjestys on tärkeä: `kalenteri_synkka` katoaa cascadessa tapahtuman mukana, joten ulkoinen id
 * on otettava talteen ennen poistoa. Jälkeenpäin sitä ei ole enää mistä lukea, ja kalenteriin
 * jäisi rivi jota mikään ei tunne.
 */
export function poistaTapahtuma(db: Kanta, id: number): boolean {
	const on = db.prepare('SELECT id FROM tapahtumat WHERE id = ?').get(id);
	if (!on) return false;
	merkitsePoistoJonoon(db, id);
	db.prepare('DELETE FROM tapahtumat WHERE id = ?').run(id);
	return true;
}
