// T25: vienti kanta → kalenteri. **Backendistä riippumaton** ajuri.
//
// Tämä moduuli ei tiedä Googlesta mitään: se lukee `haeVientiin(db)`:n (sama muunnos jonka ICS
// käyttää, §V15) ja kutsuu `KalenteriBackend`-rajapintaa. Google-toteutus on `src/gcal.ts`,
// Apple/CalDAV olisi toinen tiedosto saman rajapinnan takana (§C2, §V14).
//
// Suunta on yksi: kanta → kalenteri (§C1). Kalenterista ei lueta mitään takaisin, joten
// kalenterissa käsin tehty muutos katoaa seuraavassa päivityksessä — tietoinen kauppa.
import type { avaaKanta } from './kanta.ts';
import { haeVientiin, type VientiTapahtuma } from './ics.ts';
import { debug, info, nielty, varoitus } from './loki.ts';

type Kanta = ReturnType<typeof avaaKanta>;

/** Vientikalenterin backend-nimi. Tuonnin lähde on eri (`gcal-vanha`, `src/tuonti.ts`). */
export const BACKEND = 'gcal';

/**
 * Mitä kalenteribackendin pitää osata. Tasan kolme operaatiota — kaikki muu (mitä viedään,
 * milloin, missä järjestyksessä) on tämän moduulin työtä, jotta uusi backend on yksi tiedosto
 * eikä uusi vientilogiikka.
 */
export type KalenteriBackend = {
	nimi: string;
	/** Luo tapahtuman ja palauttaa backendin oman tunnuksen. */
	luo(t: VientiTapahtuma): Promise<string>;
	/** Korvaa backendissä olevan rivin kannan tilalla. Ei osittaispäivitystä: kanta on totuus. */
	paivita(ulkoinenId: string, t: VientiTapahtuma): Promise<void>;
	/** Poistaa rivin. Saa olla no-op jos rivi on jo poissa (§V16: poisto ei saa jäädä jumiin). */
	poista(ulkoinenId: string): Promise<void>;
};

export type SynkkaRivi = {
	tapahtumaId: number;
	ulkoinenId: string | null;
	vietyAt: string | null;
	virhe: string | null;
};

export type VientiTulos = {
	luotu: number;
	paivitetty: number;
	ohitettu: number;
	/** Poistojonosta läpi menneet (T26). */
	poistettu: number;
	/** Rivit jotka jäivät jonoon virheen kanssa. Ei heitetä: yksi kaatunut rivi ei saa
	 *  estää muiden vientiä, ja §V16 vaatii että epäonnistunut näkyy jonossa. */
	virheet: { tapahtumaId: number; viesti: string }[];
};

/** `datetime('now')` (`2026-08-19 10:00:00`) ja ISO (`2026-08-19T10:00:00.000Z`) vertailukelpoisiksi. */
function leima(arvo: string): string {
	return arvo.replace('T', ' ').slice(0, 19);
}

function synkkaRivi(db: Kanta, backend: string, tapahtumaId: number): SynkkaRivi | null {
	const r = db
		.prepare(
			'SELECT tapahtuma_id, ulkoinen_id, viety_at, virhe FROM kalenteri_synkka WHERE backend = ? AND tapahtuma_id = ?',
		)
		.get(backend, tapahtumaId) as
		| { tapahtuma_id: number; ulkoinen_id: string | null; viety_at: string | null; virhe: string | null }
		| undefined;
	return r
		? { tapahtumaId: Number(r.tapahtuma_id), ulkoinenId: r.ulkoinen_id, vietyAt: r.viety_at, virhe: r.virhe }
		: null;
}

/**
 * Merkitsee tapahtuman jonoon: rivi on olemassa, `viety_at` on NULL. Idempotentti.
 *
 * T26 kutsuu tätä kirjoituksen yhteydessä; T25 kutsuu sitä itse ennen jokaista backend-kutsua,
 * jotta kesken jäänyt ajo jättää jäljen (§V16) eikä hiljaista hävikkiä.
 */
