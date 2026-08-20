'use agent';
// T13 (porras A6): agentti joka sulkee silmukan itse — havaitsee ettei tiedä, kysyy, tallentaa
// vastauksen ja jatkaa tapahtuman luontiin. **Koodi ei määrää järjestystä**: se antaa toolit ja
// datan, malli päättää mitä tekee milloin.
//
// Ero `tunnista-tapahtuma`-agenttiin: se on yksi rakenteinen kutsu jonka jälkeen ajo päättyy
// (A1/A5, `src/putki.ts`). Tämä on monivaiheinen ajo, jossa ihmisen vastaus palaa takaisin
// samaan ajoon ja päätyy kantaan asti.
//
// Ei `usePersistentState`ä eikä subagentteja: pysyvyys tulee kannasta. Perhe renderöidään
// systempromptiin joka ajolla uudestaan, joten edellisen ajon tallentama piirre on mukana
// seuraavassa ilman erillistä state-mekanismia. Koneistoa lisätään vasta jos mittaus näyttää
// tarpeen (`docs/gemma-opit.md`).
import { useModel, useTool } from '@flue/runtime';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MALLI } from '../provider.ts';
import { onVastattuKysymys } from '../konteksti.ts';
import { kysyIhmiselta } from '../tools/kysy.ts';
import { perheLisaaNimimuoto, perheLisaaPiirre } from '../tools/perhe.ts';
import {
	luoTapahtuma,
	luoToistuvaTapahtuma,
	peruYksiKerta,
	siirraTapahtumaa,
	siirraYksiKerta,
} from '../tools/tapahtuma.ts';

const ROOLIT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'roles');

export function rakennaPrompt(): string {
	return readFileSync(join(ROOLIT, 'silmukka.md'), 'utf8');
}

export function Silmukka() {
	useModel(MALLI);
	useTool(kysyIhmiselta);
	useTool(perheLisaaPiirre);
	// **Ehdollinen mount, ei uusi sääntö.** `perhe_lisaa_nimimuoto` saa kirjoittaa vain vastatun
	// kysymyksen jälkeen — se ehto on ollut toolin sisällä, ja mitattiin (Oppi 37) että toolin
	// vastaus ei pysäytä mallia joka on jo päättänyt: 101 hylättyä kutsua, ajo silti aikarajaan.
	// Sama ehto toolin **olemassaolossa** on Oppi 37:n listasta se ainoa keino jota ei ollut
	// kokeiltu: "An unmounted tool cannot be called at all" (Flue `reference/agent-hooks-api`).
	// Mount tarkistetaan vuororajalla, joten tooli ilmestyy heti kun ihminen on vastannut.
	if (onVastattuKysymys()) useTool(perheLisaaNimimuoto);
	useTool(luoTapahtuma);
	useTool(luoToistuvaTapahtuma);
	useTool(siirraTapahtumaa);
	useTool(siirraYksiKerta);
	useTool(peruYksiKerta);
	return rakennaPrompt();
}
