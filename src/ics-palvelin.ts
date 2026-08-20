// ICS-feedin tarjoilu LAN:iin. Vain luku: palvelin ei ota vastaan mitään eikä kirjoita kantaan.
//
// Kalenterisovellus tilaa feedin ja hakee sen uudestaan minuuttien välein, joten sisältö
// luetaan kannasta **joka pyynnöllä** — kanta on totuus (§C2), ei tämä prosessi.
import { createServer, type Server } from 'node:http';
import { createHash } from 'node:crypto';
import { avaaKanta } from './kanta.ts';
import { nielty } from './loki.ts';
import { vieIcs } from './ics.ts';

export const OLETUS_PORTTI = 8123;
export const POLKU = '/kalenteri.ics';

export type PalvelinOptiot = {
	portti?: number;
	/** `0.0.0.0` tarjoilee LAN:iin; testeissä `127.0.0.1`. */
	osoite?: string;
	/** Valmis kantakahva. Ilman tätä palvelin avaa oman ja sulkee sen `sulje()`ssa. */
	db?: ReturnType<typeof avaaKanta>;
	nimi?: string;
};

export type Palvelin = {
	server: Server;
	portti: number;
	url: string;
	sulje(): Promise<void>;
};

export function kaynnistaIcsPalvelin(optiot: PalvelinOptiot = {}): Promise<Palvelin> {
	const oma = optiot.db === undefined;
	const db = optiot.db ?? avaaKanta();
	const osoite = optiot.osoite ?? '0.0.0.0';
	// Portti 0 = käyttöjärjestelmä valitsee vapaan. Testi ei saa varata kiinteää porttia (§V3).
	const pyydetty = optiot.portti ?? Number(process.env.KALENTERI_ICS_PORT ?? OLETUS_PORTTI);

	const server = createServer((pyynto, vastaus) => {
		const polku = (pyynto.url ?? '/').split('?')[0];
		if (pyynto.method !== 'GET' && pyynto.method !== 'HEAD') {
			vastaus.writeHead(405, { allow: 'GET, HEAD' }).end();
			return;
		}
		if (polku !== POLKU && polku !== '/') {
			vastaus.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Ei löydy\n');
			return;
		}

		// ETag lasketaan **kannan tilasta** eikä tuotetusta tekstistä: teksti sisältää `DTSTAMP`in
		// (seinäkello), joten sen hash muuttuisi joka sekunti ja 304 ei osuisi koskaan. Tilaava
		// puhelin hakee feedin usein — turha 200 on turha siirto joka kerta.
		let etag: string;
		try {
			etag = `"${createHash('sha256').update(tilaLeima(db)).digest('hex').slice(0, 32)}"`;
		} catch (e) {
			nielty(db, 'ics', 'ETagin laskenta kaatui', e);
			vastaus.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end(`Virhe: ${(e as Error).message}\n`);
			return;
		}
		if (pyynto.headers['if-none-match'] === etag) {
			vastaus.writeHead(304, { etag }).end();
			return;
		}

		let teksti: string;
		try {
			teksti = vieIcs(db, { nimi: optiot.nimi });
		} catch (e) {
			// Tilaava puhelin hakee feedin taustalla eikä kukaan lue sen 500-vastausta: ilman
			// lokiriviä rikkinäinen feed näkyisi vasta siinä että kalenteri lakkaa päivittymästä.
			nielty(db, 'ics', 'ICS-feedin tuotto kaatui', e);
			// Virhe näkyy tilakoodina eikä tyhjänä kalenterina: hiljainen tyhjä feed saisi
			// tilaajan poistamaan kaikki tapahtumat näkyvistä ilman että kukaan huomaa.
			vastaus.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end(`Virhe: ${(e as Error).message}\n`);
			return;
		}

		const runko = Buffer.from(teksti, 'utf8');

		vastaus.writeHead(200, {
			'content-type': 'text/calendar; charset=utf-8',
			'content-disposition': 'inline; filename="kalenteri.ics"',
			'content-length': runko.length,
			etag,
			'cache-control': 'no-cache',
		});
		vastaus.end(pyynto.method === 'HEAD' ? undefined : runko);
	});

	return new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(pyydetty, osoite, () => {
			const kuuntelee = server.address();
			const portti = typeof kuuntelee === 'object' && kuuntelee ? kuuntelee.port : pyydetty;
			resolve({
				server,
				portti,
				url: `http://${osoite === '0.0.0.0' ? '127.0.0.1' : osoite}:${portti}${POLKU}`,
				sulje: () =>
					new Promise<void>((valmis) => {
						server.close(() => {
							if (oma) db.close();
							valmis();
						});
					}),
			});
		});
	});
}

/**
 * Kannan vientitila yhtenä merkkijonona: rivien määrä ja viimeisin muutosleima. Kaksi ajanhetkeä
 * joilla kanta on sama tuottavat saman leiman — juuri se ominaisuus jota ETag tarvitsee ja jota
 * `DTSTAMP`in sisältävällä tekstillä ei ole.
 */
function tilaLeima(db: ReturnType<typeof avaaKanta>): string {
	const r = db
		.prepare(
			`SELECT COUNT(*) c, COALESCE(MAX(COALESCE(muokattu_at, luotu_at)), '-') viimeisin,
			        COALESCE(SUM(id), 0) summa
			   FROM tapahtumat`,
		)
		.get() as { c: number; viimeisin: string; summa: number };
	// `SUM(id)` mukana, koska poisto + lisäys voi jättää rivimäärän ennalleen samalla sekunnilla.
	return `${r.c}|${r.summa}|${r.viimeisin}`;
}
