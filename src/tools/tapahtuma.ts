// Tapahtuman luonti toolina (T13): malli päättää milloin kalenteriin kirjoitetaan.
//
// Ohut käärö `luoTapahtumaPortista`:n ympärille — portti ja ainoa tapahtumarivin kirjoitus
// asuvat `src/putki.ts`:ssä (§V1). Tämä tooli ei ole toinen kirjoituspolku vaan toinen kutsuja.
import { defineTool } from '@flue/runtime';
import * as v from 'valibot';
import { haeKanta, onVastaamatonKysymys } from '../konteksti.ts';
import { luoTapahtumaPortista, poikkeaSarjastaPortista, siirraTapahtumaPortista } from '../putki.ts';
import { TAAJUUDET, VIIKONPAIVAT } from '../toisto.ts';

const ISO_AIKA = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

export const luoTapahtuma = defineTool({
	name: 'luo_tapahtuma',
	description:
		'Kirjoita yksi tapahtuma perheen kalenteriin. Kutsu tätä vasta kun tiedät sekä ajan että sen ' +
		'ketä tapahtuma koskee — jos et tiedä, kysy ensin (kysy_ihmiselta). `alku` ja `loppu` ovat ' +
		'muotoa 2026-03-14T11:30, tai pelkkä 2026-03-14 jos kyse on koko päivästä. `henkilot` on lista ' +
		'perheenjäsenten nimiä täsmälleen siinä muodossa kuin ne on annettu; tuntematon nimi hylätään. ' +
		'**Tyhjä `henkilot` on sallittu VAIN silloin kun olet jo kysynyt kysy_ihmiselta-työkalulla ketä ' +
		'tapahtuma koskee etkä saanut vastausta (`vastattiin: false`).** Se on varasuunnitelma vastaamattomalle ' +
		'kysymykselle, ei tapa ohittaa kysyminen: jos et kysy, et saa vastausta tallennettavaksi etkä tiedä ' +
		'ensi kerrallakaan. ' +
		'**Tyhjä `henkilot` on sallittu VAIN silloin kun olet jo kysynyt kysy_ihmiselta-työkalulla ketä tapahtuma ' +
		'koskee etkä saanut vastausta (`vastattiin: false`).** Se on varasuunnitelma vastaamattomalle kysymykselle, ' +
		'ei tapa ohittaa kysyminen: kysymättä et saa vastausta tallennettavaksi etkä tiedä ensi kerrallakaan. ' +
		'`otsikko` on lyhyt nimilappu tapahtumalle. Jos viesti ei nimeä tapahtumaa, **tiivistä otsikko itse** viestin sisällöstä ("sunnuntaina uimaan 12-14" → "Uinti") — älä koskaan kysy otsikkoa ihmiseltä. Otsikko on nimi sille mistä viesti puhuu, ei tieto jota sinulla ei voisi olla. ' +
		'Jos sama viesti sisältää monta tapahtumaa (esim. kaksi eri päivää), kutsu tätä kerran kutakin ' +
		'kohti. **Toistuvaan tapahtumaan ("joka lauantai", "viikoittain") käytä luo_toistuva_tapahtuma-' +
		'työkalua** äläkä luo toistoja yksitellen tällä. Palauttaa { ok, id, syy }; ok=false tarkoittaa että tapahtumaa EI kirjoitettu ja `syy` ' +
		'kertoo miksi — älä yritä kiertää sitä keksimällä puuttuvaa tietoa, kysy ihmiseltä. ' +
		'Jos jouduit kysymään ihmiseltä ketä tapahtuma koskee, tallenna vastaus perhetietoon ' +
		'(perhe_lisaa_piirre) ennen tämän työkalun kutsumista. ' +
		'`kuvaus` on vapaa lisätieto: varusteohjeet, säävaraukset ja muut viestin ohjeet ' +
		'("hiihtovarusteet mukaan", "muista uimapuku", "sää suosii hiihtoa"). **Ohjeista ei koskaan ' +
		'tehdä omaa tapahtumaa** — ne kuuluvat tähän kenttään sen tapahtuman sisään jota ne koskevat.',
	input: v.object({
		otsikko: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
		alku: v.pipe(v.string(), v.trim(), v.regex(ISO_AIKA, 'Käytä muotoa 2026-03-14T11:30 tai 2026-03-14.')),
		loppu: v.optional(
			v.pipe(v.string(), v.trim(), v.regex(ISO_AIKA, 'Käytä muotoa 2026-03-14T18:30 tai 2026-03-14.')),
		),
		henkilot: v.optional(v.array(v.pipe(v.string(), v.trim(), v.minLength(1))), []),
		kuvaus: v.optional(v.pipe(v.string(), v.trim(), v.maxLength(1000))),
	}),
	output: v.object({ ok: v.boolean(), id: v.nullable(v.number()), syy: v.nullable(v.string()) }),
	async run({ data, log }) {
		// Henkilötön tapahtuma on sallittu vasta kun kysymys on esitetty eikä vastausta tullut.
		// Tämä ei arvostele mallin tulkintaa (§C3) vaan vaatii että silmukka on kuljettu: ilman
		// kysymystä ei synny vastausta, jonka malli voisi tallentaa perhetietoon — ja silloin sama
		// asia kysyttäisiin uudestaan ensi viikolla. Mitattu T13:lla, ks. `src/konteksti.ts`.
		if ((data.henkilot ?? []).length === 0 && !onVastaamatonKysymys()) {
			log.info('luo_tapahtuma: henkilötön tapahtuma ilman kysymystä → hylätty');
			return {
				output: {
					ok: false,
					id: null,
					syy:
						'Et ole vielä kysynyt ketä tapahtuma koskee. Kutsu kysy_ihmiselta-työkalua ensin. ' +
						'Jos kysyit etkä saanut vastausta (vastattiin: false), voit luoda tapahtuman ilman henkilöitä.',
				},
			};
		}
		const tulos = luoTapahtumaPortista(haeKanta(), {
			otsikko: data.otsikko,
			alku: data.alku,
			loppu: data.loppu ?? null,
			henkilot: data.henkilot,
			kuvaus: data.kuvaus ?? null,
		});
		log.info(`luo_tapahtuma: ${data.otsikko} ${data.alku} → ${tulos.ok ? 'ok' : tulos.syy}`);
		// Portin hylkäys on mallille luettava syy, ei heitto: siitä oikea reaktio on kysyä
		// ihmiseltä, ei yrittää samaa uudestaan (§C4).
		return tulos.ok
			? { output: { ok: true, id: tulos.tapahtuma.id, syy: null } }
			: { output: { ok: false, id: null, syy: tulos.syy } };
	},
});

