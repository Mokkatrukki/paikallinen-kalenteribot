'use agent';
// T12:n hyväksymistestiagentti: mounttaa `kysy_ihmiselta`-toolin ja todistaa live-ajossa
// että Gemma valitsee sen epävarmassa tilanteessa ja lukee vastauksen samassa ajossa.
//
// Tool on olemassa vasta kun agentti mounttaa sen ja live-ajo näyttää mallin kutsuvan sitä
// (kalenteri-fluetools: "tool jota yksikään agentti ei mounttaa on funktio seremonialla").
// T13 rakentaa tämän päälle monivaiheisen version jossa vastaus myös tallennetaan.
import { useModel, useTool } from '@flue/runtime';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MALLI } from '../provider.ts';
import { kysyIhmiselta } from '../tools/kysy.ts';

const ROOLIT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'roles');

export function rakennaPrompt(): string {
	return readFileSync(join(ROOLIT, 'kysyja.md'), 'utf8');
}

export function Kysyja() {
	useModel(MALLI);
	useTool(kysyIhmiselta);
	return rakennaPrompt();
}
