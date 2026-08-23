// T61: `multipart/form-data` -rungon luku. Omana moduulinaan koska `src/sivu.ts` on jo se
// tiedosto jota ei saa kasvattaa, ja koska tavujen jäsentäminen on eri työtä kuin reititys.
//
// **Miksi käsin eikä kirjastolla.** Sivulla ei ole build-vaihetta eikä riippuvuuksia (`src/sivu.ts`),
// ja tarve on yksi kenttä + yksi tiedosto yhdestä lomakkeesta. Rajaus on tässä ominaisuus: tämä
// ei ole yleinen multipart-toteutus eikä yritä olla — se lukee sen minkä oma lomake lähettää.
//
// **Raja on näkyvä virhe, ei katkaisu** (§V50). Kesken luettu runko näyttäisi onnistuneelta
// pyynnöltä jonka kuva on rikki, ja vika löytyisi vasta ajosta.
import type { IncomingMessage } from 'node:http';

/** Rungon kokoraja ylittyi. Oma luokkansa jotta kutsuja erottaa sen jäsennysvirheestä (§V50). */
export class RunkoLiianIso extends Error {
	// Kenttä ja sijoitus erikseen, ei parametriominaisuutta: tuotantoajo on
	// `node --experimental-strip-types` (`scripts/sivu.mjs`), joka ei käännä `constructor(readonly x)`
	// -muotoa vaan kaatuu käynnistyksessä. Vitest transpiloi sen ongelmitta — eli testit olisivat
	// vihreät ja palvelin silti rikki.
	readonly raja: number;
	constructor(raja: number) {
		super(`Runko ylitti rajan ${raja} tavua`);
		this.raja = raja;
	}
}

export type Tiedosto = {
	/** Lomakekentän nimi (`<input name="kuva">`). */
	kentta: string;
	/** Selaimen ilmoittama tiedostonimi. Etiketti, ei tunniste — ei kelpaa poluksi. */
	tiedostonimi: string;
	mimeType: string;
	tavut: Buffer;
};

export type Multipart = {
	kentat: URLSearchParams;
	tiedostot: Tiedosto[];
};

/** `multipart/form-data; boundary=…` → boundary, tai `null` jos tämä ei ole multipart-pyyntö. */
export function boundary(contentType: string | undefined): string | null {
	if (!contentType || !/^multipart\/form-data/i.test(contentType)) return null;
	// Boundary voi olla lainausmerkeissä (RFC 2046) — Safari lähettää sen joskus niin.
	const osuma = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
	const arvo = (osuma?.[1] ?? osuma?.[2] ?? '').trim();
	return arvo || null;
}

/**
 * Katto sille kuinka pitkälle ylisuurta latausta valutetaan tyhjiin ennen kuin yhteys katkaistaan.
 * Ilman kattoa gigatavun lähetys pitäisi pyyntöä auki niin kauan kuin lähettäjä haluaa.
 */
const VALUTUSKERROIN = 4;

/**
 * Lukee rungon tavuina. Raja tarkistetaan **kesken luvun**, ei vasta lopussa: muuten iso lataus
 * varaisi muistin ennen kuin se hylätään.
 *
 * **Rajan ylitys ei katkaise yhteyttä** (§V50). Ensimmäinen toteutus kutsui tässä
 * `pyynto.destroy()`:tä, ja mitattu seuraus oli että selain sai `SocketError: other side closed`
 * eikä koskaan nähnyt ohjausta virhesivulle — eli täsmälleen se hiljainen katkaisu jonka §V50
 * kieltää. Loput tavut luetaan siis **hyläten**, jolloin muisti ei kasva mutta pyyntö päättyy
 * siististi ja vastaus menee perille.
 */
