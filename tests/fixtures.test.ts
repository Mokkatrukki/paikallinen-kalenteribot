import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const LUOKAT = ['yksi-tapahtuma', 'monta-tapahtumaa', 'muutos', 'ei-tapahtuma', 'kuva'] as const;

const fixture = JSON.parse(
  readFileSync(join(process.cwd(), 'tests/fixtures/vanhat-viestit.json'), 'utf8'),
);

describe('vanhat-viestit.json (T2 gold-fixture)', () => {
  it('sisältää R7:n mukaiset määrät', () => {
    expect(fixture.viestit).toHaveLength(37);
    expect(fixture.yhteenveto.vanhan_tapahtumia).toBe(54);
    expect(fixture.viestit.filter((v: any) => v.tyyppi === 'image')).toHaveLength(9);
    expect(fixture.viestit.filter((v: any) => v.tyyppi === 'text')).toHaveLength(28);
  });

  it('jokaisella viestillä on kelvollinen gold-luokka', () => {
    for (const v of fixture.viestit) {
      expect(LUOKAT, `viesti ${v.id}`).toContain(v.gold.luokka);
      expect(typeof v.gold.huom, `viesti ${v.id}`).toBe('string');
      expect(Array.isArray(v.gold.henkilot), `viesti ${v.id}`).toBe(true);
      expect(['eksplisiittinen', 'paateltava', 'unclear']).toContain(v.gold.henkilo_varmuus);
    }
  });

  it('kaikki kuvaviestit on luokiteltu kuvaksi ja päinvastoin', () => {
    for (const v of fixture.viestit) {
      expect(v.gold.luokka === 'kuva', `viesti ${v.id}`).toBe(v.tyyppi === 'image');
    }
  });

  it('duplikaatit on merkitty ja osoittavat aiempaan viestiin (R15)', () => {
    const dupit = fixture.viestit.filter((v: any) => v.gold.duplikaatti_of !== null);
    expect(dupit.map((v: any) => v.id).sort((a: number, b: number) => a - b)).toEqual([2, 9, 14, 31]);
    for (const v of dupit) expect(v.gold.duplikaatti_of).toBeLessThan(v.id);
  });

  it('gold-henkilöt viittaavat vain perheen jäseniin', () => {
    const nimet = new Set(fixture.henkilot.map((h: any) => h.nimi));
    expect(nimet).toEqual(new Set(['Aatos', 'Eero', 'Sanna', 'Nelli']));
    for (const v of fixture.viestit) {
      for (const n of v.gold.henkilot) expect(nimet, `viesti ${v.id}`).toContain(n);
    }
  });

  it('unclear-henkilövarmuus tarkoittaa tyhjää henkilölistaa (C4/V5)', () => {
    for (const v of fixture.viestit) {
      if (v.gold.henkilo_varmuus === 'unclear') expect(v.gold.henkilot, `viesti ${v.id}`).toEqual([]);
      else expect(v.gold.henkilot.length, `viesti ${v.id}`).toBeGreaterThan(0);
    }
  });

  it('muutosviesteillä on kohde eikä uusia tapahtumia (R9)', () => {
    const muutokset = fixture.viestit.filter((v: any) => v.gold.luokka === 'muutos');
    expect(muutokset).toHaveLength(2);
    for (const v of muutokset) {
      expect(v.gold.kohde_tapahtuma, `viesti ${v.id}`).toBeTruthy();
      expect(v.gold.muutokset, `viesti ${v.id}`).toBeTruthy();
      expect(v.gold.tapahtumat, `viesti ${v.id}`).toEqual([]);
    }
  });

  it('monta-tapahtumaa tarkoittaa >1 gold-tapahtumaa paitsi duplikaatilla', () => {
    for (const v of fixture.viestit) {
      if (v.gold.luokka !== 'monta-tapahtumaa' || v.gold.duplikaatti_of !== null) continue;
      expect(v.gold.tapahtumat.length, `viesti ${v.id}`).toBeGreaterThan(1);
    }
  });

  it('vanhan botin tulos on erillään goldista eikä ole tyhjä', () => {
    for (const v of fixture.viestit) expect(Array.isArray(v.vanha.tapahtumat), `viesti ${v.id}`).toBe(true);
    const kaikki = fixture.viestit.reduce((n: number, v: any) => n + v.vanha.tapahtumat.length, 0);
    expect(kaikki).toBe(54);
  });

  it('R13: vanha jätti valtaosan tapahtumista ilman henkilöä — gold ei toista sitä', () => {
    const vanhaIlman = fixture.viestit.flatMap((v: any) => v.vanha.tapahtumat).filter((t: any) => t.henkilot.length === 0);
    expect(vanhaIlman.length).toBe(33); // R13: 33/54
    // Nelli puuttui vanhasta kokonaan, goldissa hän esiintyy
    const vanhanTyyne = fixture.viestit.flatMap((v: any) => v.vanha.tapahtumat).filter((t: any) => t.henkilot.includes('Nelli'));
    expect(vanhanTyyne).toHaveLength(0);
    const goldinTyyne = fixture.viestit.filter((v: any) => v.gold.henkilot.includes('Nelli'));
    expect(goldinTyyne.length).toBeGreaterThan(0);
  });
});

