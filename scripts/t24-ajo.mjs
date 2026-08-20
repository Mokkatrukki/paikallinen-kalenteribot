/**
 * T24: tuotujen tapahtumien henkilölinkitys mallilla — **mitataan ensin, kirjoitetaan vasta sitten**.
 *
 *   node --experimental-strip-types scripts/t24-ajo.mjs            # vain mittaus, ei kirjoituksia
 *   node --experimental-strip-types scripts/t24-ajo.mjs --kirjoita # kirjaa tulokset kantaan
 *
 * Mittari on **vertailukohta, ei gold** (§R13): vanhan botin oma henkilölinkitys oli heikko
 * (yksi lapsi sai 18 linkkiä, yksi ei yhtään — 33/54 tapahtumaa ilman ketään). Siksi vertailu
 * raportoidaan kahdessa osassa:
 *
 *   A) rivit joilla vanhalla oli henkilö → oikein / vaara / puuttuu
 *   B) rivit joilla vanhalla ei ollut → vain jakauma, ei oikeellisuusväitettä
 *
 * Ja koska otsikko usein sisältää nimen (§R67), kumpikin osa jaetaan vielä sen mukaan onko
 * nimi otsikossa: se erottaa merkkijonoosuman päättelystä.
 */
import { readFileSync } from 'node:fs';

const kirjoita = process.argv.includes('--kirjoita');
const VANHA = process.env.VANHA_DB_PATH;

const { avaaKanta } = await import('../src/kanta.ts');
const { haePerhe } = await import('../src/perhe.ts');
const { start } = await import('@flue/runtime/node');
const { TunnistaHenkiloTapahtumasta } = await import('../src/agents/tunnista-henkilo-tapahtumasta.ts');
// §V2: mittausajokin kulkee kutsukerroksen läpi → auditoituu ja saa WoL-toipumisen.
const { kutsuGemma, TunnistusSkeema } = await import('../src/gemma.ts');

const db = avaaKanta();
const perhe = haePerhe(db).henkilot;
if (perhe.length === 0) throw new Error('Kannassa ei ole perhettä — aja `npm run kylva` ensin.');
const nimet = new Set(perhe.map((h) => h.nimi));

const rivit = db
	.prepare(
		`SELECT t.id, t.otsikko, t.alku, t.laji, s.ulkoinen_id
		   FROM tapahtumat t
		   JOIN kalenteri_synkka s ON s.tapahtuma_id = t.id
		  WHERE t.lahde = 'tuonti-gcal'
		  ORDER BY t.alku`,
	)
	.all();

/** Vanhan botin linkit vertailukohdaksi. Luetaan kertaluontoisesti, ei ajon aikana (§C3). */
const vanhanLinkit = new Map();
if (VANHA) {
	const { DatabaseSync } = await import('node:sqlite');
	const b = new DatabaseSync(VANHA, { readOnly: true });
	for (const r of b
		.prepare(
			`SELECT e.calendar_event_id gid, group_concat(p.name) nimet
			   FROM events e JOIN event_persons ep ON ep.event_id = e.id
			   JOIN persons p ON p.id = ep.person_id
			  WHERE e.calendar_event_id IS NOT NULL GROUP BY e.calendar_event_id`,
		)
		.all()) {
		vanhanLinkit.set(r.gid, [...new Set(String(r.nimet).split(','))].sort());
	}
	b.close();
}

const VIIKONPAIVAT = ['sunnuntai', 'maanantai', 'tiistai', 'keskiviikko', 'torstai', 'perjantai', 'lauantai'];

function syote(r) {
	const pvm = r.alku.slice(0, 10);
	const paiva = VIIKONPAIVAT[new Date(`${pvm}T12:00:00Z`).getUTCDay()];
	const kello = r.alku.includes('T') ? ` klo ${r.alku.slice(11)}` : ' (koko päivä)';
	return `Otsikko: ${r.otsikko}\nAjankohta: ${paiva} ${pvm}${kello}`;
}

/** Onko jonkun perheenjäsenen nimi otsikossa sellaisenaan? Erottaa osuman päättelystä. */
function nimiOtsikossa(otsikko) {
	const iso = otsikko.toLowerCase();
	return [...nimet].some((n) => iso.includes(n.toLowerCase()));
}

