// Perhetiedon **lukutooli** (T67, §B66): juliste-agentti näkee perheen.
//
// Miksi tooli eikä promptiin renderöity lista, kuten tekstiputkessa (`{{PERHE}}`,
// `src/agents/tunnista-henkilo.ts`): julisteen roolipromptti on T57:n mitattu voittaja (§C7) ja
// sen sanamuoto on kiinni siihen mittaukseen. Uusi lohko promptin sisään muuttaisi mitatun
// promptin ilman uutta mittausta. Tooli lisää kyvyn koskematta siihen mitä on mitattu — ja
// T68 mittaa erikseen käyttääkö malli sitä.
//
// **Ei karsintaa** (§C2, kalenteri-rag): koko perhe piirteineen ja aliaksineen raakana, myös
// ne joita malli ei valitse. Tooli ei ota hakusanaa eikä saatetta parametriksi: hakusana olisi
// koodin tekemä esisuodatus mallin puolesta, ja juuri se estäisi mallia huomaamasta olevansa
// epävarma. Neljä henkilöä mahtuu vastaukseen kokonaisuudessaan (§C3).
import { defineTool } from '@flue/runtime';
import * as v from 'valibot';
import { haeKanta } from '../konteksti.ts';
import { haePerhe } from '../perhe.ts';

const HenkiloSkeema = v.object({
	nimi: v.string(),
	rooli: v.string(),
	/** Nimimuodot: lempinimet, taivutukset, kirjoitusvirheet. Osuma = vahva ehdokas. */
	nimimuodot: v.array(v.string()),
	/** Piirteet **rajaavat** eivätkä tunnista: sama päiväkoti voi olla kahdella. */
	piirteet: v.array(v.object({ laji: v.string(), arvo: v.string() })),
});

export const perheHaeHenkilot = defineTool({
	name: 'perhe_hae_henkilot',
	description:
		'Listaa perheen jäsenet, heidän nimimuotonsa (lempinimet ja taivutukset) ja piirteensä ' +
		'(päiväkoti, koulu, ryhmä, luokka, harrastus, joukkue, hoitopaikka). Käytä tätä kun ihmisen ' +
		'kirjoittama saateteksti viittaa johonkuhun ("ison lapsen ryhmä", "nuorimman kerho", nimellä ' +
		'tai lempinimellä) ja haluat tietää keneen. ' +
		'Ei ota hakusanaa: palauttaa AINA koko perheen, ja sinä päätät kuka sopii. ' +
		'Piirre rajaa mutta ei tunnista — sama päiväkoti voi olla kahdella lapsella, jolloin oikea ' +
		'vastaus voi olla että et tiedä. Jos saatteen nimeämää henkilöä ei ole listalla, älä valitse ' +
		'lähintä: kirjaa se avoimeksi kysymykseksi.',
	// Tyhjä syöte: hakusana olisi karsintaa, ja karsinta on päätös joka kuuluu sinulle.
	input: v.object({}),
	output: v.object({ henkilot: v.array(HenkiloSkeema) }),
	async run({ log }) {
		const perhe = haePerhe(haeKanta());
		log.info(`perhe_hae_henkilot: ${perhe.henkilot.length} henkilöä`);
		return {
			output: {
				henkilot: perhe.henkilot.map((h) => ({
					nimi: h.nimi,
					rooli: h.rooli,
					nimimuodot: h.aliakset,
					piirteet: h.piirteet.map((p) => ({ laji: String(p.laji), arvo: p.arvo })),
				})),
			},
		};
	},
});
