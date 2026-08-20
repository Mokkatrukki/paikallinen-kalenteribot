// Perhetiedon kirjoitustoolit (T11): malli tallentaa oppimansa itse.
//
// Kaksi erillistä toolia, ei yhtä `action`-enumia: pieni paikallinen malli valitsee hyvin
// nimetyn toolin listasta luotettavammin kuin oikean enum-arvon argumentin sisältä, ja
// kuvauskenttä on kahtena hyödyllisempi.
//
// Ohuita käärteitä `src/perhe.ts`:n kirjoituspolun ympärille — portti ja idempotenssi asuvat
// siellä, eivät täällä. Toolikerroksen pitää olla liian yksinkertainen ollakseen buginen.
import { defineTool } from '@flue/runtime';
import * as v from 'valibot';
import { haeKanta, kirjaaKutsu, onVastattuKysymys } from '../konteksti.ts';
import { lisaaNimimuoto, lisaaPiirre, PIIRRE_LAJIT } from '../perhe.ts';

const LajiSkeema = v.picklist(PIIRRE_LAJIT as [string, ...string[]]);

/**
 * Kirjoitustoolien yhteinen vastausmuoto.
 *
 * **Miksi ei `{lisattiin: boolean}`** (mitattu §B21, 2026-08-19): idempotentin kirjoituksen
 * toinen kutsu palautti paljaan `false`n, ja malli luki sen epäonnistumiseksi — se toisti saman
 * kutsun 55 kertaa kunnes ajo katkaistiin aikarajaan. Kuvauskentässä luki jo että `false`
 * tarkoittaa "oli jo tallessa", mutta **kuvaus luetaan kerran ennen ajoa ja tulos joka
 * kierroksella**: silmukan katkaisee vain se mitä tulos itse sanoo.
 *
 * Siksi tila on nimetty arvo eikä boolean, ja mukana on `seuraavaksi`-rivi joka sanoo ääneen
 * että työ on tehty. Tämä ei ole portti — se ei estä mitään eikä arvostele mallin tulkintaa
 * (§C3). Se on sama data luettavassa muodossa.
 */
const TulosSkeema = v.object({
	tila: v.picklist(['lisatty', 'oli-jo-tallessa']),
	nimi: v.string(),
	seuraavaksi: v.string(),
});

/**
 * Hyödytön toisto **heitetään**, ei palauteta tuloksena.
 *
 * Mitattu 2026-08-19: pehmeä hylkäys (onnistunut toolivastaus + ohje "älä kutsu enää") laukesi
 * yhdessä ajossa **258 kertaa ja malli jatkoi silti** — kirjoitukset estyivät mutta ajo ei
 * päättynyt. Normaalina tuloksena palautettu hylkäys on mallille ehdotus, ei pysäytys.
 *
 * Heitto päätyy Fluessa `isError`-toolitulokseksi eikä kaada ajoa: sama kanava jota pitkin
 * skeemavalidoinnin virhe tulee, ja mitattu aiemmin samassa ajossa siksi että malli reagoi
 * siihen eri tavalla kuin onnistuneeseen vastaukseen.
 */
function heitaToisto(syy: string): never {
	throw new Error(syy);
}

/**
 * Toistoportin vastaus **joka päättää vuoron**. `terminate: true` on Fluen oma sopimus
 * (`guide/tools`, sama jota `finish`/`give_up` käyttävät): se ei ole mallille luettava vastaus
 * vaan ajurille annettu ohje, ja siksi se on ainoa toolitason keino joka oikeasti lopettaa
 * silmukan (vrt. `docs/gemma-opit.md` Oppi 37, jossa seitsemän *vastaus*-mekanismia epäonnistui).
 *
 * Mitattu 2026-08-19 (viesti 26, 3 ajoa per asetelma): tämä **lopettaa ajon varmasti**. Siksi se
 * on varattu tilanteeseen jossa ajo on jo todistettavasti jumissa (työkalu kulutettu loppuun) —
 * heti ensimmäisestä hylkäyksestä lopettaminen päätti ajon 1,1 s:ssa ja tuotti 0 tapahtumaa.
 */
function lopetaToistoon(syy: string) {
	return {
		output: {
			tila: 'oli-jo-tallessa' as const,
			nimi: '',
			seuraavaksi: `${syy} Lopetan tähän: kerro ihmiselle mitä sait tehtyä.`,
		},
		terminate: true,
	};
}

function tulosMalliin(tulos: { lisattiin: boolean; nimi: string }, mika: string) {
	return {
		tila: (tulos.lisattiin ? 'lisatty' : 'oli-jo-tallessa') as 'lisatty' | 'oli-jo-tallessa',
		nimi: tulos.nimi,
		seuraavaksi:
			`${mika} on nyt pysyvästi tallessa (${tulos.nimi}). Työ on tehty: älä kutsu tätä ` +
			'työkalua uudestaan samoilla arvoilla, vaan jatka viestin käsittelyä.',
	};
}