export function merkitseJonoon(db: Kanta, tapahtumaId: number, backend = BACKEND): void {
	const on = synkkaRivi(db, backend, tapahtumaId);
	if (on) {
		db.prepare(
			"UPDATE kalenteri_synkka SET viety_at = NULL, muokattu_at = datetime('now') WHERE backend = ? AND tapahtuma_id = ?",
		).run(backend, tapahtumaId);
		return;
	}
	db.prepare('INSERT INTO kalenteri_synkka (tapahtuma_id, backend) VALUES (?, ?)').run(tapahtumaId, backend);
}

function merkitseViedyksi(db: Kanta, backend: string, tapahtumaId: number, ulkoinenId: string): void {
	db.prepare(
		`UPDATE kalenteri_synkka
		 SET ulkoinen_id = ?, viety_at = datetime('now'), virhe = NULL, muokattu_at = datetime('now')
		 WHERE backend = ? AND tapahtuma_id = ?`,
	).run(ulkoinenId, backend, tapahtumaId);
}

function merkitseVirhe(db: Kanta, backend: string, tapahtumaId: number, viesti: string): void {
	// `viety_at` jätetään ennalleen: jos rivi oli aiemmin viety, se on yhä kalenterissa —
	// virhe kertoo vain että *viimeisin* muutos ei mennyt läpi.
	db.prepare(
		"UPDATE kalenteri_synkka SET virhe = ?, muokattu_at = datetime('now') WHERE backend = ? AND tapahtuma_id = ?",
	).run(viesti.slice(0, 500), backend, tapahtumaId);
}

/**
 * Onko tapahtuma muuttunut vientinsä jälkeen. Vertailu on sekunnin tarkkuudella, joten raja on
 * `>=`: saman sekunnin sisällä tehty muokkaus viedään mieluummin turhaan uudestaan kuin
 * jätetään hiljaa viemättä.
 */
function muuttunutViennnistaJalkeen(t: VientiTapahtuma, vietyAt: string): boolean {
	return leima(t.muokattuAt ?? t.luotuAt) >= leima(vietyAt);
}

/**
 * Sarjan poikkeusrivi (`RECURRENCE-ID`) ei mene tästä läpi. Google vaatii poikkeukselle
 * sarjan *instanssin* patchaamisen eikä hyväksy sitä omana tapahtumana — väärin tehtynä
 * kalenteriin tulisi sekä alkuperäinen että siirretty kerta (§R15:n duplikaattivika).
 * Rivi jää jonoon virheen kanssa eikä katoa hiljaa (§V16).
 */
const POIKKEUS_VIRHE = 'sarjapoikkeus: vienti ei tue RECURRENCE-ID-riviä vielä (ICS-feed näyttää sen oikein)';

/**
 * Vie kaikki viemättömät ja muuttuneet tapahtumat. Palauttaa laskurit; virheet eivät heitä
 * vaan jäävät riveille.
 */
