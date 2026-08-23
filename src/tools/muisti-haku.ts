// Tiedossa olevat rivit **lukutoolina** (T70, §C2, §C4): juliste-agentti näkee mitä kalenterissa
// jo on ja mitkä ehdotukset odottavat kuittausta.
//
// Miksi tooli eikä koodivertailu: sama juliste kuvataan kahdesti (R135: palat 5→6, 7→8), ja
// kysymys "onko tämä sama asia" on täsmälleen sama päätös kuin create-vs-update tekstipuolella
// (VISION A5, §R33) — otsikot eroavat rajauksen mukaan, kellonaika voi puuttua toisesta, ja
// päällekkäisyys voi olla myös aito kahden eri tapahtuman sama aika. Koodin tekemä
// otsikkovertailu joutuisi valitsemaan kynnyksen jota kukaan ei ole mitannut. Malli päättää,
// koodi tarjoilee.
//
// **Ei otsikkomatchausta, ei pisteytystä, ei parasta osumaa** (sama sääntö kuin
// `src/tapahtumat.ts` ja `src/tools/perhe-haku.ts`): jos kaksi riviä voisi olla se sama,
// molemmat menevät mallille. Karsittu lista ei voi olla monitulkintainen, joten karsinta veisi
// mallilta kyvyn huomata olevansa epävarma.
//
// **Ei hakusanaa eikä aikaikkunaa parametrina**: kumpikin olisi esisuodatus mallin puolesta,
// ja kuva-ajossa erityisen huono sellainen — malli ei ole vielä lukenut julisteen päiväyksiä
// silloin kun se kutsuu tätä, joten se joutuisi arvaamaan ikkunan ennen kuin tietää mitä etsii.
import { defineTool } from '@flue/runtime';
import * as v from 'valibot';
import { haeKanta } from '../konteksti.ts';
import { haeAvoimet } from '../ehdotukset.ts';
import { haeLahitapahtumat } from '../tapahtumat.ts';

/** Ikkuna molempiin suuntiin. Leveämpi kuin tekstiputken `IKKUNA_VRK` (60), koska juliste on
 *  tavallisesti kausi-ilmoitus: kevään sarja kuvataan syksyllä, ja kapea ikkuna piilottaisi
 *  juuri sen rivin jonka duplikaatti kuva on. */
export const MUISTI_IKKUNA_VRK = 180;
/** Katto molemmille listoille. Ylitys **näkyy mallille** (`katkaistu`), ei putoa hiljaa (§C8). */
export const MUISTI_RAJA = 200;

const TapahtumaSkeema = v.object({
	id: v.number(),
	otsikko: v.string(),
	alku: v.string(),
	loppu: v.nullable(v.string()),
	henkilot: v.array(v.string()),
	/** Ihmisluettava toistosääntö, `null` jos kertaluontoinen. Ilman tätä malli ei voi tietää
	 *  että rivi kattaa muitakin päiviä kuin `alku`n — ja sarjan toinen kuva näyttäisi uudelta. */
	toisto: v.nullable(v.string()),
});

const EhdotusSkeema = v.object({
	id: v.number(),
	otsikko: v.string(),
	alku: v.nullable(v.string()),
	loppu: v.nullable(v.string()),
	paikka: v.nullable(v.string()),
	henkilo: v.nullable(v.string()),
	toistuu: v.nullable(v.string()),
});

export const kalenteriHaeMuisti = defineTool({
	name: 'kalenteri_hae_muisti',
	description:
		'Listaa mitä on jo tiedossa: kalenterin tapahtumat noin puolen vuoden säteellä ja ne ' +
		'aiemmista kuvista tehdyt ehdotukset jotka odottavat vielä ihmisen kuittausta. ' +
		'Käytä tätä ENNEN kuin vastaat, kun kuvasta tulee tapahtumia: sama juliste on voitu ' +
		'kuvata jo kertaalleen, ja silloin rivi on duplikaatti eikä uusi asia. ' +
		'Ei ota hakusanaa eikä aikaväliä: palauttaa aina saman listan, ja sinä päätät mikä rivi ' +
		'vastaa mitäkin. Kaksi riviä voi näyttää samalta ilman että ne ovat sama tapahtuma ' +
		'(sama sali, sama kellonaika, eri ryhmä) — jos et pysty erottamaan niitä, älä valitse ' +
		'lähintä, vaan kirjoita siitä kysymys. ' +
		'Tyhjä lista tarkoittaa ettei tiedossa ole mitään; se ei ole virhe.',
	// Tyhjä syöte, kuten `perhe_hae_henkilot`: parametri olisi karsintaa, ja karsinta on päätös
	// joka kuuluu mallille.
	input: v.object({}),
	output: v.object({
		tapahtumat: v.array(TapahtumaSkeema),
		ehdotukset: v.array(EhdotusSkeema),
		/** Kumpi tahansa lista katkaistiin katossa. Näkyvä puute, ei hiljainen pudotus (§C8). */
		katkaistu: v.boolean(),
	}),
	async run({ log }) {
		const db = haeKanta();
		// Viitepäivä ympäristöstä samalla tavalla kuin agentin promptissa: mittaus pitää voida
		// toistaa myöhemmin ja saada sama ikkuna (T71, §V39).
		const env = process.env.KALENTERI_TANAAN;
		const tapahtumat = haeLahitapahtumat(db, {
			viite: env ? new Date(`${env}T12:00:00`) : undefined,
			ikkunaVrk: MUISTI_IKKUNA_VRK,
			raja: MUISTI_RAJA,
		});
		const ehdotukset = haeAvoimet(db, MUISTI_RAJA);
		const katkaistu = tapahtumat.length >= MUISTI_RAJA || ehdotukset.length >= MUISTI_RAJA;
		log.info(
			`kalenteri_hae_muisti: ${tapahtumat.length} tapahtumaa, ${ehdotukset.length} avointa ehdotusta` +
				(katkaistu ? ' (katkaistu)' : ''),
		);
		return {
			output: {
				tapahtumat: tapahtumat.map((t) => ({
					id: t.id,
					otsikko: t.otsikko,
					alku: t.alku,
					loppu: t.loppu,
					henkilot: t.henkilot,
					toisto: t.toisto,
				})),
				ehdotukset: ehdotukset.map((e) => ({
					id: e.id,
					otsikko: e.otsikko,
					alku: e.alku,
					loppu: e.loppu,
					paikka: e.paikka,
					henkilo: e.henkilo,
					toistuu: e.toistuu,
				})),
				katkaistu,
			},
		};
	},
});