export const luoToistuvaTapahtuma = defineTool({
	name: 'luo_toistuva_tapahtuma',
	description:
		'Kirjoita kalenteriin tapahtuma joka TOISTUU ("joka lauantai klo 10", "joka toinen keskiviikko"). ' +
		'`alku` on ensimmäisen kerran aika, `taajuus` on DAILY, WEEKLY, MONTHLY tai YEARLY, ' +
		'`viikonpaivat` (MO TU WE TH FR SA SU) annetaan viikoittaiselle jos päivä on eri kuin alun päivä, ' +
		'ja `vali` on 2 kun kyse on joka toisesta kerrasta. ' +
		'`otsikko` on lyhyt nimilappu tapahtumalle. Jos viesti ei nimeä tapahtumaa, **tiivistä otsikko itse** viestin sisällöstä ("sunnuntaina uimaan 12-14" → "Uinti") — älä koskaan kysy otsikkoa ihmiseltä. Otsikko on nimi sille mistä viesti puhuu, ei tieto jota sinulla ei voisi olla. ' +
		'**Loppuehto on pakollinen: anna tasan yksi kentistä `loppuu_pvm` (YYYY-MM-DD), `loppuu_kertoja` ' +
		'(monta kertaa) tai `loppuu_kuukausia`.** Jos viestissä ei kerrota mihin asti toisto jatkuu, ' +
		'KYSY se ihmiseltä (kysy_ihmiselta: "Mihin asti tämä jatkuu?") ennen kuin kutsut tätä — älä arvaa ' +
		'loppuehtoa äläkä keksi vuoden mittaista oletusta. Ihminen voi vastata päivämäärällä, kertojen ' +
		'määrällä ("10 kertaa") tai kestolla ("puoli vuotta" = 6 kuukautta); käytä sitä kenttää joka ' +
		'vastaa hänen vastaustaan. Jos hän ei vastaa, älä luo tapahtumaa lainkaan — ikuisesti toistuva ' +
		'tapahtuma on pahempi kuin puuttuva. Palauttaa { ok, id, syy }.',
	input: v.object({
		otsikko: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200)),
		alku: v.pipe(v.string(), v.trim(), v.regex(ISO_AIKA, 'Käytä muotoa 2026-03-14T11:30 tai 2026-03-14.')),
		loppu: v.optional(
			v.pipe(v.string(), v.trim(), v.regex(ISO_AIKA, 'Käytä muotoa 2026-03-14T18:30 tai 2026-03-14.')),
		),
		henkilot: v.optional(v.array(v.pipe(v.string(), v.trim(), v.minLength(1))), []),
		taajuus: v.picklist(TAAJUUDET),
		viikonpaivat: v.optional(v.array(v.picklist(VIIKONPAIVAT))),
		vali: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
		loppuu_pvm: v.optional(v.pipe(v.string(), v.trim(), v.regex(/^\d{4}-\d{2}-\d{2}$/, 'Käytä muotoa 2026-05-31.'))),
		loppuu_kertoja: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
		loppuu_kuukausia: v.optional(v.pipe(v.number(), v.integer(), v.minValue(1))),
	}),
	output: v.object({ ok: v.boolean(), id: v.nullable(v.number()), syy: v.nullable(v.string()) }),
	async run({ data, log }) {
		// Portti: tasan yksi loppuehto. Tämä on mahdottoman estämistä eikä tulkinnan arvostelua —
		// ilman loppuehtoa rivi olisi ikuinen tapahtuma (§V10), ja kahdella ehdolla se olisi
		// kaksi eri tapahtumaa yhdellä rivillä. Sama rajoite on kannan triggerinä.
		const annetut = [
			data.loppuu_pvm !== undefined && { laji: 'pvm' as const, pvm: data.loppuu_pvm },
			data.loppuu_kertoja !== undefined && { laji: 'kertoja' as const, kertoja: data.loppuu_kertoja },
			data.loppuu_kuukausia !== undefined && { laji: 'kuukausia' as const, kuukausia: data.loppuu_kuukausia },
		].filter(Boolean) as { laji: 'pvm' | 'kertoja' | 'kuukausia' }[];

		if (annetut.length !== 1) {
			const syy =
				annetut.length === 0
					? 'toistuvalta tapahtumalta puuttuu loppuehto — kysy ihmiseltä mihin asti se jatkuu ja anna loppuu_pvm, loppuu_kertoja tai loppuu_kuukausia'
					: 'anna vain yksi loppuehto (loppuu_pvm, loppuu_kertoja tai loppuu_kuukausia)';
			log.info(`luo_toistuva_tapahtuma: hylätty — ${syy}`);
			return { output: { ok: false, id: null, syy } };
		}

		const tulos = luoTapahtumaPortista(haeKanta(), {
			otsikko: data.otsikko,
			alku: data.alku,
			loppu: data.loppu ?? null,
			henkilot: data.henkilot,
			toisto: {
				saanto: { taajuus: data.taajuus, viikonpaivat: data.viikonpaivat, vali: data.vali },
				loppuehto: annetut[0] as never,
			},
		});
		log.info(`luo_toistuva_tapahtuma: ${data.otsikko} ${data.taajuus} → ${tulos.ok ? 'ok' : tulos.syy}`);
		return tulos.ok
			? { output: { ok: true, id: tulos.tapahtuma.id, syy: null } }
			: { output: { ok: false, id: null, syy: tulos.syy } };
	},
});

