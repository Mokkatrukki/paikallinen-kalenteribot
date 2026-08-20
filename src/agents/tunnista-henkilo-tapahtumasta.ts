'use agent';
// T24: kenen tapahtuma tämä **kalenterirvi** on?
//
// Ero `tunnista-henkilo.ts`:ään on syötteessä: siellä tulkitaan viesti, tässä valmis
// kalenteririvi (otsikko + päivä). Tuonti (T23) kirjoitti 41 riviä ilman henkilöitä, koska
// tuonti ei tulkitse — tulkinta on mallin työ, ja tämä agentti on se työ.
//
// Prompti asuu roolitiedostossa (§C7), perhe renderöidään kannasta (VISION §C7): nimiä ei
// kirjoiteta prompttiin eikä koodiin.
import { useModel } from '@flue/runtime';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MALLI } from '../provider.ts';
import { avaaKanta } from '../kanta.ts';
import { haePerhe, type Perhe } from '../perhe.ts';

const ROOLIT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'roles');

function perheTeksti(perhe: Perhe): string {
	return perhe.henkilot
		.map((h) => {
			const piirteet = h.piirteet.map((p) => `${p.laji}: ${p.arvo}`).join(', ');
			return `- ${h.nimi} (${h.rooli})${piirteet ? ` — ${piirteet}` : ''}`;
		})
		.join('\n');
}

export function rakennaPrompt(perhe: Perhe): string {
	const pohja = readFileSync(join(ROOLIT, 'tunnista-henkilo-tapahtumasta.md'), 'utf8');
	return pohja.replace('{{PERHE}}', perheTeksti(perhe));
}

export function TunnistaHenkiloTapahtumasta() {
	useModel(MALLI);
	const db = avaaKanta();
	try {
		return rakennaPrompt(haePerhe(db));
	} finally {
		db.close();
	}
}
