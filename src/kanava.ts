// Kysymyskanava: se rajapinta jonka kautta malli tavoittaa ihmisen kesken ajon.
//
// Kanava on MEKANISMI, kysyminen on tavoite (SPEC §G). V1:ssä kanava on CLI:n stdin,
// V4:ssä Telegram — ja `src/tools/kysy.ts` ei saa tietää kumpaa käytetään. Siksi tässä
// on rajapinta + rekisteri, ei suoraa stdin-lukua toolin sisällä.
//
// Vastaamatta jättäminen on KELVOLLINEN lopputulos (SPEC §V10): tyhjä vastaus palautuu
// mallille eksplisiittisenä "ei vastausta", ei virheenä eikä tyhjänä merkkijonona jonka
// malli voisi tulkita hyväksynnäksi.

export type KysymysPyynto = {
	/** Mallin muotoilema kysymys sellaisenaan. Koodi ei muotoile sitä uusiksi (§C3). */
	kysymys: string;
	/** Valinnaiset vaihtoehdot. Kanava saa näyttää ne, mutta vastaus ei ole rajattu niihin. */
	vaihtoehdot?: string[];
	/** Kuinka kauan ihmistä odotetaan. Ylitys → `aikakatkaisu`, ei arvausta. */
	aikakatkaisuMs?: number;
};

export type Vastaus =
	| { vastattiin: true; vastaus: string }
	| { vastattiin: false; syy: 'tyhja' | 'aikakatkaisu' | 'ei-kanavaa' };

export interface Kanava {
	/** Kanavan nimi lokia ja auditointia varten (`cli`, `stub`, myöhemmin `telegram`). */
	readonly nimi: string;
	kysy(pyynto: KysymysPyynto, signal?: AbortSignal): Promise<Vastaus>;
}

export const OLETUS_AIKAKATKAISU_MS = 120_000;

export function oletusAikakatkaisu(env: NodeJS.ProcessEnv = process.env): number {
	const raaka = env.KALENTERI_KYSY_TIMEOUT_MS;
	if (!raaka) return OLETUS_AIKAKATKAISU_MS;
	const n = Number.parseInt(raaka, 10);
	if (!Number.isFinite(n) || n <= 0) {
		throw new Error(`KALENTERI_KYSY_TIMEOUT_MS ei ole positiivinen kokonaisluku: ${raaka}`);
	}
	return n;
}

// ---------------------------------------------------------------------------
// Rekisteri
// ---------------------------------------------------------------------------

let nykyinen: Kanava | null = null;

/** Asettaa kanavan prosessin ajaksi. Testit ja CLI kutsuvat tätä; tooli ei koskaan. */
export function asetaKanava(kanava: Kanava | null): void {
	nykyinen = kanava;
}

/**
 * Kanava jota tooli käyttää. Jos mitään ei ole asetettu, ratkaistaan ympäristöstä:
 * `KALENTERI_KANAVA=cli` (oletus) tai `=ei` (kysyminen ei ole käytettävissä).
 *
 * Tuntematon arvo heittää — hiljainen paluu `ei-kanavaan` näyttäisi siltä että ihminen
 * jätti vastaamatta, vaikka kyse on konfiguraatiovirheestä.
 */
export function haeKanava(env: NodeJS.ProcessEnv = process.env): Kanava {
	if (nykyinen) return nykyinen;
	const valinta = env.KALENTERI_KANAVA ?? 'cli';
	if (valinta === 'cli') return cliKanava();
	if (valinta === 'ei') return eiKanavaa();
	throw new Error(`Tuntematon KALENTERI_KANAVA: ${valinta} (odotettiin 'cli' tai 'ei')`);
}

// ---------------------------------------------------------------------------
// Adapterit
// ---------------------------------------------------------------------------

/**
 * Kanava jota ei ole. Ei heitä: mallin pitää saada tietää ettei kysyminen onnistu, jotta
 * se voi lopettaa ilman tapahtumaa sen sijaan että arvaisi (§V10).
 */
export function eiKanavaa(): Kanava {
	return {
		nimi: 'ei',
		async kysy() {
			return { vastattiin: false, syy: 'ei-kanavaa' };
		},
	};
}

