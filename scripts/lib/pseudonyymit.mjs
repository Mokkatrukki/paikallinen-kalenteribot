// Jaettu pseudonymisointi (SPEC V5 §T49, §V33). Yksi toteutus: skrubberi (`skrubbaa.mjs`) ja
// kannasta-repoon kirjoittavat skriptit käyttävät samaa. Kopio olisi kahden totuuden alku.
//
// Kartta luetaan repon ULKOPUOLELTA (`~/.secrets/kalenteri-pseudonyymit.json`), joten tämä
// tiedosto ei sisällä yhtään oikeaa nimeä.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

export const KARTTA_POLKU =
	process.env.PSEUDONYYMIT ?? join(homedir(), '.secrets', 'kalenteri-pseudonyymit.json');

function kuvio(mista, liput) {
	// Kirjaimista koostuva nimi tarvitsee sanarajan, mutta JS:n \b on ASCII eikä tunnista
	// 'Nelliä'-tyyppistä muotoa. Siksi unicode-lookaround.
	return /^[\p{L}]+$/u.test(mista)
		? new RegExp(`(?<![\\p{L}\\p{N}_])${mista}(?![\\p{L}\\p{N}_])`, liput)
		: new RegExp(mista.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), liput);
}

/** Heittää jos karttaa ei ole: sokea skrubbaus on vaarallisempi kuin kaatuva. */
export function lataaKartta(polku = KARTTA_POLKU) {
	if (!existsSync(polku)) {
		throw new Error(
			`Pseudonyymikarttaa ei löydy: ${polku}\nIlman sitä kirjoitus veisi oikeat nimet repoon — kirjoitus estetty (§V33).`
		);
	}
	return JSON.parse(readFileSync(polku, 'utf8'));
}

/** Korvausparit pisin ensin: lyhyempi muoto ei saa syödä pidemmän alkua. */
export function parit(kartta) {
	return (kartta.parit ?? [])
		.slice()
		.sort((a, b) => b[0].length - a[0].length)
		.map(([mista, mihin]) => ({ mista, mihin, kuvio: kuvio(mista, 'gu') }));
}

/** Skrubbaa tekstin. Palauttaa myös osumalaskurit, jotta kutsuja voi raportoida työn. */
export function skrubbaa(teksti, parilista) {
	let ulos = teksti;
	const osumat = new Map();
	for (const { mista, mihin, kuvio: k } of parilista) {
		const n = ulos.match(k);
		if (!n) continue;
		osumat.set(mista, (osumat.get(mista) ?? 0) + n.length);
		ulos = ulos.replace(k, mihin);
	}
	return { teksti: ulos, osumat };
}

/**
 * Jäännöstarkistus: löytyykö tekstistä yhä kartan vartalo? Sama joukko jota julkaisuportti
 * käyttää, joten skrubbauksen jälkeen `julkaisutarkistus.mjs` on vihreä samasta syystä.
 */
export function jaannokset(teksti, kartta) {
	const loydot = [];
	for (const v of kartta.vartalot_skannerille ?? []) {
		if (kuvio(v, 'giu').test(teksti)) loydot.push(v.slice(0, 2) + '…');
	}
	return loydot;
}
