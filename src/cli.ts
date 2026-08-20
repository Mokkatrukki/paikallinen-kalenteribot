// V1:n ainoa sisääntulo (T7): `npm run lisaa "neuvola 9.9 klo 8.15-9.15"`.
//
// CLI ei tulkitse viestiä eikä päätä työjärjestystä — se **herättää silmukka-agentin** (T13) ja
// tarjoilee sille datan. Kaikki päätökset (kuka, milloin, uusi vai siirto, pitääkö kysyä) tekee
// malli tooleilla. Vanha `kasitteleViesti`-putki poistettiin samassa taskissa: kaksi sisääntuloa
// samalle syötteelle olisi tarkoittanut kahta eri käytöstä (§B17).
//
// **CLI on kanava-adapteri, ei erikoistapaus.** Kysymys menee `src/kanava.ts`:n CLI-kanavalle ja
// vastaus palaa samaan ajoon; V4:ssä sama ajo Telegramin kanavalla käyttäytyy samoin, eikä
// agentti tai tooli muutu. Vastaamatta jättäminen on kelvollinen lopputulos (§V10).
//
// `--dry` ei ole "älä kutsu mallia" vaan **älä jätä jälkiä kalenteriin**: ajo tehdään kannan
// hetkellistä kopiota vasten (`VACUUM INTO`), joten malli näkee saman datan ja toolit vastaavat
// totuudenmukaisesti `ok:true` — mutta prod-kanta ei muutu. Auditointi (§C8) ja syöterivi menevät
// silti oikeaan kantaan: kutsu todella tapahtui, ja "mitä Gemma teki" ei saa kadota siitä että
// ajo oli kuivaharjoittelu.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Silmukka } from './agents/silmukka.ts';
import { kutsuAgentti } from './gemma.ts';
import { asetaKanava, type Kanava } from './kanava.ts';
import { avaaKanta } from './kanta.ts';
import { debug, varoitus } from './loki.ts';
import { asetaKanta } from './konteksti.ts';
import { haePerhe } from './perhe.ts';
import { rakennaViesti } from './putki.ts';
import { haeLahitapahtumat, tapahtumatTekstina } from './tapahtumat.ts';

type Kanta = ReturnType<typeof avaaKanta>;

export type AjoTulos = {
	ok: boolean;
	/** Mallin loppuselostus. Ei lopputulos vaan seloste — lopputulos on kannassa. */
	teksti: string;
	kutsuId: number;
	kestoMs: number;
	syoteId: number;
	kirjoita: boolean;
	/** Mitä toolit tekivät. Tyhjä lista on kelvollinen tulos (§V10), ei virhe. */
	luodut: TapahtumaRivi[];
	siirretyt: (TapahtumaRivi & { edellinenAlku: string })[];
	perhetieto: { nimi: string; laji: string; arvo: string; lahde: string }[];
};

type TapahtumaRivi = { id: number; otsikko: string; alku: string; loppu: string | null };

type Tila = Map<number, { alku: string; otsikko: string; loppu: string | null }>;

function tapahtumaTila(db: Kanta): Tila {
	const rivit = db.prepare('SELECT id, otsikko, alku, loppu FROM tapahtumat').all() as TapahtumaRivi[];
	return new Map(rivit.map((r) => [r.id, { alku: r.alku, otsikko: r.otsikko, loppu: r.loppu }]));
}

/**
 * Mitä ajossa tapahtui — luettuna kannasta, ei mallin selostuksesta. Malli voi kertoa luoneensa
 * tapahtuman jonka portti hylkäsi; ainoa totuus on rivi kannassa.
 */
function muutokset(ennen: Tila, db: Kanta): Pick<AjoTulos, 'luodut' | 'siirretyt'> {
	const rivit = db.prepare('SELECT id, otsikko, alku, loppu FROM tapahtumat ORDER BY id').all() as TapahtumaRivi[];
	const luodut: TapahtumaRivi[] = [];
	const siirretyt: (TapahtumaRivi & { edellinenAlku: string })[] = [];
	for (const r of rivit) {
		const vanha = ennen.get(r.id);
		if (!vanha) luodut.push(r);
		else if (vanha.alku !== r.alku) siirretyt.push({ ...r, edellinenAlku: vanha.alku });
	}
	return { luodut, siirretyt };
}

export type AjoOptiot = {
	teksti: string;
	/** Viestin saapumisaika — suhteellisten ilmausten viite. Oletus: nyt. */
	saapui?: string | Date;
	/** `false` = kuivaharjoittelu: malli ajetaan, kalenteri ei muutu. */
	kirjoita?: boolean;
	lahde?: string;
	/** Testien ja V4:n adapterin injektiokohta. Oletus: `src/kanava.ts`:n ympäristövalinta. */
	kanava?: Kanava;
	/** Valmis kanta (testit). Oletus: `KALENTERI_DB_PATH` tai `data/kalenteri.db`. */
	db?: Kanta;
	/** `false` = kutsuja on jo käynnistänyt Flue-runtimen (evalajurit). */
	kaynnistaFlue?: boolean;
};

