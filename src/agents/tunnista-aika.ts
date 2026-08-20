'use agent';
// A4:n mittausagentti: pystyykö malli itse siihen ajan päättelyyn jonka `src/aika.ts` tekee
// koodilla? Agentti on olemassa vertailua varten (`scripts/aika-vertailu.mjs`) — sen tulos
// ratkaisee jääkö koodinormalisointi putkeen vai siirtyykö vastuu mallille (VISION A4).
//
// Prompti asuu `roles/tunnista-aika.md`:ssä (§C7). Tämä moduuli vain täyttää siihen sen mitä
// malli ei voi tietää: kuluva päivä (§R5 — vuodeton päiväys hajosi kun promptissa ei ollut
// tätä päivää).
import { useModel } from '@flue/runtime';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MALLI } from '../provider.ts';

const ROOLIT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'roles');

const VIIKONPAIVAT = [
	'sunnuntai',
	'maanantai',
	'tiistai',
	'keskiviikko',
	'torstai',
	'perjantai',
	'lauantai',
];

/** ISO-viikkonumero. Kalenterifakta, ei päättelyä — malli ei voi laskea tätä syötteestä. */
export function isoViikko(d: Date): number {
	const kohde = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
	const paiva = kohde.getUTCDay() || 7;
	kohde.setUTCDate(kohde.getUTCDate() + 4 - paiva);
	const vuodenAlku = new Date(Date.UTC(kohde.getUTCFullYear(), 0, 1));
	return Math.ceil(((kohde.getTime() - vuodenAlku.getTime()) / 86_400_000 + 1) / 7);
}

/**
 * Viitepäivä tulee ympäristöstä (`KALENTERI_TANAAN`), ei kellosta: sama viesti pitää
 * normalisoitua samoin riippumatta siitä milloin eval ajetaan.
 */
export function rakennaPrompt(tanaan: Date = uusiViite()): string {
	const p = (n: number) => String(n).padStart(2, '0');
	const iso = `${tanaan.getFullYear()}-${p(tanaan.getMonth() + 1)}-${p(tanaan.getDate())}`;
	return readFileSync(join(ROOLIT, 'tunnista-aika.md'), 'utf8')
		.replace('{{TANAAN}}', iso)
		.replace('{{VIIKONPAIVA}}', VIIKONPAIVAT[tanaan.getDay()])
		.replace('{{VIIKKO}}', String(isoViikko(tanaan)));
}

function uusiViite(): Date {
	const env = process.env.KALENTERI_TANAAN;
	return env ? new Date(`${env}T12:00:00`) : new Date();
}

export function TunnistaAika() {
	useModel(MALLI);
	return rakennaPrompt();
}
