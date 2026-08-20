'use agent';
import { useModel } from '@flue/runtime';
import { MALLI } from '../provider.ts';

// T0:n savutesti: todistaa että provider-rekisteröinti, malliresoluutio ja
// isomankelin llama.cpp puhuvat keskenään. Ei osa tuotantoputkea.
export function Ping() {
	useModel(MALLI);
	return 'Vastaa käyttäjälle yhdellä sanalla suomeksi. Älä selitä.';
}
