import { describe, expect, it } from 'vitest';
import { normalisoiAika, poimiKellot, viitePaiva, type Ajanjakso } from '../src/aika.ts';

/**
 * Taulukko on poimittu `tests/fixtures/vanhat-viestit.json`:n aidoista viesteistä: `ilmaus` on
 * se pätkä jonka malli osoittaa tapahtumalle, `viite` on viestin saapumispäivä ja `odotettu`
 * on gold-tapahtuman aika. Keksittyjä ilmauksia ei ole — jos tapaus ei ole goldissa, se ei ole
 * tässä taulukossa.
 */
type Tapaus = { viesti: number; ilmaus: string; viite: string; odotettu: Ajanjakso };

const TAPAUKSET: Tapaus[] = [
	{
		viesti: 1,
		ilmaus: 'Sunnuntaina uimaan 12.00-14.00',
		viite: '2026-02-05',
		odotettu: { alku: '2026-02-08T12:00', loppu: '2026-02-08T14:00' },
	},
	{
		viesti: 6,
		ilmaus: 'Maanantaina 9.2. käymme luistelemassa',
		viite: '2026-02-06',
		odotettu: { alku: '2026-02-09', kokopaiva: true },
	},
	{
		viesti: 6,
		ilmaus: 'ensi viikon keskiviikkona 11.2. hiihtojakso alkaa',
		viite: '2026-02-06',
		odotettu: { alku: '2026-02-11', kokopaiva: true },
	},
	{
		viesti: 6,
		ilmaus: 'uintiviikko 16.2.-20.2.',
		viite: '2026-02-06',
		odotettu: { alku: '2026-02-16', loppu: '2026-02-20', kokopaiva: true, monipaivainen: true },
	},
	{
		viesti: 11,
		ilmaus: 'Kaverit kylään su 16-17',
		viite: '2026-02-07',
		odotettu: { alku: '2026-02-08T16:00', loppu: '2026-02-08T17:00' },
	},
	{
		viesti: 13,
		ilmaus: '17.2. klo 18',
		viite: '2026-02-10',
		odotettu: { alku: '2026-02-17T18:00' },
	},
	{
		// Iso alkukirjain kellossa ("Klo 16") on aidosta viestistä, ei siistitty pois.
		viesti: 13,
		ilmaus: '27.2. Klo 16',
		viite: '2026-02-10',
		odotettu: { alku: '2026-02-27T16:00' },
	},
	{
		viesti: 16,
		ilmaus: 'laskiaistiistaina 17.2. klo: 8.30-9.30',
		viite: '2026-02-12',
		odotettu: { alku: '2026-02-17T08:30', loppu: '2026-02-17T09:30' },
	},
	{
		viesti: 17,
		ilmaus: 'lauantai klo 11.30 - 18.30 : 14.3',
		viite: '2026-02-12',
		odotettu: { alku: '2026-03-14T11:30', loppu: '2026-03-14T18:30' },
	},
	{
		viesti: 19,
		ilmaus: 'MA koulu alkaa 9.00',
		viite: '2026-02-16',
		odotettu: { alku: '2026-02-16T09:00' },
	},
	{
		// §R5: vuodeton päiväys menneisyyteen oli vanhan botin virhe. Tässä 27.2. on tulossa.
		viesti: 20,
		ilmaus: 'Perjantaina 27.2. hiihtoretki klo 9-12',
		viite: '2026-02-19',
		odotettu: { alku: '2026-02-27T09:00', loppu: '2026-02-27T12:00' },
	},
	{
		viesti: 21,
		ilmaus: 'Koe on ensi torstaina 26.2.',
		viite: '2026-02-20',
		odotettu: { alku: '2026-02-26', kokopaiva: true },
	},
	{
		viesti: 22,
		ilmaus: 'La klo 12 pidetään Marjan kans palaveri',
		viite: '2026-02-26',
		odotettu: { alku: '2026-02-28T12:00' },
	},
	{
		viesti: 25,
		ilmaus: 'Huomenna 10-15 makkaranpaistoa jäällä',
		viite: '2026-03-05',
		odotettu: { alku: '2026-03-06T10:00', loppu: '2026-03-06T15:00' },
	},
	{
		viesti: 26,
		ilmaus: 'ensi maanantaille 16.3.',
		viite: '2026-03-10',
		odotettu: { alku: '2026-03-16', kokopaiva: true },
	},
	{
		// §R20: vanha kirjasi tästä 1.4. klo 12:45 — sekä päivä että kello keksittiin.
		viesti: 27,
		ilmaus: 'ti 31.3. klo 12 Nellin vasu',
		viite: '2026-03-16',
		odotettu: { alku: '2026-03-31T12:00' },
	},
	{
		viesti: 29,
		ilmaus: 'Matikan koe 10.4.',
		viite: '2026-04-05',
		odotettu: { alku: '2026-04-10', kokopaiva: true },
	},
	{
		// Menneisyys on oikea vastaus: viesti kirjaa jo tapahtuneen ("aloitti 16.4").
		viesti: 33,
		ilmaus: 'Eero aloitti 16.4 kirjan lukemisen',
		viite: '2026-04-17',
		odotettu: { alku: '2026-04-16', kokopaiva: true },
	},
	{
		viesti: 34,
		ilmaus: 'ensi viikon tiistaina 28.4. vappunaamiaisia',
		viite: '2026-04-23',
		odotettu: { alku: '2026-04-28', kokopaiva: true },
	},
	{
		viesti: 36,
		ilmaus: '17.15-19.08 viikottain keskiviikkona niittypuistossa',
		viite: '2026-04-29',
		odotettu: { alku: '2026-04-29T17:15', loppu: '2026-04-29T19:08' },
	},
	{
		viesti: 36,
		ilmaus: 'perjantaina 16.15-17.45 lehtomäen koulun kenttä',
		viite: '2026-04-29',
		odotettu: { alku: '2026-05-01T16:15', loppu: '2026-05-01T17:45' },
	},
	{
		viesti: 37,
		ilmaus: 'torstaina 21.5. klo 7.30-9.00',
		viite: '2026-04-30',
		odotettu: { alku: '2026-05-21T07:30', loppu: '2026-05-21T09:00' },
	},
];