export async function vieKalenteriin(db: Kanta, backend: KalenteriBackend): Promise<VientiTulos> {
	const tulos: VientiTulos = { luotu: 0, paivitetty: 0, ohitettu: 0, poistettu: 0, virheet: [] };

	// Poistot ensin: jos sama otsikko luodaan uudestaan, vanha orpo ei jää kalenteriin sen
	// rinnalle edes hetkeksi.
	tulos.poistettu = await ajaPoistojono(db, backend, tulos);

	for (const t of haeVientiin(db)) {
		const rivi = synkkaRivi(db, backend.nimi, t.id);

		if (t.sarjaId !== null) {
			if (!rivi) merkitseJonoon(db, t.id, backend.nimi);
			merkitseVirhe(db, backend.nimi, t.id, POIKKEUS_VIRHE);
			tulos.virheet.push({ tapahtumaId: t.id, viesti: POIKKEUS_VIRHE });
			continue;
		}

		const luotava = !rivi?.ulkoinenId;
		if (!luotava && rivi!.vietyAt && !muuttunutViennnistaJalkeen(t, rivi!.vietyAt) && !rivi!.virhe) {
			tulos.ohitettu++;
			continue;
		}

		if (!rivi) merkitseJonoon(db, t.id, backend.nimi);

		try {
			if (luotava) {
				const ulkoinenId = await backend.luo(t);
				merkitseViedyksi(db, backend.nimi, t.id, ulkoinenId);
				tulos.luotu++;
			} else {
				await backend.paivita(rivi!.ulkoinenId!, t);
				merkitseViedyksi(db, backend.nimi, t.id, rivi!.ulkoinenId!);
				tulos.paivitetty++;
			}
		} catch (e) {
			const viesti = (e as Error).message;
			merkitseVirhe(db, backend.nimi, t.id, viesti);
			tulos.virheet.push({ tapahtumaId: t.id, viesti });
			// Rivi jää jonoon ja näkyy `/vienti`ssä, mutta *milloin* ja *monennellako yrityksellä*
			// se epäonnistui ei näy siellä — jono kertoo tilan, loki kertoo tapahtumat (T34).
			nielty(db, 'vienti', `Tapahtuman ${t.id} vienti epäonnistui`, e, {
				data: { tapahtumaId: t.id, otsikko: t.otsikko, toiminto: luotava ? 'luo' : 'paivita' },
			});
		}
	}

	return tulos;
}

/**
 * Poistaa tapahtuman kalenterista. Kutsuttava **ennen** kannan rivin poistoa: `kalenteri_synkka`
 * on FK-cascadella kiinni tapahtumassa, joten poistetun rivin ulkoinen id katoaa mukana ja
 * kalenteriin jäisi orpo tapahtuma jota mikään ei enää päivitä.
 */
export async function poistaVienti(db: Kanta, backend: KalenteriBackend, tapahtumaId: number): Promise<boolean> {
	const rivi = synkkaRivi(db, backend.nimi, tapahtumaId);
	if (!rivi?.ulkoinenId) return false;
	await backend.poista(rivi.ulkoinenId);
	db.prepare('DELETE FROM kalenteri_synkka WHERE backend = ? AND tapahtuma_id = ?').run(backend.nimi, tapahtumaId);
	return true;
}

// ── Poistojono (T26) ────────────────────────────────────────────────────────

/**
 * Merkitsee tapahtuman kalenterikopion poistettavaksi. Kutsuttava **ennen** kannan rivin
 * poistoa: `kalenteri_synkka` katoaa cascadessa, ja ilman jonoa pilveen jäisi orpo rivi jota
 * mikään ei enää tunne (§V16 toiseen suuntaan).
 *
 * Ei verkkoa, ei backendia: kirjoituspolku ei saa odottaa kalenteria eikä kaatua siihen.
 */
export function merkitsePoistoJonoon(db: Kanta, tapahtumaId: number, backend = BACKEND): boolean {
	const rivi = synkkaRivi(db, backend, tapahtumaId);
	if (!rivi?.ulkoinenId) return false;
	const otsikko = db.prepare('SELECT otsikko FROM tapahtumat WHERE id = ?').get(tapahtumaId) as
		| { otsikko: string }
		| undefined;
	db.prepare(
		`INSERT INTO kalenteri_poistojono (backend, ulkoinen_id, otsikko) VALUES (?, ?, ?)
		 ON CONFLICT (backend, ulkoinen_id) DO NOTHING`,
	).run(backend, rivi.ulkoinenId, otsikko?.otsikko ?? null);
	return true;
}

export type PoistoJonoRivi = { id: number; ulkoinenId: string; otsikko: string | null; virhe: string | null };