export const siirraTapahtumaa = defineTool({
	name: 'siirra_tapahtuma',
	description:
		'SIIRRÄ kalenterissa JO OLEVA tapahtuma uuteen aikaan. Käytä tätä aina kun viesti kertoo että ' +
		'jokin sovittu asia siirtyy toiseen aikaan tai vaihtaa päivää ("neuvola siirtyy 16.9 ' +
		'klo 12", "tanssitunti on ensi viikolla tiistaina") ja löydät sitä vastaavan rivin annetusta ' +
		'kalenterilistasta. Älä silloin käytä luo_tapahtuma-työkalua: se jättäisi vanhan rivin paikalleen ' +
		'ja kalenteriin tulisi sama asia kahdesti. `id` on rivin numero kalenterilistasta ja `alku` on ' +
		'UUSI aika muodossa 2026-09-16T12:00 (tai 2026-09-16 koko päivälle) — huomaa että siirtoviestissä ' +
		'mainitaan usein sekä vanha että uusi aika, ja tähän tulee uusi. Otsikko ja henkilöt säilyvät ' +
		'rivillä ennallaan, niitä ei anneta uudestaan. **Jos et voi varmasti sanoa mitä riviä tarkoitetaan ' +
		'— esimerkiksi kun listassa on kaksi samannimistä — kysy ihmiseltä (kysy_ihmiselta) äläkä valitse ' +
		'arvaamalla.** Palauttaa { ok, id, alku, syy }; ok=false tarkoittaa ettei mitään siirretty.',
	input: v.object({
		id: v.pipe(v.number(), v.integer(), v.minValue(1)),
		alku: v.pipe(v.string(), v.trim(), v.regex(ISO_AIKA, 'Käytä muotoa 2026-03-14T11:30 tai 2026-03-14.')),
		loppu: v.optional(
			v.pipe(v.string(), v.trim(), v.regex(ISO_AIKA, 'Käytä muotoa 2026-03-14T18:30 tai 2026-03-14.')),
		),
	}),
	output: v.object({
		ok: v.boolean(),
		id: v.nullable(v.number()),
		alku: v.nullable(v.string()),
		syy: v.nullable(v.string()),
	}),
	async run({ data, log }) {
		const tulos = siirraTapahtumaPortista(haeKanta(), {
			id: data.id,
			alku: data.alku,
			loppu: data.loppu ?? null,
		});
		log.info(`siirra_tapahtuma: id ${data.id} → ${tulos.ok ? data.alku : tulos.syy}`);
		// Tuntematon id on portin hylkäys eikä heitto: malli voi vastata siihen kysymällä, ja
		// keksityn rivin siirto olisi juuri se hiljainen arvaus jota §V10 kieltää.
		return tulos.ok
			? { output: { ok: true, id: tulos.tapahtuma.id, alku: tulos.tapahtuma.alku, syy: null } }
			: { output: { ok: false, id: null, alku: null, syy: tulos.syy } };
	},
});

