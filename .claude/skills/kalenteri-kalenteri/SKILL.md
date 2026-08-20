---
name: kalenteri-kalenteri
description: >
  Tapahtumamallin ja kalenteriviennin omistaja kalenteri-ja-huomio-appissa: tapahtumarivien
  muoto (ajallinen / koko päivä / monipäiväinen), tapahtumamuisti jonka malli näkee, muutosten
  kirjaus ja ICS/CalDAV-feed. Käytä kun kysytään "mistä malli tietää mitä kalenterissa jo on",
  "miksi siirto loi uuden tapahtuman", "lisää toistuvat tapahtumat", "tuota ICS", "miten
  aikavyöhyke", tai kun kalenteribackend vaihtuu (Google → Apple → CalDAV). Ei omista
  tunnistusta (kalenteri-parsinta) eikä kannan skeemaa (kalenteri-db).
---

# kalenteri-kalenteri

Kanta on kalenterin **totuus** (VISION §C2). ICS ja CalDAV ovat näkymiä, ja pilvikalenterit ovat
adaptereita — jos jokin niistä katoaa, tapahtumat eivät katoa.

Tämän domainin toinen, helposti unohtuva tehtävä: **tapahtumamuisti on tunnistuksen tärkein
apu.** *"Neuvola siirtyy 16.9"* ratkeaa katsomalla kenellä on neuvola kalenterissa. Siksi
tapahtumien haku on osa tätä skilliä eikä vain kirjoituspuolta.

## Toteutus tässä repossa

- **Taulut** `tapahtumat` + `tapahtuma_henkilot` (`migrations/001-alkuskeema.sql`).
  `laji ∈ {ajallinen, koko_paiva, monipaivainen}`, `alku`/`loppu` ovat `YYYY-MM-DD` tai
  `YYYY-MM-DDTHH:MM` — samat merkkijonot kuin gold-fixturessa, jotta vertailu ei tarvitse
  käännöskerrosta.
- **`src/tapahtumat.ts`** — luku- ja päivityspolku. `haeLahitapahtumat()` palauttaa tapahtumat
  **raakana** aikaikkunalta: id, otsikko, henkilöt, alku, loppu. Ei otsikkomatchausta, ei
  pisteytystä, ei karsintaa.
- **Kirjoitus kulkee `src/putki.ts`:n portin läpi** (§V1). Tämä moduuli tarjoaa päivitysfunktion,
  mutta se kutsutaan vasta kun portti on hyväksynyt.

## Miksi haku palauttaa kaiken eikä parasta osumaa

Mitattu 2026-08-18 (§R33, 3 ajoa × 8/8): kun malli saa kalenterin raakana, se osaa itse
päättää onko viesti muutos vai uusi tapahtuma, valita oikean rivin henkilön, päivän tai
kuukauden perusteella — **ja kysyä kun ehdokkaita on kaksi**. Koodin tekemä "paras osuma"
veisi juuri sen päätöksen jonka malli tekee paremmin, ja veisi myös kysymyksen: karsittu
ehdokaslista ei voi olla monitulkintainen, joten malli ei tiedä olevansa epävarma.

Sääntö: **jos kaksi tapahtumaa voisi olla se oikea, molemmat menevät mallille.** Testi joka
varmistaa tämän on tämän skillin tärkein.

## Aikaikkuna

Haku rajataan aikaikkunalla, koska koko kalenteri ei mahdu prompttiin ikuisesti. Ikkuna on
**mitattava valinta**: liian kapea pudottaa oikean tapahtuman pois (malli ei voi valita mitä se
ei näe), liian leveä täyttää promptin. Nykyinen oletus ±60 vrk viestin saapumispäivästä.
Kun ikkunaa muutetaan, aja `scripts/muutos-skenaariot.mjs` ja katso muuttuuko osumatarkkuus —
älä säädä lukua fiiliksellä.

## Verifiointi (tämän skillin oma)

1. **Kaksi samannimistä tapahtumaa palautuvat molemmat** — tämä on se testi joka estää
   karsinnan hiipimisen takaisin.
2. Haku ei koske prod-kantaan: `KALENTERI_DB_PATH` (`vitest.config.ts` pakottaa `:memory:`).
3. Päivitys ei luo uutta riviä: sama `id`, muuttunut `alku`, `muokattu_at` asetettu.
4. ICS-vienti (T8): tuotettu tiedosto läpäisee jäsentimen ja aikavyöhyke on Europe/Helsinki.

## Jos kalenteribackend vaihdetaan (Google → Apple → CalDAV)

Nämä pitää hoitaa **jokaisessa** backendissä, ja tämä lista on syy siihen että tämä skilli on
olemassa:

- **Toistosäännöt (RRULE)** — meidän `toistuva`-tieto on gold-fixturessa vapaana tekstinä
  ("viikoittain ke"); jokainen backend vaatii sen omassa muodossaan.
- **Koko päivän tapahtumat** — päättymispäivä on eksklusiivinen ICS:ssä (loppu = seuraava päivä),
  ja tämä on klassinen yhden päivän virhe.
- **Aikavyöhyke** — Europe/Helsinki, kesäaika. Naiivi UTC-muunnos siirtää tunnilla puolet vuodesta.
- **Idempotenssi** — sama tapahtuma ei saa monistua joka synkassa: vakaa UID kannan `id`:stä.
- **Poistot ja siirrot** — muutos on olemassa olevan rivin päivitys, ei uusi rivi + vanha jäljelle
  (vanha botti kaatui juuri tähän: duplikaatteja 4 kpl, §R15).
- **Värit / kalenterin valinta per henkilö** — mahdollista Googlessa, eri mekanismi Applessa.

## Konteksti-kuri

`src/putki.ts` (~560 r) ja `src/gemma.ts` (~650 r) luetaan **kohdennetusti**: `grep -n` ensin,
`sed -n 'A,Bp'` sitten. Skenaarioskriptien tuloste ohjataan tiedostoon ja siitä luetaan vain
yhteenveto (`... > /tmp/tulos.txt; tail -20 /tmp/tulos.txt`), ei raakadumppia kontekstiin.
