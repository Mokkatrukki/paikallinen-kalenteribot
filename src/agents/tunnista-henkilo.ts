'use agent';
// T3b:n mittausagentti: kenen tapahtuma tämä on?
//
// Kolme promptivarianttia (roles/tunnista-henkilo-{a,b,c}.md) ajetaan samaa gold-joukkoa
// vasten, jotta valinta perustuu mittaukseen eikä makuun. Variantti valitaan
// `GEMMA_ROOLI`-envistä; prompti itse asuu roolitiedostossa (SPEC §C7), ei täällä.
//
// Perhe- ja esimerkkidata tulee kannasta — nimiä ei kirjoiteta prompttiin eikä koodiin
// (VISION §C7).
import { useModel } from '@flue/runtime';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MALLI } from '../provider.ts';
import { avaaKanta } from '../kanta.ts';
import { haePerhe, type Henkilo, type Perhe } from '../perhe.ts';

const ROOLIT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'roles');

export type Variantti = 'a' | 'b' | 'c';

export function variantti(env: NodeJS.ProcessEnv = process.env): Variantti {
	// Oletus B mittauksen perusteella (T3b, docs/mittaukset/t3b.json): 26/28 vs. C:n 25/28
	// ja A:n 23/28. C:n esimerkit lisäsivät sitoutumishalua ja toivat `keksitty`-tapauksen.
	const v = env.GEMMA_ROOLI ?? 'b';
	if (v !== 'a' && v !== 'b' && v !== 'c') throw new Error(`Tuntematon GEMMA_ROOLI: ${v}`);
	return v;
}

/** Variantti A näkee pelkät nimet ja roolit; B ja C näkevät myös piirteet. */
function perheTeksti(perhe: Perhe, v: Variantti): string {
	return perhe.henkilot
		.map((h) => {
			if (v === 'a') return `- ${h.nimi} (${h.rooli})`;
			const piirteet = h.piirteet.map((p) => `${p.laji}: ${p.arvo}`).join(', ');
			return `- ${h.nimi} (${h.rooli})${piirteet ? ` — ${piirteet}` : ''}`;
		})
		.join('\n');
}

/**
 * Esimerkit generoidaan perheestä, ei kirjoiteta prompttiin käsin. Kolme tapausta, jotka
 * vastaavat gold-joukon kolmea vaikeustasoa: suora nimi, jaettu piirre (kaksi vastausta),
 * ja tapaus jossa oikea vastaus on `unclear`.
 */
function esimerkitTeksti(perhe: Perhe): string {
	const rivit: string[] = [];
	const lapsi = perhe.henkilot.find((h) => h.rooli === 'lapsi');
	if (lapsi) {
		rivit.push(
			`Viesti: "${lapsi.nimi} tarvitsee hammaslääkäriin 9.9 klo 8.15"`,
			`Vastaus: {"henkilot": ["${lapsi.nimi}"], "status": "ok"}`,
			'',
		);
	}

	// Jaettu piirre: sama arvo useammalla henkilöllä → vastaus on kaikki, ei yksi.
	const jaettu = jaettuPiirre(perhe.henkilot);
	if (jaettu) {
		const nimet = jaettu.henkilot.map((h) => `"${h.nimi}"`).join(', ');
		rivit.push(
			`Viesti: "${jaettu.arvo} järjestää pihatapahtuman tiistaina klo 8.30"`,
			`Vastaus: {"henkilot": [${nimet}], "status": "ok"}`,
			'',
		);
	}

	rivit.push(
		'Viesti: "Sunnuntaina uimaan 12.00-14.00"',
		'Vastaus: {"henkilot": [], "status": "unclear", "kysymys": "Kenen uintivuoro on kyseessä?"}',
	);
	return rivit.join('\n');
}

function jaettuPiirre(henkilot: Henkilo[]): { arvo: string; henkilot: Henkilo[] } | null {
	const kartta = new Map<string, Henkilo[]>();
	for (const h of henkilot) {
		for (const p of h.piirteet) {
			if (!kartta.has(p.arvo)) kartta.set(p.arvo, []);
			kartta.get(p.arvo)!.push(h);
		}
	}
	for (const [arvo, osuneet] of kartta) if (osuneet.length > 1) return { arvo, henkilot: osuneet };
	return null;
}

export function rakennaPrompt(perhe: Perhe, v: Variantti = variantti()): string {
	const pohja = readFileSync(join(ROOLIT, `tunnista-henkilo-${v}.md`), 'utf8');
	return pohja
		.replace('{{PERHE}}', perheTeksti(perhe, v))
		.replace('{{ESIMERKIT}}', esimerkitTeksti(perhe));
}

export function TunnistaHenkilo() {
	useModel(MALLI);
	const db = avaaKanta();
	try {
		return rakennaPrompt(haePerhe(db));
	} finally {
		db.close();
	}
}