/**
 * Skriptattu kanava testeihin: vastaukset annetaan etukäteen, mitään ei odoteta.
 * `null` listalla tarkoittaa "ihminen ei vastannut". Kysytyt kysymykset jäävät talteen,
 * jotta testi voi assertoida ETTÄ kysyttiin ja MITÄ kysyttiin.
 */
export function stubKanava(vastaukset: (string | null)[] = []): Kanava & {
	readonly kysytyt: KysymysPyynto[];
} {
	const jono = [...vastaukset];
	const kysytyt: KysymysPyynto[] = [];
	return {
		nimi: 'stub',
		kysytyt,
		async kysy(pyynto) {
			kysytyt.push(pyynto);
			// Jono loppui = ihminen ei vastannut. Ei heitä, koska loppuunkulunut jono on
			// juuri se tilanne jota V10 kuvaa, ei testin rikkoutuminen.
			const seuraava = jono.length > 0 ? jono.shift()! : null;
			if (seuraava === null || seuraava.trim() === '') return { vastattiin: false, syy: 'tyhja' };
			return { vastattiin: true, vastaus: seuraava.trim() };
		},
	};
}

/**
 * CLI-kanava: kysymys stdoutiin, vastaus stdinistä.
 *
 * Ei-interaktiivinen stdin (putki, suljettu, ei TTY:tä) → `tyhja`, ei jumitusta. Tämä on
 * V1:n kanava; V4:n Telegram-adapteri toteuttaa saman rajapinnan eikä tooli muutu.
 */
export function cliKanava(
	sisaan: NodeJS.ReadableStream & { isTTY?: boolean } = process.stdin,
	// Kysymys menee STDERRIIN, ei stdoutiin: `flue run` varaa stdoutin lopputulokselle ja
	// `--json`-envelopelle (mitattu T12:ssa — kysymys valui JSON-putken sekaan). Kysymys on
	// käyttöliittymää, ei ajon tulos.
	ulos: NodeJS.WritableStream = process.stderr,
): Kanava {
	return {
		nimi: 'cli',
		async kysy(pyynto, signal) {
			const { createInterface } = await import('node:readline/promises');

			ulos.write(`\n❓ ${pyynto.kysymys}\n`);
			if (pyynto.vaihtoehdot?.length) {
				for (const v of pyynto.vaihtoehdot) ulos.write(`   - ${v}\n`);
			}
			ulos.write('> ');

			const rl = createInterface({ input: sisaan, output: ulos, terminal: false });
			const ohjain = new AbortController();
			const kesto = pyynto.aikakatkaisuMs ?? oletusAikakatkaisu();
			const kello = setTimeout(() => ohjain.abort(new Error('aikakatkaisu')), kesto);
			// Suljettu stdin ei tuota riviä EIKÄ virhettä — `rl.question` jäisi roikkumaan ikuisesti
			// (mitattu T12:ssa: testi aikakatkaistui 5 s:iin). `close` on ainoa signaali EOF:sta.
			rl.once('close', () => ohjain.abort(new Error('suljettu')));
			// `AbortSignal.any` eikä käsin lisätty kuuntelija: ajon peruutus voi ehtiä tapahtua jo
			// ennen tätä riviä, ja `addEventListener(..., { once: true })` ei laukea jo abortoidulle
			// signaalille — se jäi huomaamatta ja jumitti ajon (mitattu T12:ssa).
			const yhdistetty = signal ? AbortSignal.any([ohjain.signal, signal]) : ohjain.signal;

			try {
				const rivi = await rl.question('', { signal: yhdistetty });
				return rivi.trim() === ''
					? { vastattiin: false, syy: 'tyhja' }
					: { vastattiin: true, vastaus: rivi.trim() };
			} catch {
				// V23-poikkeus: vastaamatta jääminen on kelvollinen lopputulos (§V10), ei nielty
				// virhe — ja se **kirjataan**: `kirjaavaKanava` (`src/ajojono.ts`) nostaa jokaisesta
				// vastaamattomasta kysymyksestä varoituksen odotusaikoineen. Kanava ei tunne kantaa.
				// Erottelu on mallille merkityksellinen: aikakatkaisu voi olla yritettävissä uudestaan
				// toisella kanavalla, suljettu stdin tai peruttu ajo ei.
				const syy = (ohjain.signal.reason as Error | undefined)?.message;
				return { vastattiin: false, syy: syy === 'aikakatkaisu' ? 'aikakatkaisu' : 'tyhja' };
			} finally {
				clearTimeout(kello);
				rl.close();
			}
		},
	};
}