describe('normalisoiAika — taulukko aidoista viesteistä', () => {
	for (const t of TAPAUKSET) {
		it(`#${t.viesti} "${t.ilmaus}" (${t.viite})`, () => {
			expect(normalisoiAika(t.ilmaus, t.viite)).toEqual(t.odotettu);
		});
	}
});

describe('viikkonumerot', () => {
	it('poimii viikon ilman päivää — päivää ei keksitä', () => {
		// Viesti 7: "hiihtolomaviikot 9, 11 ja 12" → viikko on ainoa tieto joka viestissä on.
		expect(normalisoiAika('viikolla 9', '2026-02-06')).toEqual({ viikko: 9, kokopaiva: true });
		expect(normalisoiAika('vk 11', '2026-02-06')).toEqual({ viikko: 11, kokopaiva: true });
	});

	it('viikko ja päiväys yhdessä: päiväys ratkaisee, viikko säilyy tietona', () => {
		expect(normalisoiAika('viikolla 8 keskiviikkona 18.2.', '2026-02-06')).toEqual({
			alku: '2026-02-18',
			kokopaiva: true,
			viikko: 8,
		});
	});
});

describe('kellon ja päiväyksen erottaminen', () => {
	it('tunnistaa kellon kun luku ei voi olla päiväys', () => {
		expect(poimiKellot('8.15-9.15')).toEqual({
			alku: { tunti: 8, minuutti: 15 },
			loppu: { tunti: 9, minuutti: 15 },
		});
		expect(poimiKellot('klo 18')).toEqual({ alku: { tunti: 18, minuutti: 0 } });
		expect(poimiKellot('hae herkut 15.30')).toEqual({ alku: { tunti: 15, minuutti: 30 } });
	});

	it('ei lue päiväystä kelloksi', () => {
		// `10.4.` on huhtikuun 10., ei klo 10:04 — tämä on se kohta jossa naiivi regex kaatuu.
		expect(poimiKellot('Matikan koe 10.4.')).toBeNull();
		expect(normalisoiAika('Matikan koe 10.4.', '2026-04-05')).toEqual({
			alku: '2026-04-10',
			kokopaiva: true,
		});
	});

	it('ei lue päiväysväliä kelloväliksi', () => {
		expect(poimiKellot('16.2.-20.2.')).toBeNull();
	});
});

