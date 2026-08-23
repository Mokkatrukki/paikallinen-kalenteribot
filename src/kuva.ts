// Kuvan lukeminen liitteeksi. Omana moduulinaan koska `src/gemma.ts` on kutsukerros joka
// **ei lue tiedostoja** (§C7, `tests/gemma.test.ts`): jos se lukisi, promptille syntyisi toinen
// koti ja mitattu variantti voisi erota ajetusta huomaamatta. Sama raja pätee kuvaan — kuvan
// hankkiminen on syötteen asia, kutsuminen on kutsukerroksen.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';

/**
 * Yksi kuvaliite mallille. `data` on base64 — se menee mallille mutta **ei koskaan kantaan**:
 * auditointi näkee vain `tiedostonimi` + `sha256` + koon (`riisuPrompt`). Perustelu: §C8 vaatii
 * kirjaamaan mitä lähetettiin, mutta base64-möykky tekisi `gemma_kutsut`ista lukukelvottoman ja
 * kasvattaisi kannan kuvien kokoiseksi. Tiiviste riittää todistamaan *minkä* tavut lähetettiin
 * (§R146: gold sitoo kuvat sha256:lla, ja kuvakori pakkaa uudelleen).
 */
export type Kuvaliite = {
	tiedostonimi: string;
	mimeType: string;
	/** Base64, ilman `data:`-etuliitettä. */
	data: string;
	sha256: string;
	tavuja: number;
};

/**
 * Tuetut kuvatyypit, **yksi lähde**: lukupolku (`lueKuva`) ja tallennuspolku
 * (`src/kuvatalletus.ts`) lukevat samaa taulukkoa. Jos ne erkanisivat, chattiin voisi tallentua
 * kuva jota ajo ei osaa lukea — virhe joka syntyisi vasta jonossa, kaukana siitä hetkestä
 * jolloin ihminen olisi voinut tehdä asialle jotain.
 */
export const KUVATYYPIT: Record<string, string> = {
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.png': 'image/png',
	'.webp': 'image/webp',
	'.gif': 'image/gif',
};

/**
 * Lukee kuvan levyltä liitteeksi. Kuva ei poistu koneelta (§V38): tavut menevät samaan
 * paikalliseen malliin kuin teksti, eikä tämä moduuli tunne muuta kohdetta kuin `LLAMA_URL`.
 */
export function lueKuva(polku: string): Kuvaliite {
	const tavut = readFileSync(polku);
	const pate = extname(polku).toLowerCase();
	const mimeType = KUVATYYPIT[pate];
	if (!mimeType) throw new Error(`tuntematon kuvatyyppi: ${pate || polku}`);
	return {
		tiedostonimi: basename(polku),
		mimeType,
		data: tavut.toString('base64'),
		sha256: createHash('sha256').update(tavut).digest('hex'),
		tavuja: tavut.byteLength,
	};
}