/**
 * Yksi viesti silmukka-agentin läpi. Palauttaa sen mitä kannassa muuttui.
 *
 * Ei heitä mallin epäonnistumisesta: kysymys ilman vastausta ja kaatunut kutsu ovat molemmat
 * lopputuloksia, joista kerrotaan ihmiselle — ei poikkeuksia joista pitäisi toipua.
 */
export async function ajaViesti(optiot: AjoOptiot): Promise<AjoTulos> {
	const kirjoita = optiot.kirjoita ?? true;
	const saapui = optiot.saapui ? new Date(optiot.saapui) : new Date();
	const omaKanta = optiot.db === undefined;
	const paaKanta = optiot.db ?? avaaKanta();

	// Syöterivi menee aina oikeaan kantaan: se on kirjaus siitä että viesti tuli, ei
	// kalenterimuutos. Ilman sitä auditointirivi jää irralleen viestistään (§C8).
	const syoteId = Number(
		paaKanta
			.prepare('INSERT INTO syotteet (teksti, lahde, saapunut_at) VALUES (?, ?, ?)')
			.run(optiot.teksti, optiot.lahde ?? 'cli', saapui.toISOString().slice(0, 19).replace('T', ' '))
			.lastInsertRowid,
	);

	let hiekkalaatikko: string | null = null;
	let tyoKanta = paaKanta;
	if (!kirjoita) {
		hiekkalaatikko = mkdtempSync(join(tmpdir(), 'kalenteri-dry-'));
		const kopio = join(hiekkalaatikko, 'kopio.db');
		// `VACUUM INTO` on SQLiten oma johdonmukainen kopio — tiedostotason kopiointi voisi ottaa
		// WAL:n keskeltä puolikkaan transaktion.
		paaKanta.exec(`VACUUM INTO '${kopio.replace(/'/g, "''")}'`);
		tyoKanta = avaaKanta(kopio);
	}

	asetaKanta(tyoKanta);
	if (optiot.kanava) asetaKanava(optiot.kanava);

	const ennen = tapahtumaTila(tyoKanta);
	const perheEnnen = new Set(
		(
			tyoKanta.prepare('SELECT henkilo_id, laji, arvo FROM henkilo_piirteet').all() as {
				henkilo_id: number;
				laji: string;
				arvo: string;
			}[]
		).map((p) => `${p.henkilo_id}|${p.laji}|${p.arvo}`),
	);

	// `debug` eikä `info`: sivun ajot kirjaa jo jono (`src/ajojono.ts`) ajon elinkaarena, ja
	// kaksi info-riviä samasta ajosta tekisi lokista kaksinkertaisen ilman lisätietoa. Tämä rivi
	// on se joka kattaa **CLI-ajon**, jolla ei ole jonoa ollenkaan.
	const alkoiMs = Date.now();
	debug(paaKanta, 'ajo', 'Ajo alkoi', {
		data: { syoteId, lahde: optiot.lahde ?? 'cli', kirjoita, teksti: optiot.teksti },
	});

	const flue = optiot.kaynnistaFlue === false ? null : await kaynnista();
	try {
		const vastaus = await kutsuAgentti({
			agentti: Silmukka,
			rooli: 'silmukka',
			viesti: rakennaViesti(
				haePerhe(tyoKanta).henkilot,
				tapahtumatTekstina(haeLahitapahtumat(tyoKanta, { viite: saapui })),
				optiot.teksti,
				saapui.toISOString().slice(0, 10),
			),
			db: paaKanta,
			syoteId,
		});

		const perhetieto = (
			tyoKanta
				.prepare(
					`SELECT h.nimi AS nimi, p.henkilo_id AS henkilo_id, p.laji AS laji, p.arvo AS arvo, p.lahde AS lahde
					 FROM henkilo_piirteet p JOIN henkilot h ON h.id = p.henkilo_id`,
				)
				.all() as { nimi: string; henkilo_id: number; laji: string; arvo: string; lahde: string }[]
		)
			.filter((p) => !perheEnnen.has(`${p.henkilo_id}|${p.laji}|${p.arvo}`))
			.map(({ nimi, laji, arvo, lahde }) => ({ nimi, laji, arvo, lahde }));

		debug(paaKanta, 'ajo', 'Ajo päättyi', {
			data: {
				syoteId,
				kutsuId: vastaus.kutsuId,
				ok: vastaus.ok,
				kestoMs: Date.now() - alkoiMs,
				mallinKestoMs: vastaus.kestoMs,
			},
		});

		return {
			ok: vastaus.ok,
			teksti: vastaus.teksti,
			kutsuId: vastaus.kutsuId,
			kestoMs: vastaus.kestoMs,
			syoteId,
			kirjoita,
			perhetieto,
			...muutokset(ennen, tyoKanta),
		};
	} catch (e) {
		// Heitto jatkaa matkaansa (jono kirjaa sen `kaatui`-tilaksi), mutta CLI-ajolla ei ole
		// jonoa: ilman tätä riviä komentoriviltä kaatunut ajo jäisi kokonaan lokin ulkopuolelle.
		varoitus(paaKanta, 'ajo', `Ajo kaatui: ${e instanceof Error ? e.message : String(e)}`, {
			data: { syoteId, kestoMs: Date.now() - alkoiMs, stack: e instanceof Error ? e.stack : undefined },
		});
		throw e;
	} finally {
		await flue?.stop?.();
		asetaKanta(null);
		if (tyoKanta !== paaKanta) tyoKanta.close();
		if (hiekkalaatikko) rmSync(hiekkalaatikko, { recursive: true, force: true });
		if (omaKanta) paaKanta.close();
	}
}