/**
 * Sivukanava (T28): kysymys jää **odottamaan** ja ihminen vastaa selaimesta.
 *
 * Ero CLI-kanavaan on ajallinen, ei rakenteellinen: stdin on auki koko ajon, mutta selain
 * lataa sivun uudestaan monta kertaa kysymyksen ja vastauksen välissä. Siksi kysymys
 * säilötään tänne ja `vastaa()` päästää saman ajon jatkumaan — tooli, agentti eikä prompti
 * muutu (§C6). Sama rakenne kantaa myöhemmin Telegramin: sielläkin vastaus tulee eri
 * yhteydestä kuin kysymys.
 *
 * Yksi kysymys kerrallaan: ajoja on sivulla yksi kerrallaan (kanava ja kannan kahva ovat
 * prosessinlaajuisia), joten toinen samanaikainen kysymys olisi merkki bugista eikä tilanne
 * jota kannattaa tukea hiljaa.
 */
export function sivuKanava(): Kanava & {
	/** Avoin kysymys tai `null`. Sivu renderöi tämän. */
	avoin(): { id: number; kysymys: string; vaihtoehdot?: string[] } | null;
	/** Ihmisen vastaus. `false` = ei ollut avointa kysymystä tällä id:llä (esim. vanhentunut lomake). */
	vastaa(id: number, teksti: string): boolean;
} {
	let seuraavaId = 1;
	let avoinKysymys:
		| { id: number; pyynto: KysymysPyynto; ratkaise: (v: Vastaus) => void }
		| null = null;

	return {
		nimi: 'sivu',
		avoin() {
			return avoinKysymys
				? {
						id: avoinKysymys.id,
						kysymys: avoinKysymys.pyynto.kysymys,
						vaihtoehdot: avoinKysymys.pyynto.vaihtoehdot,
					}
				: null;
		},
		vastaa(id, teksti) {
			if (!avoinKysymys || avoinKysymys.id !== id) return false;
			const { ratkaise } = avoinKysymys;
			avoinKysymys = null;
			const siisti = teksti.trim();
			// Tyhjä vastaus on **ei-vastaus**, ei tyhjä merkkijono mallille: §V10 kieltää arvauksen,
			// ja tyhjä teksti vastauksena näyttäisi malliin päin vastatulta.
			ratkaise(siisti === '' ? { vastattiin: false, syy: 'tyhja' } : { vastattiin: true, vastaus: siisti });
			return true;
		},
		kysy(pyynto, signal) {
			if (avoinKysymys) {
				return Promise.resolve<Vastaus>({ vastattiin: false, syy: 'ei-kanavaa' });
			}
			return new Promise<Vastaus>((resolve) => {
				const id = seuraavaId++;
				const kesto = pyynto.aikakatkaisuMs ?? oletusAikakatkaisu();
				const kello = setTimeout(() => {
					if (avoinKysymys?.id === id) avoinKysymys = null;
					resolve({ vastattiin: false, syy: 'aikakatkaisu' });
				}, kesto);
				const ratkaise = (v: Vastaus) => {
					clearTimeout(kello);
					resolve(v);
				};
				// Peruttu ajo: kysymys katoaa sivulta eikä jää roikkumaan vastausta odottamaan.
				// `AbortSignal.any` samasta syystä kuin CLI-kanavassa: jo abortoitu signaali ei
				// laukaise `addEventListener`ia (§R39).
				if (signal) {
					AbortSignal.any([signal]).addEventListener('abort', () => {
						if (avoinKysymys?.id === id) {
							avoinKysymys = null;
							ratkaise({ vastattiin: false, syy: 'tyhja' });
						}
					});
				}
				avoinKysymys = { id, pyynto, ratkaise };
			});
		},
	};
}