/** Mitä odottaa poistoa kalenterista. Sivu näyttää tämän jonon vientijonon rinnalla. */
export function poistoJonossa(db: Kanta, backend = BACKEND): PoistoJonoRivi[] {
	return db
		.prepare('SELECT id, ulkoinen_id, otsikko, virhe FROM kalenteri_poistojono WHERE backend = ? ORDER BY id')
		.all(backend)
		.map((r) => ({
			id: Number(r.id),
			ulkoinenId: r.ulkoinen_id as string,
			otsikko: r.otsikko as string | null,
			virhe: r.virhe as string | null,
		}));
}

/** Ajaa poistojonon. Rivi katoaa jonosta vasta kun backend on vahvistanut poiston. */
async function ajaPoistojono(db: Kanta, backend: KalenteriBackend, tulos: VientiTulos): Promise<number> {
	let poistettu = 0;
	for (const r of poistoJonossa(db, backend.nimi)) {
		try {
			await backend.poista(r.ulkoinenId);
			db.prepare('DELETE FROM kalenteri_poistojono WHERE id = ?').run(r.id);
			poistettu++;
		} catch (e) {
			const viesti = (e as Error).message;
			db.prepare(
				"UPDATE kalenteri_poistojono SET virhe = ?, yritetty_at = datetime('now') WHERE id = ?",
			).run(viesti.slice(0, 500), r.id);
			tulos.virheet.push({ tapahtumaId: -r.id, viesti: `poisto ${r.otsikko ?? r.ulkoinenId}: ${viesti}` });
			nielty(db, 'vienti', `Poisto kalenterista epäonnistui (${r.otsikko ?? r.ulkoinenId})`, e, {
				data: { poistojonoId: r.id, ulkoinenId: r.ulkoinenId },
			});
		}
	}
	return poistettu;
}

/**
 * §V16:n luku: mitä on viemättä tai virheessä. Sivu (T27/T26) näyttää tämän — kalenteri joka
 * kertoo mitä puuttuu on parempi kuin kalenteri joka näyttää melkein kaiken.
 */
export function jonossa(db: Kanta, backend = BACKEND): (SynkkaRivi & { otsikko: string; alku: string })[] {
	return db
		.prepare(
			`SELECT s.tapahtuma_id, s.ulkoinen_id, s.viety_at, s.virhe, t.otsikko, t.alku
			 FROM kalenteri_synkka s JOIN tapahtumat t ON t.id = s.tapahtuma_id
			 WHERE s.backend = ? AND (s.viety_at IS NULL OR s.virhe IS NOT NULL)
			 ORDER BY t.alku, t.id`,
		)
		.all(backend)
		.map((r) => ({
			tapahtumaId: Number(r.tapahtuma_id),
			ulkoinenId: r.ulkoinen_id as string | null,
			vietyAt: r.viety_at as string | null,
			virhe: r.virhe as string | null,
			otsikko: r.otsikko as string,
			alku: r.alku as string,
		}));
}

// ── Laukaisu kirjoituksesta (T26) ───────────────────────────────────────────

/**
 * Vientibackend jos se on käytettävissä, muuten `null`. Ei koskaan heitä: kirjoituspolku ei saa
 * kaatua siihen että kalenteri on konfiguroimatta tai testi ajaa stubilla (§C7).
 *
 * Dynaaminen import, koska `src/gcal.ts` importoi tämän moduulin tyyppinsä takia — staattinen
 * import tekisi kehän.
 */
export async function vientiBackend(db?: Kanta): Promise<KalenteriBackend | null> {
	if (process.env.GOOGLE_STUB === 'true') return null;
	if (!process.env.GOOGLE_TARGET_CALENDAR_ID || !process.env.GOOGLE_SA_KEY_PATH) return null;
	try {
		const { gcalBackend } = await import('./gcal.ts');
		return gcalBackend();
	} catch (e) {
		// Tämä oli T34:ää ennen täysin hiljainen: konfiguroitu mutta latauksessa kaatunut backend
		// näytti täsmälleen samalta kuin konfiguroimaton, ja jono vain kasvoi ilman syytä.
		if (db) nielty(db, 'vienti', 'Vientibackendin lataus epäonnistui', e);
		return null;
	}
}