export const perheLisaaPiirre = defineTool({
	name: 'perhe_lisaa_piirre',
	description:
		'Tallenna perhetietoon pysyvästi mihin päiväkotiin, kouluun, ryhmään, luokkaan, harrastukseen, ' +
		'joukkueeseen tai hoitopaikkaan henkilö kuuluu. Käytä tätä heti kun ihminen kertoo sellaisen ' +
		'tiedon, jotta et joudu kysymään samaa uudestaan. `henkilo` on perheenjäsenen nimi. `laji` on ' +
		'yksi sallituista lajeista ja `arvo` on paikan tai ryhmän nimi (esim. laji "ryhma", arvo "kuuset"). ' +
		'Vanha tieto ei katoa: henkilöllä voi olla monta harrastusta ja monta ryhmää. ' +
		'Palauttaa { tila, nimi, seuraavaksi }: tila="lisatty" tai tila="oli-jo-tallessa". Molemmat ovat ' +
		'onnistumisia — tieto on tallessa kummassakin tapauksessa, joten älä kutsu työkalua uudestaan ' +
		'samoilla arvoilla. Älä käytä tätä nimimuotoihin eikä lempinimiin (perhe_lisaa_nimimuoto).',
	input: v.object({
		henkilo: v.pipe(v.string(), v.trim(), v.minLength(1)),
		laji: LajiSkeema,
		arvo: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
	}),
	output: TulosSkeema,
	async run({ data, log }) {
		const toisto = kirjaaKutsu('perhe_lisaa_piirre', data);
		if (toisto) {
			log.info(`perhe_lisaa_piirre: portti torjui (${data.henkilo} ${data.laji}=${data.arvo})`);
			if (toisto.lopeta) return lopetaToistoon(toisto.syy);
			heitaToisto(toisto.syy);
		}
		const tulos = lisaaPiirre(
			haeKanta(),
			data.henkilo,
			data.laji as (typeof PIIRRE_LAJIT)[number],
			data.arvo,
		);
		log.info(`perhe_lisaa_piirre: ${tulos.nimi} ${data.laji}=${data.arvo} lisattiin=${tulos.lisattiin}`);
		return { output: tulosMalliin(tulos, 'Tämä piirre') };
	},
});

export const perheLisaaNimimuoto = defineTool({
	name: 'perhe_lisaa_nimimuoto',
	description:
		'Tallenna perhetietoon pysyvästi vaihtoehtoinen NIMI jolla perheenjäseneen viitataan: lempinimi, ' +
		'taivutettu muoto tai yleinen kirjoitusvirhe. `henkilo` on perheenjäsenen virallinen nimi ja ' +
		'`muoto` se toinen nimi. ' +
		'KÄYTÄ TÄTÄ VAIN kun ihminen on itse kertonut sinulle että jokin nimi tarkoittaa tiettyä ' +
		'perheenjäsentä. ÄLÄ päättele nimimuotoja itse siitä että sana kuulostaa perheenjäsenen ' +
		'nimeltä: viesteissä esiintyy järjestelmien, palveluiden, koulujen, opettajien ja muiden ' +
		'ihmisten nimiä jotka muistuttavat perheenjäsenen nimeä mutta eivät tarkoita häntä. ' +
		'Tuntematon erisnimi on syy sivuuttaa se tai kysyä, ei syy tallentaa sitä nimimuotona. ' +
		'ÄLÄ tallenna tähän kontekstisanoja kuten "päiväkoti", "koulu" tai ryhmän nimeä — ne ovat piirteitä ' +
		'(perhe_lisaa_piirre), ja nimenä ne veisivät saman sanan yhdelle lapselle ja piilottaisivat toisen. ' +
		'Sama nimimuoto ei voi kuulua kahdelle henkilölle; yritys epäonnistuu virheellä. ' +
		'Palauttaa { tila, nimi, seuraavaksi }: tila="lisatty" tai tila="oli-jo-tallessa". Molemmat ovat ' +
		'onnistumisia — muoto on tallessa kummassakin tapauksessa, joten älä kutsu työkalua uudestaan ' +
		'samoilla arvoilla.',
	input: v.object({
		henkilo: v.pipe(v.string(), v.trim(), v.minLength(1)),
		muoto: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
		laji: v.optional(v.picklist(['lempinimi', 'taivutus', 'kirjoitusvirhe']), 'lempinimi'),
	}),
	output: TulosSkeema,
	async run({ data, log }) {
		// Nimimuoto on identiteettitietoa ja saa tulla vain ihmiseltä (§B21, `src/konteksti.ts`).
		// Ilman esitettyä ja vastattua kysymystä malli keksii nimimuotoja äänneasusta.
		if (!onVastattuKysymys()) {
			log.info(`perhe_lisaa_nimimuoto: ei vastattua kysymystä → hylätty (${data.henkilo} ← "${data.muoto}")`);
			throw new Error(
				`Et ole kysynyt ihmiseltä mitä "${data.muoto}" tarkoittaa, joten sitä ei tallenneta. ` +
					'Nimimuodon saa tallentaa vain kun ihminen on itse kertonut että jokin nimi tarkoittaa ' +
					'tiettyä perheenjäsentä. Viestissä esiintyvä tuntematon erisnimi (koulun järjestelmä, ' +
					'opettaja, paikka) ei ole perheenjäsenen nimi — sivuuta se ja jatka tapahtumien luontiin.',
			);
		}

		const toisto = kirjaaKutsu('perhe_lisaa_nimimuoto', data);
		if (toisto) {
			log.info(`perhe_lisaa_nimimuoto: portti torjui (${data.henkilo} ← "${data.muoto}")`);
			if (toisto.lopeta) return lopetaToistoon(toisto.syy);
			heitaToisto(toisto.syy);
		}
		const tulos = lisaaNimimuoto(haeKanta(), data.henkilo, data.muoto, data.laji);
		log.info(`perhe_lisaa_nimimuoto: ${tulos.nimi} ← "${data.muoto}" lisattiin=${tulos.lisattiin}`);
		return { output: tulosMalliin(tulos, 'Tämä nimimuoto') };
	},
});
