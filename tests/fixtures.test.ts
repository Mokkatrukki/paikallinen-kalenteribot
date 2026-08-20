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