// ─────────────────── Toistuvan sarjan yksi kerta (T19) ───────────────────
//
// Kaksi erillistä työkalua eikä yhtä lippukentällistä: §R40 mittasi että malli valitsee kahdesta
// kirjoitustyökalusta oikean ja antaa oikeat argumentit, kun taas boolean-kenttä "peruttu" olisi
// helppo jättää pois — ja poisjätetty lippu tarkoittaisi hiljaa väärää operaatiota.
//
// Sarjan ja yhden kerran ero on **mallin päätös**, ei koodin (§C3): siksi ero näkyy työkalujen
// nimissä ja kuvauksissa, ja epäselvä tapaus ohjataan kysymykseen eikä oletukseen.

const KERTA_OHJE =
	'`sarja_id` on toistuvan tapahtuman rivin numero kalenterilistasta ja `kerta` on se ALKUPERÄINEN ' +
	'päivä jota muutos koskee (esim. 2026-03-21 tai 2026-03-21T10:00) — ei uusi aika. ' +
	'**Jos viestistä ei käy ilmi koskeeko muutos vain yhtä kertaa vai koko sarjaa, kysy ihmiseltä ' +
	'(kysy_ihmiselta) äläkä valitse puolesta.** Koko sarjan siirtoon käytä siirra_tapahtuma-työkalua.';