/**
 * V7 §T72. Gold-ajelehtiminen on fixtureiden vaarallisin virhemuoto: jos odotus ja viestiteksti
 * eroavat, mittaus rikkoutuu hiljaa eikä yksikään testi kaadu. Nämä tarkistukset pitävät
 * määräpäivä-goldin ja sen §C2-ansatapaukset kiinni toisissaan.
 */
const maarapaiva = JSON.parse(
  readFileSync(join(process.cwd(), 'tests/fixtures/maarapaiva-viestit.json'), 'utf8'),
);

describe('maarapaiva-viestit.json (V7 gold-fixture)', () => {
  it('yhteenveto vastaa tapausten todellista sisältöä', () => {
    expect(maarapaiva.tapaukset).toHaveLength(maarapaiva.yhteenveto.tapauksia);
    const tapahtumia = maarapaiva.tapaukset.reduce(
      (n: number, t: any) => n + t.gold.tapahtumat.length,
      0,
    );
    expect(tapahtumia).toBe(maarapaiva.yhteenveto.gold_tapahtumia);
  });

  it('jokaisella tapauksella on kelvollinen gold-luokka ja perustelu', () => {
    for (const t of maarapaiva.tapaukset) {
      expect(LUOKAT, `tapaus ${t.id}`).toContain(t.gold.luokka);
      expect(typeof t.gold.huom, `tapaus ${t.id}`).toBe('string');
      expect(['eksplisiittinen', 'paateltava', 'unclear']).toContain(t.gold.henkilo_varmuus);
      expect(t.gold.tapahtumat.length, `tapaus ${t.id}`).toBeGreaterThan(0);
    }
  });

  // §V52: määräpäivä ja tapahtumapäivä ovat kaksi riviä, eivät rivi ja sen kuvaus.
  it('kouluvalokuvaus odottaa kaksi riviä eri päiville', () => {
    const t = maarapaiva.tapaukset.find((t: any) => t.nimi === 'kouluvalokuvaus');
    expect(t.gold.tapahtumat).toHaveLength(2);
    const paivat = t.gold.tapahtumat.map((e: any) => e.alku);
    expect(new Set(paivat).size).toBe(2);
    expect(paivat).toContain('2026-09-16');
    expect(paivat).toContain('2026-09-18');
  });

  // §V54: toimintaohje on sen rivin kuvauksessa jolla työ tehdään, ei toisen rivin.
  it('määräpäivärivi kantaa koodin ja linkin, kuvauspäivä ei', () => {
    const t = maarapaiva.tapaukset.find((t: any) => t.nimi === 'kouluvalokuvaus');
    const maara = t.gold.tapahtumat.find((e: any) => e.alku === '2026-09-16');
    const kuvaus = t.gold.tapahtumat.find((e: any) => e.alku === '2026-09-18');
    expect(maara.kuvaus_sisaltaa).toEqual(expect.arrayContaining(['23:59']));
    expect(maara.kuvaus_sisaltaa.length).toBeGreaterThan(1);
    expect(kuvaus.kuvaus_sisaltaa).toBeUndefined();
    // Kellonaika kuuluu kuvaukseen, ei alku-kenttään (R215).
    expect(maara.alku).not.toContain('T');
    expect(maara.kokopaiva).toBe(true);
  });

  // §V53: ansatapaukset ovat mittari, eivät täytettä — ilman niitä sääntö voi ylikorjata.
  it('§C2-ansatapaukset ovat mukana eikä niissä ole määräpäivärivi', () => {
    const ansat = maarapaiva.tapaukset.filter((t: any) => t.nimi !== 'kouluvalokuvaus');
    expect(ansat).toHaveLength(maarapaiva.yhteenveto.ansatapauksia);
    for (const t of ansat) {
      for (const e of t.gold.tapahtumat) {
        expect(e.otsikko.toLowerCase(), `tapaus ${t.id}`).not.toContain('päättyy');
        expect(e.otsikko.toLowerCase(), `tapaus ${t.id}`).not.toContain('ilmoittautuminen');
      }
    }
  });

  it('gold-tapahtumien odotetut sisällöt löytyvät viestin tekstistä', () => {
    for (const t of maarapaiva.tapaukset) {
      for (const e of t.gold.tapahtumat) {
        for (const pala of e.kuvaus_sisaltaa ?? []) {
          expect(t.teksti, `tapaus ${t.id}: "${pala}"`).toContain(pala);
        }
      }
    }
  });

  it('gold-henkilöt viittaavat vain perheen jäseniin', () => {
    const nimet = new Set(fixture.henkilot.map((h: any) => h.nimi));
    for (const t of maarapaiva.tapaukset) {
      for (const h of t.gold.henkilot) expect(nimet, `tapaus ${t.id}`).toContain(h);
    }
  });
});
