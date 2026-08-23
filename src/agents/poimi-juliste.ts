'use agent';
// Julisteen poiminta-agentti (SPEC V6, T58): kuva sisään → tapahtumaehdotukset + kysymykset.
//
// Prompti asuu `roles/poimi-juliste.md`:ssä (§C7) eikä sitä muokata täällä — se on T57:n
// mittauksen voittanut muoto, ja sen kaksi mitattua ominaisuutta (puuttuva kenttä `null`:iksi,
// kysymykset johdetaan `null`-kentistä) hajoavat jos prompttia editoi ohimennen.
//
// Tämä moduuli täyttää vain sen mitä malli ei voi kuvasta tietää: kuluva päivä ja viikonpäivä.
// Julisteessa ei aina lue vuotta, ja päivä+viikonpäivä-pari on se tarkistussumma josta vuosi
// ratkeaa (§R145) — ilman tätä päivää malli ei voi tehdä sitä päättelyä lainkaan.
import { useModel, useTool } from '@flue/runtime';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MALLI } from '../provider.ts';
import { kalenteriHaeMuisti } from '../tools/muisti-haku.ts';
import { perheHaeHenkilot } from '../tools/perhe-haku.ts';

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

/**
 * Viitepäivä ympäristöstä (`KALENTERI_TANAAN`), ei kellosta — sama kuin `tunnista-aika`:ssa:
 * mittaus pitää voida toistaa myöhemmin ja saada sama tulos. T57:n luvut on mitattu
 * viitepäivällä 2026-08-21 (perjantai).
 */
/**
 * Roolitiedosto. `KALENTERI_JULISTE_ROOLI` on **mittausvipu** (T68): promptivariantti pitää
 * voida ajaa saman kutsukerroksen läpi kuin tuotanto, tai mittaus mittaisi eri polkua kuin se
 * jota käytetään. Oletus on aina tuotantoprompti — variantti on olemassa vain sen ajon ajan
 * jossa se mitataan, ja voittaja promotoidaan tiedostoksi (sama tapa kuin T57).
 */
function rooliTiedosto(): string {
	return process.env.KALENTERI_JULISTE_ROOLI ?? join(ROOLIT, 'poimi-juliste.md');
}

export function rakennaPrompt(tanaan: Date = uusiViite()): string {
	const p = (n: number) => String(n).padStart(2, '0');
	const iso = `${tanaan.getFullYear()}-${p(tanaan.getMonth() + 1)}-${p(tanaan.getDate())}`;
	return readFileSync(rooliTiedosto(), 'utf8')
		.replace('{{TANAAN}}', iso)
		.replace('{{VIIKONPAIVA}}', VIIKONPAIVAT[tanaan.getDay()]);
}

function uusiViite(): Date {
	const env = process.env.KALENTERI_TANAAN;
	return env ? new Date(`${env}T12:00:00`) : new Date();
}

export function PoimiJuliste() {
	useModel(MALLI);
	// T67 (§B66): ihmisen saate voi nimetä henkilön ("ison lapsen ryhmän juttu"), ja ilman
	// perhetietoa malli ei voi sitoa sitä kehenkään — se ei edes tiedä keitä on olemassa.
	// Tooli eikä promptilohko, koska roolipromptti on T57:n mitattu voittaja (§C7): kyky
	// lisätään koskematta siihen mitä on mitattu. Mountti on ehdoton — saatteeton kuva-ajo
	// ei kutsu sitä koska sillä ei ole syytä, ja se on mallin päätös, ei koodin (§C2).
	useTool(perheHaeHenkilot);
	// T70 (§C4): sama juliste voidaan kuvata kahdesti, ja päällekkäisyys ratkaistaan
	// tapahtuma- ja ehdotusmuistia vasten — ei niputtamalla kuvia samaan kontekstiin.
	// Ehdoton mountti kuten perhehaku: kutsuuko malli sitä on mallin päätös (§C2), ja se on
	// T71:n mittaus. Ehdollinen mountti vaatisi koodilta arvion siitä milloin duplikaatti on
	// mahdollinen — eli juuri sen vertailun jota §C2 kieltää tekemästä koodissa.
	useTool(kalenteriHaeMuisti);
	return rakennaPrompt();
}