function luokittele(odotettu, saatu) {
	if (!odotettu) return null; // ei vertailukohtaa
	const o = [...odotettu].sort();
	const s = [...(saatu ?? [])].sort();
	if (o.length === s.length && o.every((n, i) => n === s[i])) return 'oikein';
	if (s.length === 0) return 'puuttuu';
	// Osajoukko lasketaan omakseen: vanha linkitti usein vain yhden vaikka rivi koski useaa.
	if (o.every((n) => s.includes(n))) return 'laajempi';
	return 'vaara';
}

const flue = await start({ agents: [TunnistaHenkiloTapahtumasta] });
const tulokset = [];
const alkoi = Date.now();

try {
	for (const r of rivit) {
		const kello = Date.now();
		const tulos = await kutsuGemma({
			agentti: TunnistaHenkiloTapahtumasta,
			rooli: 'tunnista-henkilo-tapahtumasta',
			viesti: syote(r),
			skeema: TunnistusSkeema,
			db,
			id: `t24-${r.id}`,
			yritykset: 1,
		});
		const data = tulos.ok ? tulos.data : null;
		// Skeema sallii nimen jota perheessä ei ole — se on mallin virhe eikä saa päätyä kantaan.
		const tuntemattomat = (data?.henkilot ?? []).filter((n) => !nimet.has(n));
		const saatu = data ? data.henkilot.filter((n) => nimet.has(n)) : null;
		const odotettu = vanhanLinkit.get(r.ulkoinen_id) ?? null;

		tulokset.push({
			id: r.id,
			otsikko: r.otsikko,
			alku: r.alku,
			nimi_otsikossa: nimiOtsikossa(r.otsikko),
			vanha: odotettu,
			saatu,
			status: data?.status ?? null,
			tuntemattomat: tuntemattomat.length ? tuntemattomat : undefined,
			luokka: data === null ? 'ei-jasentynyt' : luokittele(odotettu, saatu),
			kesto_ms: Date.now() - kello,
		});
	}

	if (kirjoita) {
		// Kirjoitus vasta mittauksen jälkeen ja vain tunnetuille nimille. `unclear` ei kirjoita
		// mitään: henkilötön rivi on kelvollinen lopputulos (§V10), arvattu henkilö ei.
		const linkita = db.prepare(
			'INSERT INTO tapahtuma_henkilot (tapahtuma_id, henkilo_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
		);
		const idt = new Map(perhe.map((h) => [h.nimi, h.id]));
		let linkkeja = 0;
		db.exec('BEGIN');
		try {
			for (const t of tulokset) {
				for (const nimi of t.saatu ?? []) {
					linkita.run(t.id, idt.get(nimi));
					linkkeja++;
				}
			}
			db.exec('COMMIT');
		} catch (e) {
			db.exec('ROLLBACK');
			throw e;
		}
		console.error(`kirjoitettu ${linkkeja} henkilölinkkiä`);
	}
} finally {
	await flue.stop();
	db.close();
}

function jakauma(joukko, avain) {
	const ulos = {};
	for (const t of joukko) ulos[t[avain] ?? 'null'] = (ulos[t[avain] ?? 'null'] ?? 0) + 1;
	return ulos;
}

const vertailtavat = tulokset.filter((t) => t.vanha);
const eiVertailua = tulokset.filter((t) => !t.vanha);

process.stdout.write(
	JSON.stringify(
		{
			ajettu: new Date().toISOString(),
			kirjoitettu: kirjoita,
			tapauksia: tulokset.length,
			kesto_s: Math.round((Date.now() - alkoi) / 1000),
			mediaani_ms: tulokset.map((t) => t.kesto_ms).sort((a, b) => a - b)[Math.floor(tulokset.length / 2)],
			A_vanhalla_henkilo: {
				n: vertailtavat.length,
				luokat: jakauma(vertailtavat, 'luokka'),
				nimi_otsikossa: jakauma(
					vertailtavat.filter((t) => t.nimi_otsikossa),
					'luokka',
				),
				ei_nimea_otsikossa: jakauma(
					vertailtavat.filter((t) => !t.nimi_otsikossa),
					'luokka',
				),
			},
			B_ei_vertailukohtaa: {
				n: eiVertailua.length,
				status: jakauma(eiVertailua, 'status'),
				nimi_otsikossa_ja_tunnistettu: eiVertailua.filter((t) => t.nimi_otsikossa && t.saatu?.length).length,
				ei_nimea_mutta_tunnistettu: eiVertailua.filter((t) => !t.nimi_otsikossa && t.saatu?.length).length,
			},
			tuntemattomia_nimia: tulokset.filter((t) => t.tuntemattomat).length,
			rivit: tulokset,
		},
		null,
		2,
	),
);
