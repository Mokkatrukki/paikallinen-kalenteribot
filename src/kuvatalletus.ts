// T61: chattiin ladatun kuvan tallennus levylle.
//
// **Miksi levylle eikä kantaan.** Ajo on jonossa, ei pyynnössä (§V22): kun selain saa vastauksen,
// työn pitää olla jo sellaisessa tilassa että se ajetaan vaikka prosessi käynnistyisi uudelleen.
// Kanta kantaa viitteen (`ajot.kuva_polku`, migraatio 009), tavut ovat levyllä — §V48 kieltää
// tavut kannasta, ja base64-möykky tekisi `ajot`ista lukukelvottoman.
//
// **Miksi sha256 tiedostonimenä.** Sama juliste ladattuna kahdesti on samat tavut ja siis sama
// tiedosto: nimi on sisällön tiiviste, joten uudelleenlataus ei kasvata hakemistoa eikä tuota
// kahta polkua samalle kuvalle. Puhelimen antama tiedostonimi (`IMG_0042.jpg`, joskus
// `image.jpg` joka kerta) ei ole tunniste eikä kelpaa poluksi — se on ihmisen näkemä etiketti.
//
// Hakemisto on `.gitignore`ssa (§T51, §V41): kuva ei poistu koneelta (§V38) eikä päädy julkiseen
// repoon.
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { KUVATYYPIT } from './kuva.ts';
import type { Kuvaviite } from './ajot.ts';

/** Repojuuri: tämä tiedosto on `src/`:ssä. Polut kantaan kirjoitetaan tähän nähden. */
const JUURI = resolve(import.meta.dirname, '..');

/** Talletushakemisto. Env vain testejä varten — tuotannossa se on repojuuren `kuvat/`. */
export function kuvaHakemisto(): string {
	return process.env.KALENTERI_KUVAT_DIR ?? join(JUURI, 'kuvat');
}

export class TuntematonKuvatyyppi extends Error {}

/**
 * Päättelee päätteen ensin tiedostonimestä, sitten selaimen ilmoittamasta mime-tyypistä.
 * Kumpikin voi puuttua tai valehdella, mutta ne valehtelevat eri suuntiin: puhelin lähettää
 * joskus nimen ilman päätettä ja joskus `application/octet-stream`in oikealla nimellä.
 */
function paate(tiedostonimi: string, mimeType: string): string {
	const nimesta = extname(tiedostonimi).toLowerCase();
	if (KUVATYYPIT[nimesta]) return nimesta;
	const mimesta = Object.entries(KUVATYYPIT).find(([, m]) => m === mimeType.toLowerCase().split(';')[0]?.trim());
	if (mimesta) return mimesta[0];
	throw new TuntematonKuvatyyppi(`tuntematon kuvatyyppi: ${nimesta || mimeType || tiedostonimi}`);
}

/**
 * Tavut levylle, viite kantaa varten. Palautettu `polku` on **repojuureen suhteellinen** — kanta
 * ei kanna kotihakemistopolkua eikä työhakemiston siirto orvoksi jonossa odottavia ajoja.
 *
 * Heittää `TuntematonKuvatyyppi`n jos tyyppiä ei tunnisteta. Se on tarkoituksellisesti **ennen**
 * kirjoitusta: hakemistoon ei jätetä tiedostoa jota `lueKuva` ei osaisi lukea.
 */
export function talletaKuva(tavut: Buffer, tiedostonimi: string, mimeType = ''): Kuvaviite {
	const pate = paate(tiedostonimi, mimeType);
	const sha256 = createHash('sha256').update(tavut).digest('hex');
	const hakemisto = kuvaHakemisto();
	mkdirSync(hakemisto, { recursive: true });
	const kohde = join(hakemisto, `${sha256}${pate}`);
	// Sama sisältö ylikirjoittaa itsensä samoilla tavuilla: idempotentti, ei erikoistapausta.
	writeFileSync(kohde, tavut);
	return { polku: suhteellinen(kohde), sha256, tavuja: tavut.byteLength };
}

/** Polku levyllä kannan viitteestä. Käänteinen `talletaKuva`n palauttamalle polulle. */
export function kuvanPolku(viite: Pick<Kuvaviite, 'polku'>): string {
	return resolve(JUURI, viite.polku);
}

function suhteellinen(polku: string): string {
	const juuri = `${JUURI}/`;
	return polku.startsWith(juuri) ? polku.slice(juuri.length) : polku;
}

/**
 * Ihmiselle näytettävä rivi kuva-ajosta (`ajot.teksti`). Sama teksti päätyy kolmeen paikkaan —
 * `ajot`iin, ensimmäiseksi `keskustelu`-riviksi ja jonoriville — koska `luoAjo` kirjoittaa sen
 * kerran. **Ei koskaan base64:ää** (§V48): tiedostonimi ja lyhennetty tiiviste riittävät
 * kertomaan *mikä* kuva ajetaan.
 */
export function kuvaRivi(tiedostonimi: string, sha256: string): string {
	return `Kuva: ${tiedostonimi} (${sha256.slice(0, 8)}…)`;
}