/**
 * Laukaisee vientijonon kirjoituksen jälkeen. **Ei kaada kirjoitusta**: tapahtuma on jo kannassa
 * (totuus, §C1), ja kalenteri on kopio. Kaatunut vienti jää jonoon ja näkyy sivulla (§V16),
 * eikä kutsuja odota sitä ellei se halua.
 *
 * Palauttaa `null` kun backendia ei ole (stub, konfiguroimaton) — silloin jono vain kasvaa,
 * mikä on oikea tila eikä virhe.
 */
export async function laukaiseVienti(db: Kanta): Promise<VientiTulos | null> {
	const backend = await vientiBackend(db);
	if (!backend) {
		// `debug` eikä `info`: tämä toistuu joka kirjoituksella stub- ja testiajoissa, ja
		// oletustason loki täyttyisi tiedosta joka on normaali tila eikä havainto.
		debug(db, 'vienti', 'Vientibackendia ei ole — jono jää odottamaan');
		return null;
	}
	const alkoi = Date.now();
	try {
		const tulos = await vieKalenteriin(db, backend);
		const taso = tulos.virheet.length ? varoitus : info;
		taso(db, 'vienti', 'Vientiyritys', {
			data: { ...tulos, virheet: tulos.virheet.length, kestoMs: Date.now() - alkoi, backend: backend.nimi },
		});
		return tulos;
	} catch (e) {
		// Ajuri nielee jo rivikohtaiset virheet; tänne pääsee vain koko ajon kaataja
		// (esim. token-haku). Jono säilyy, joten mitään ei katoa — mutta *syy* katosi ennen
		// T34:ää, koska useimmat kutsujat heittävät paluuarvon pois (`void laukaiseVienti`).
		nielty(db, 'vienti', 'Vientiajo kaatui kokonaan', e, { data: { kestoMs: Date.now() - alkoi } });
		return { luotu: 0, paivitetty: 0, ohitettu: 0, poistettu: 0, virheet: [{ tapahtumaId: 0, viesti: (e as Error).message }] };
	}
}

/**
 * Testibackend: pitää tapahtumat muistissa. Käytössä `GOOGLE_STUB=true` -poluilla (§C7), jotta
 * ajurin logiikka on testattavissa ilman verkkoa ja ilman perheen oikeaa kalenteria.
 */
export function muistiBackend(nimi = BACKEND): KalenteriBackend & {
	rivit: Map<string, VientiTapahtuma>;
	kutsut: { op: string; id: string }[];
	kaadaSeuraava: (viesti: string | null) => void;
} {
	const rivit = new Map<string, VientiTapahtuma>();
	const kutsut: { op: string; id: string }[] = [];
	let kaatuu: string | null = null;
	let seuraava = 1;

	const ehkaKaada = () => {
		if (kaatuu) {
			const v = kaatuu;
			kaatuu = null;
			throw new Error(v);
		}
	};

	return {
		nimi,
		rivit,
		kutsut,
		kaadaSeuraava: (viesti) => {
			kaatuu = viesti;
		},
		async luo(t) {
			ehkaKaada();
			const id = `stub-${seuraava++}`;
			rivit.set(id, t);
			kutsut.push({ op: 'luo', id });
			return id;
		},
		async paivita(ulkoinenId, t) {
			ehkaKaada();
			rivit.set(ulkoinenId, t);
			kutsut.push({ op: 'paivita', id: ulkoinenId });
		},
		async poista(ulkoinenId) {
			ehkaKaada();
			rivit.delete(ulkoinenId);
			kutsut.push({ op: 'poista', id: ulkoinenId });
		},
	};
}
