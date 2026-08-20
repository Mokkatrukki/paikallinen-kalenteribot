'use agent';
// T11:n hyväksymistestiagentti: mounttaa perhetiedon kirjoitustoolit ja todistaa live-ajossa
// että Gemma valitsee oikean toolin (piirre vs. nimimuoto) ja antaa järkevät argumentit.
//
// Tool jota yksikään agentti ei mounttaa ei ole tool, se on funktio seremonialla — siksi tämä
// on olemassa erikseen T13:n varsinaista silmukka-agenttia odotellessa.
import { useModel, useTool } from '@flue/runtime';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MALLI } from '../provider.ts';
import { perheLisaaNimimuoto, perheLisaaPiirre } from '../tools/perhe.ts';

const ROOLIT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'roles');

export function rakennaPrompt(): string {
	return readFileSync(join(ROOLIT, 'muistaja.md'), 'utf8');
}

export function Muistaja() {
	useModel(MALLI);
	useTool(perheLisaaPiirre);
	useTool(perheLisaaNimimuoto);
	return rakennaPrompt();
}