export function lueTavut(pyynto: IncomingMessage, raja: number): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		let osat: Buffer[] = [];
		let koko = 0;
		let ylitti = false;
		pyynto.on('data', (osa: Buffer) => {
			koko += osa.length;
			if (koko > raja) {
				// Kertaalleen: jo luetut tavut pois muistista, loput luetaan ja hylätään.
				if (!ylitti) {
					ylitti = true;
					osat = [];
				}
				// Lähettäjä ei lopeta: tässä kohtaa katkaisu on ainoa jäljellä oleva keino, ja
				// silloin vastauksen perillemeno on jo menetetty tapaus.
				if (koko > raja * VALUTUSKERROIN) {
					pyynto.destroy();
					reject(new RunkoLiianIso(raja));
				}
				return;
			}
			osat.push(osa);
		});
		pyynto.on('end', () => (ylitti ? reject(new RunkoLiianIso(raja)) : resolve(Buffer.concat(osat))));
		pyynto.on('error', reject);
	});
}

/**
 * Jäsentää multipart-rungon osiin. Tekstikentät päätyvät `kentat`iin (sama `URLSearchParams`-muoto
 * kuin urlencoded-polulla, jotta kutsuja lukee molempia samalla koodilla), tiedostot `tiedostot`iin.
 */
export function jasennaMultipart(runko: Buffer, raja_: string): Multipart {
	const kentat = new URLSearchParams();
	const tiedostot: Tiedosto[] = [];
	const erotin = Buffer.from(`--${raja_}`);
	const osat = paloittele(runko, erotin);

	for (const osa of osat) {
		// Otsakkeet ja sisältö erottaa tyhjä rivi. Puuttuva erotin = epämuodostunut osa: ohitetaan,
		// koska yksi rikkinäinen osa ei saa kaataa koko lomaketta.
		const raja = osa.indexOf('\r\n\r\n');
		if (raja === -1) continue;
		const otsakkeet = osa.subarray(0, raja).toString('utf8');
		// Sisältö päättyy `\r\n`:ään joka kuuluu seuraavaan erottimeen, ei dataan.
		let sisalto = osa.subarray(raja + 4);
		if (sisalto.subarray(-2).equals(Buffer.from('\r\n'))) sisalto = sisalto.subarray(0, -2);

		const disposition = /content-disposition:([^\r\n]*)/i.exec(otsakkeet)?.[1] ?? '';
		const kentta = arvo(disposition, 'name');
		if (kentta === null) continue;
		const tiedostonimi = arvo(disposition, 'filename');
		if (tiedostonimi === null) {
			kentat.append(kentta, sisalto.toString('utf8'));
			continue;
		}
		// Tyhjä tiedostokenttä: selain lähettää osan jossa on tyhjä filename ja 0 tavua silloinkin
		// kun ihminen ei valinnut tiedostoa. Se ei ole lataus eikä virhe.
		if (tiedostonimi === '' && sisalto.length === 0) continue;
		tiedostot.push({
			kentta,
			tiedostonimi,
			mimeType: (/content-type:([^\r\n]*)/i.exec(otsakkeet)?.[1] ?? '').trim(),
			tavut: sisalto,
		});
	}
	return { kentat, tiedostot };
}

/** `name="kuva"` tai `name=kuva` → `kuva`. `null` jos avainta ei ole lainkaan. */
function arvo(disposition: string, avain: string): string | null {
	const osuma = new RegExp(`${avain}=(?:"([^"]*)"|([^;]*))`, 'i').exec(disposition);
	if (!osuma) return null;
	return (osuma[1] ?? osuma[2] ?? '').trim();
}

/** Runko erottimen mukaan osiin. Ensimmäinen pala on erottimen edessä (tyhjä), viimeinen `--`. */
function paloittele(runko: Buffer, erotin: Buffer): Buffer[] {
	const osat: Buffer[] = [];
	let kohta = runko.indexOf(erotin);
	if (kohta === -1) return osat;
	kohta += erotin.length;
	for (;;) {
		const seuraava = runko.indexOf(erotin, kohta);
		if (seuraava === -1) break;
		// `\r\n` erottimen jälkeen kuuluu kehykseen, ei osaan.
		const alku = runko.subarray(kohta, kohta + 2).equals(Buffer.from('\r\n')) ? kohta + 2 : kohta;
		osat.push(runko.subarray(alku, seuraava));
		kohta = seuraava + erotin.length;
	}
	return osat;
}
