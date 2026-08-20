// `kysy_ihmiselta` — mallin ainoa tapa kysyä ihmiseltä kesken ajon.
//
// Ohut käärö `src/kanava.ts`:n ympärille (kalenteri-fluetools: bugit asuvat klientissä,
// toolikerroksen pitää olla liian yksinkertainen ollakseen buginen). Tooli ei tiedä onko
// kanava CLI vai Telegram, eikä muotoile mallin kysymystä uusiksi (§C3).
import { defineTool } from '@flue/runtime';
import * as v from 'valibot';
import { haeKanava } from '../kanava.ts';
import { lisaaIhmisenOdotus, merkitseVastaamatonKysymys, merkitseVastattuKysymys } from '../konteksti.ts';

export const kysyIhmiselta = defineTool({
	name: 'kysy_ihmiselta',
	description:
		'Kysy ihmiseltä tarkentava kysymys ja saa hänen vastauksensa heti takaisin, samassa ajossa. ' +
		'Käytä tätä aina kun et tiedä kenestä, mistä ajasta tai mistä paikasta on kyse — kysyminen on ' +
		'oikea vastaus, arvaaminen ei. Muotoile kysymys itse, lyhyesti ja yhdestä asiasta kerrallaan. ' +
		'Palauttaa { vastattiin, vastaus, syy }. Jos vastattiin=false, ihminen EI vastannut (syy: ' +
		'tyhja = ei vastausta, aikakatkaisu = odotus ylittyi, ei-kanavaa = kysyminen ei ole nyt ' +
		'käytettävissä) — silloin älä arvaa. Jos kysyit KENESTÄ on kyse ja tiedät silti mitä tapahtuu ja ' +
		'milloin, luo tapahtuma ilman henkilöitä; jos itse tapahtuma jäi epäselväksi, kerro ettei asia ' +
		'ratkennut äläkä luo mitään. ' +
		'Kun vastaus kertoo kenestä perheenjäsenestä on kyse, tallenna se heti perhe_lisaa_piirre- tai ' +
		'perhe_lisaa_nimimuoto-työkalulla — muuten sama kysymys on kysyttävä uudestaan ensi kerralla. ' +
		'Sama kysymys kannattaa kysyä vain kerran: uudelleenkysyminen ei tuota uutta tietoa.',
	input: v.object({
		kysymys: v.pipe(
			v.string(),
			v.trim(),
			v.minLength(1, 'Kysymys ei voi olla tyhjä.'),
			v.maxLength(500, 'Pidä kysymys alle 500 merkissä.'),
		),
		vaihtoehdot: v.optional(
			v.pipe(
				v.array(v.pipe(v.string(), v.trim(), v.minLength(1))),
				v.maxLength(10, 'Enintään 10 vaihtoehtoa.'),
			),
		),
	}),
	output: v.object({
		vastattiin: v.boolean(),
		vastaus: v.nullable(v.string()),
		syy: v.nullable(v.picklist(['tyhja', 'aikakatkaisu', 'ei-kanavaa'])),
	}),
	async run({ data, signal, log }) {
		// Kanava resolvoidaan kutsuhetkellä, ei moduulin latautuessa: testi ja CLI asettavat
		// sen `asetaKanava()`illa ennen ajoa, ja sama tool-instanssi kelpaa molemmille.
		const kanava = haeKanava();
		log.info(`kysy_ihmiselta → ${kanava.nimi}: ${data.kysymys}`);

		// Ihmisen miettimisaika ei kuulu agentin aikarajaan (§R70): se mittaa koneen työtä.
		const odotusAlkoi = Date.now();
		const vastaus = await kanava.kysy(
			{ kysymys: data.kysymys, vaihtoehdot: data.vaihtoehdot },
			signal,
		);
		lisaaIhmisenOdotus(Date.now() - odotusAlkoi);

		// Ei-vastaus ei ole virhe vaan tulos (§V10). Heitto näkyisi mallille toipumiskelpoisena
		// häiriönä ja houkuttelisi yrittämään uudestaan; tässä oikea reaktio on lopettaa.
		if (vastaus.vastattiin) {
			// Vastaus avaa nimimuodon kirjoittamisen (§B21): identiteettitieto saa tulla vain
			// ihmiseltä, ei mallin päättelemänä viestin sanoista.
			merkitseVastattuKysymys();
			return { output: { vastattiin: true, vastaus: vastaus.vastaus, syy: null } };
		}

		// Vastaamaton kysymys avaa henkilöttömän tapahtuman kirjaamisen (§B23). Merkintä tehdään
		// täällä eikä mallin kertoman perusteella: malli voisi väittää kysyneensä.
		merkitseVastaamatonKysymys();
		return { output: { vastattiin: false, vastaus: null, syy: vastaus.syy } };
	},
});