describe('vuosipäättely (§R5)', () => {
	it('vuodeton päiväys menee tulevaisuuteen vuodenvaihteen yli', () => {
		expect(normalisoiAika('9.1.', '2026-12-20')).toEqual({ alku: '2027-01-09', kokopaiva: true });
	});

	it('juuri mennyt päiväys pysyy menneisyydessä eikä hyppää vuodella', () => {
		expect(normalisoiAika('16.4', '2026-04-17')).toEqual({ alku: '2026-04-16', kokopaiva: true });
	});

	it('kirjoitettu vuosi voittaa päättelyn', () => {
		expect(normalisoiAika('11.2.2025', '2026-02-06')).toEqual({
			alku: '2025-02-11',
			kokopaiva: true,
		});
	});
});

describe('suhteelliset päivät', () => {
	it('viikonpäivä ilman päiväystä → seuraava esiintymä', () => {
		// to 5.2. → "sunnuntaina" on 8.2., ei edellinen sunnuntai.
		expect(normalisoiAika('sunnuntaina', '2026-02-05')?.alku).toBe('2026-02-08');
	});

	it('tänään on kelvollinen tulos kun viikonpäivä osuu viitteeseen', () => {
		// ma 16.2., "MA" → tänään, ei ensi maanantai (viesti 19 on tämän viikon aikataulu).
		expect(normalisoiAika('MA koulu alkaa', '2026-02-16')?.alku).toBe('2026-02-16');
	});

	it('"ensi" siirtää seuraavaan kalenteriviikkoon', () => {
		// pe 20.2. → "ensi torstaina" = 26.2. (seuraavan viikon torstai).
		expect(normalisoiAika('ensi torstaina', '2026-02-20')?.alku).toBe('2026-02-26');
	});

	it('huomenna ja tänään', () => {
		expect(normalisoiAika('huomenna', '2026-03-05')?.alku).toBe('2026-03-06');
		expect(normalisoiAika('tänään klo 16', '2026-02-27')?.alku).toBe('2026-02-27T16:00');
	});
});

describe('null on kelvollinen vastaus (§C4)', () => {
	it('ilmaus ilman aikaa → null, ei arvausta', () => {
		expect(normalisoiAika('Muistutus hae herkut', '2026-02-13')).toBeNull();
		expect(normalisoiAika('', '2026-02-13')).toBeNull();
		expect(normalisoiAika('ohjeet Wilmassa', '2026-04-05')).toBeNull();
	});
});

describe('viite on viestin saapumispäivä, ei ajohetki', () => {
	it('sama viesti normalisoituu samoin riippumatta siitä milloin ajetaan', () => {
		const a = normalisoiAika('sunnuntaina 12.00-14.00', '2026-02-05 13:05:47');
		const b = normalisoiAika('sunnuntaina 12.00-14.00', new Date(2026, 1, 5, 23, 59));
		expect(a).toEqual(b);
		expect(a?.alku).toBe('2026-02-08T12:00');
	});

	it('hyväksyy sekä Date-olion että kannan aikaleimamuodon', () => {
		expect(viitePaiva('2026-02-05 13:05:47').getDate()).toBe(5);
		expect(() => viitePaiva('ei-päivä')).toThrow(/Kelvoton viitepäivä/);
	});
});
