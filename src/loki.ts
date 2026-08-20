// Koneen jälki kantataulussa, ei tiedostossa (§C3). Syy on mitattu: sivu pyöri ilman
// prosessinvalvontaa eikä sen stdoutia lukenut kukaan (§R84) — "miksi tämä ei toiminut" vaati
// palvelimelle kirjautumisen, ja vastaus oli jo kadonnut.
//
// **Loki on havainto, ei portti.** Mikään päätös ei saa riippua siitä mitä täällä lukee.
import type { avaaKanta } from './kanta.ts';

type Kanta = ReturnType<typeof avaaKanta>;

export type Taso = 'debug' | 'info' | 'varoitus' | 'virhe';

export type LokiRivi = {
	id: number;
	aika: string;
	taso: Taso;
	lahde: string;
	viesti: string;
	data: unknown;
	ajo_id: number | null;
};

export type LokiLisa = { data?: unknown; ajoId?: number | null };

/**
 * Yksi lokirivi. **Ei koskaan heitä**: lokitus joka voi kaataa kutsujansa kääntää havainnon
 * viaksi. Jos kirjoitus kantaan epäonnistuu, jäljelle jää stderr — huono, mutta parempi kuin
 * kaatunut ajo.
 */
export function loki(db: Kanta, taso: Taso, lahde: string, viesti: string, lisa: LokiLisa = {}): void {
	try {
		db.prepare('INSERT INTO loki (taso, lahde, viesti, data_json, ajo_id) VALUES (?, ?, ?, ?, ?)').run(
			taso,
			lahde,
			viesti,
			lisa.data === undefined ? null : JSON.stringify(lisa.data),
			lisa.ajoId ?? null,
		);
	} catch (e) {
		console.error(`[loki] kirjoitus epäonnistui: ${(e as Error).message} — ${lahde}: ${viesti}`);
	}
}

export const debug = (db: Kanta, lahde: string, viesti: string, lisa?: LokiLisa) =>
	loki(db, 'debug', lahde, viesti, lisa);
export const info = (db: Kanta, lahde: string, viesti: string, lisa?: LokiLisa) =>
	loki(db, 'info', lahde, viesti, lisa);
export const varoitus = (db: Kanta, lahde: string, viesti: string, lisa?: LokiLisa) =>
	loki(db, 'varoitus', lahde, viesti, lisa);
export const virhe = (db: Kanta, lahde: string, viesti: string, lisa?: LokiLisa) =>
	loki(db, 'virhe', lahde, viesti, lisa);

/**
 * Nielty virhe lokiin yhdellä kutsulla (§V23). `catch`-haarassa on joko `throw` tai tämä —
 * tyhjä blokki ja pelkkä `console.error` ovat molemmat sitä että tieto katoaa.
 */
export function nielty(db: Kanta, lahde: string, viesti: string, e: unknown, lisa: LokiLisa = {}): void {
	const syy = e instanceof Error ? e.message : String(e);
	virhe(db, lahde, `${viesti}: ${syy}`, {
		...lisa,
		data: { ...(lisa.data as object | undefined), virhe: syy, stack: e instanceof Error ? e.stack : undefined },
	});
}

/** `/loki`-näkymä: uusin ensin, suodatus tasolla ja lähteellä. */
export function haeLoki(
	db: Kanta,
	optiot: { taso?: Taso; lahde?: string; ajoId?: number; raja?: number } = {},
): LokiRivi[] {
	const ehdot: string[] = [];
	const arvot: (string | number)[] = [];
	if (optiot.taso) (ehdot.push('taso = ?'), arvot.push(optiot.taso));
	if (optiot.lahde) (ehdot.push('lahde = ?'), arvot.push(optiot.lahde));
	if (optiot.ajoId !== undefined) (ehdot.push('ajo_id = ?'), arvot.push(optiot.ajoId));
	const missa = ehdot.length ? `WHERE ${ehdot.join(' AND ')}` : '';

	const rivit = db
		.prepare(`SELECT * FROM loki ${missa} ORDER BY id DESC LIMIT ?`)
		.all(...arvot, optiot.raja ?? 200) as Record<string, unknown>[];

	return rivit.map((r) => ({
		id: Number(r.id),
		aika: String(r.aika),
		taso: String(r.taso) as Taso,
		lahde: String(r.lahde),
		viesti: String(r.viesti),
		data: r.data_json === null ? null : turvallinenJson(String(r.data_json)),
		ajo_id: r.ajo_id === null ? null : Number(r.ajo_id),
	}));
}

/** Lokin lukeminen ei saa kaatua siihen että joku kirjoitti kelvotonta JSONia. */
function turvallinenJson(s: string): unknown {
	try {
		return JSON.parse(s);
	} catch {
		return s;
	}
}

/** Lähteet joita lokissa esiintyy — `/loki`-näkymän suodatinvalikko. */
export function lokinLahteet(db: Kanta): string[] {
	return (db.prepare('SELECT DISTINCT lahde FROM loki ORDER BY lahde').all() as Record<string, unknown>[]).map(
		(r) => String(r.lahde),
	);
}