/** Flue-runtimen käynnistys. Erillään jotta testit voivat ajaa stubilla ilman runtimea. */
async function kaynnista() {
	const { start } = await import('@flue/runtime/node');
	return await start({ agents: [Silmukka] });
}

// ─────────────────────────────── Komentorivi ───────────────────────────────

export type Argumentit = { teksti: string; kirjoita: boolean; saapui?: string; json: boolean };

/** `--dry` ja `--saapui` erikseen tekstistä. Tuntematon `--lippu` on virhe, ei osa viestiä. */
export function jasennaArgumentit(argv: string[]): Argumentit {
	const sanat: string[] = [];
	let kirjoita = true;
	let json = false;
	let saapui: string | undefined;
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--dry') kirjoita = false;
		else if (a === '--json') json = true;
		else if (a === '--saapui') saapui = argv[++i];
		else if (a.startsWith('--')) throw new Error(`Tuntematon valitsin: ${a}`);
		else sanat.push(a);
	}
	return { teksti: sanat.join(' ').trim(), kirjoita, saapui, json };
}

function tulosta(t: AjoTulos): void {
	const etuliite = t.kirjoita ? '' : '[dry] ';
	for (const r of t.luodut) {
		console.log(`${etuliite}✓ luotu #${r.id}: ${r.otsikko} — ${r.alku}${r.loppu ? ` – ${r.loppu}` : ''}`);
	}
	for (const r of t.siirretyt) {
		console.log(`${etuliite}✓ siirretty #${r.id}: ${r.otsikko} — ${r.edellinenAlku} → ${r.alku}`);
	}
	for (const p of t.perhetieto) {
		console.log(`${etuliite}✎ perhetieto: ${p.nimi} ${p.laji}=${p.arvo} (${p.lahde})`);
	}
	if (t.luodut.length === 0 && t.siirretyt.length === 0) {
		// Tyhjä lopputulos EI ole virhe: se on oikea vastaus silloin kun asia jäi auki (§V10).
		console.log(`${etuliite}— kalenteriin ei kirjattu mitään`);
	}
	if (t.teksti.trim()) console.log(`\n${t.teksti.trim()}`);
	if (!t.ok) console.error('\n⚠ Gemma-kutsu ei onnistunut — ks. gemma_kutsut-taulu.');
}

export async function main(argv: string[]): Promise<number> {
	let args: Argumentit;
	try {
		args = jasennaArgumentit(argv);
	} catch (e) {
		// V23-poikkeus: tämä on argumenttien jäsennys **ennen kantaa** — virheen lukija seisoo
		// terminaalissa ja näkee sen heti. Kannan avaaminen pelkkää kirjoitusvirhettä varten
		// olisi enemmän kuin mitä havainto on arvoinen.
		console.error((e as Error).message);
		return 2;
	}
	if (!args.teksti) {
		console.error('Käyttö: npm run lisaa "viesti" [--dry] [--saapui 2026-09-01] [--json]');
		return 2;
	}

	const tulos = await ajaViesti({ teksti: args.teksti, saapui: args.saapui, kirjoita: args.kirjoita });
	if (args.json) console.log(JSON.stringify(tulos, null, 2));
	else tulosta(tulos);
	// Epäonnistunut kutsu on virhe ajossa; vastaamatta jäänyt kysymys ei ole.
	return tulos.ok ? 0 : 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
	process.exitCode = await main(process.argv.slice(2));
}