export const siirraYksiKerta = defineTool({
	name: 'siirra_yksi_kerta',
	description:
		'Siirrä toistuvasta sarjasta VAIN YKSI kerta uuteen aikaan, muut kerrat pysyvät ennallaan. ' +
		'Käytä tätä kun viesti koskee yhtä nimettyä kertaa ("ensi lauantain tanssi siirtyy sunnuntaille", ' +
		'"21.3. harjoitus onkin klo 12"). ' +
		KERTA_OHJE +
		' `alku` on kerran uusi aika. Palauttaa { ok, id, alku, syy }; ok=false tarkoittaa ettei mitään muutettu.',
	input: v.object({
		sarja_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
		kerta: v.pipe(v.string(), v.trim(), v.regex(ISO_AIKA, 'Käytä muotoa 2026-03-21 tai 2026-03-21T10:00.')),
		alku: v.pipe(v.string(), v.trim(), v.regex(ISO_AIKA, 'Käytä muotoa 2026-03-22T10:00 tai 2026-03-22.')),
		loppu: v.optional(
			v.pipe(v.string(), v.trim(), v.regex(ISO_AIKA, 'Käytä muotoa 2026-03-22T11:00 tai 2026-03-22.')),
		),
	}),
	output: v.object({
		ok: v.boolean(),
		id: v.nullable(v.number()),
		alku: v.nullable(v.string()),
		syy: v.nullable(v.string()),
	}),
	async run({ data, log }) {
		const tulos = poikkeaSarjastaPortista(haeKanta(), {
			sarjaId: data.sarja_id,
			kerta: data.kerta,
			alku: data.alku,
			loppu: data.loppu ?? null,
		});
		log.info(`siirra_yksi_kerta: sarja ${data.sarja_id} ${data.kerta} → ${tulos.ok ? data.alku : tulos.syy}`);
		return tulos.ok
			? { output: { ok: true, id: tulos.tapahtuma.id, alku: tulos.tapahtuma.alku, syy: null } }
			: { output: { ok: false, id: null, alku: null, syy: tulos.syy } };
	},
});

export const peruYksiKerta = defineTool({
	name: 'peru_yksi_kerta',
	description:
		'Peru toistuvasta sarjasta VAIN YKSI kerta kokonaan, muut kerrat jatkuvat normaalisti. ' +
		'Käytä tätä AINA kun yksi kerta jää väliin eikä sille tule korvaavaa aikaa: "on peruttu", ' +
		'"ei ole", "jää väliin", "ei pidetä". **Älä käytä siirra_yksi_kerta-työkalua perumiseen** — ' +
		'siirto tarvitsee uuden ajan, ja kerran siirtäminen omaan aikaansa ei muuta mitään. ' +
		KERTA_OHJE +
		' Koko sarjan päättämiseen tämä ei ole oikea työkalu. Palauttaa { ok, id, syy }.',
	input: v.object({
		sarja_id: v.pipe(v.number(), v.integer(), v.minValue(1)),
		kerta: v.pipe(v.string(), v.trim(), v.regex(ISO_AIKA, 'Käytä muotoa 2026-03-21 tai 2026-03-21T10:00.')),
	}),
	output: v.object({ ok: v.boolean(), id: v.nullable(v.number()), syy: v.nullable(v.string()) }),
	async run({ data, log }) {
		const tulos = poikkeaSarjastaPortista(haeKanta(), {
			sarjaId: data.sarja_id,
			kerta: data.kerta,
			alku: null,
		});
		log.info(`peru_yksi_kerta: sarja ${data.sarja_id} ${data.kerta} → ${tulos.ok ? 'peruttu' : tulos.syy}`);
		return tulos.ok
			? { output: { ok: true, id: tulos.tapahtuma.id, syy: null } }
			: { output: { ok: false, id: null, syy: tulos.syy } };
	},
});
