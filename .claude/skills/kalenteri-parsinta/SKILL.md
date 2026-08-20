---
name: kalenteri-parsinta
description: >
  Ajan ja tekstin deterministisen normalisoinnin omistaja kalenteri-ja-huomio-appissa:
  päivämäärät, kellonajat, viikkonumerot, vuosipäättely ja se putki joka vie viestin
  tapahtumaksi tai kysymykseksi. Käytä kun kysytään "miksi päivä meni väärin", "ensi torstai
  osui väärään viikkoon", "kellonaika luettiin päiväykseksi", "lisää tuki ilmaukselle X",
  "kytke koodinormalisointi pois ja vertaa Gemmaan", tai kun putken vaiheiden järjestys tai
  kevyt koodiportti kaipaa muutosta. Omistaa myös vastauksen "milloin tämä moduuli poistetaan"
  — se on suunniteltu korvattavaksi mallilla (VISION porras A4).
---

# kalenteri-parsinta

Tämä skilli omistaa **koodin osuuden ajasta ja putkesta** — sen osuuden joka on tarkoitus
kutistua. VISION:n autonomiaportaat sanovat suoraan että A4 siirtää ajan päättelyn mallille,
joten tämän domainin onnistuminen mitataan sillä kuinka **helppo se on kytkeä pois**, ei sillä
kuinka kattava se on.

Sääntö joka ohittaa muut: kun aika menee väärin, korjausjärjestys on **prompti → toolin muoto →
Fluen mekanismi → koodi** (VISION). Uusi regex on viimeinen keino, ei ensimmäinen.

## Toteutus tässä repossa

- **`src/aika.ts`** — puhdas funktio `normalisoiAika(ilmaus, viite) → Ajanjakso | null`.
  Ei kantaa, ei tilaa, ei Gemmaa. Yksi ajanilmaus sisään, ISO-aika ulos.
  - `viite` on **viestin saapumispäivä, ei ajohetki**. Sama viesti normalisoituu samoin vuoden
    päästäkin — ilman tätä eval ei ole toistettavissa.
  - `null` on kelvollinen vastaus (vrt. `unclear`, §C4): ilmauksessa ei ollut aikaa.
  - Palauttaa `kokopaiva`, `monipaivainen` ja `viikko` samoilla nimillä kuin gold-fixture, jotta
    vertailu ei tarvitse käännöskerrosta.
- **`roles/tunnista-aika.md` + `src/agents/tunnista-aika.ts`** — sama tehtävä mallille.
  Olemassa **vertailua varten**, ei tuotantopolkuna. Agentti täyttää promptiin kuluvan päivän,
  viikonpäivän ja viikkonumeron (§R5: ilman kuluvaa päivää vuodeton päiväys hajoaa).
- **`scripts/aika-vertailu.mjs`** — ajaa molemmat samalla gold-joukolla ja tulostaa erikseen
  päivä- ja kello-osumat. Tämä on se mittari jolla A4 avataan tai jätetään auki.

## Se yksi kohta joka oikeasti on vaikea

`9.9` on päiväys, `9.15` on kello, ja molemmat ovat "numero piste numero". Ratkaisu on
**kelvollisuus, ei arvaus**: `9.15` ei voi olla päiväys koska kuukautta 15 ei ole, `31.3.` ei voi
olla kello koska tuntia 31 ei ole. Aidosti kaksitulkintainen (`1.5`) ratkeaa päiväyksen hyväksi,
ellei `klo` tai aikaväli sano toisin.

Kaksi mitattua sudenkuoppaa (2026-08-18, taulukkotesti):

1. **Reunaehdot ovat pakollisia.** Ilman `(?<![\d.])` / `(?![\d.])` -vartijoita `11.2.2025`
   tuottaa "kellon" 2:20 keskeltä vuosilukua.
2. **Aikaväli syö oman alueensa.** `17.15-19.08` näyttää päiväykseltä 19.8. jos päiväyshaku ajaa
   koko tekstin yli — aikavälin peittämä kohta on suljettava pois päiväyshausta.

Loppupiste on valinnainen: aidoissa viesteissä on sekä `10.4.` että `16.4`.

## Vuosipäättely (§R5)

Vuodeton päiväys → **lähin tuleva**, paitsi enintään ~3 kk taaksepäin, joka jää menneisyyteen.
Perustelu on aidossa datassa: viesti 33 (*"Eero aloitti 16.4 kirjan lukemisen"*) saapui 17.4. ja
tarkoittaa eilistä — vuodella eteenpäin siirtäminen olisi pahempi virhe kuin muutaman päivän
menneisyys. Vanha botti kaatui vastakkaiseen suuntaan: se kirjasi tulevan päiväyksen
menneisyyteen, eikä menneisyyteen kirjattu tapahtuma muistuta mistään.

## Mitä tämä EI tee

- **Ei etsi ajanilmauksia vapaasta tekstistä** eikä päätä mikä niistä on tapahtuma. Viesti 26
  mainitsee kolme päivättyä asiaa joista vain yksi on tapahtuma (§R18) — eroa ei näe
  ajanilmauksesta, vaan se on tulkintaa ja kuuluu mallille (§C3).
- **Ei pisteytä eikä karsi ehdokkaita** mallin puolesta.
- **Ei tunne kantaa.** Kirjoitus kulkee koodiportin kautta (§V1), joka on putken, ei tämän
  moduulin, vastuulla.

Jos tämä moduuli alkaa kasvaa kohti "ymmärtää viestin", se on merkki siitä että työ kuuluu
mallille — ja silloin oikea liike on avata porras, ei lisätä regexiä.

## Verifiointi (tämän skillin oma)

1. **Taulukkotesti aidoista viesteistä**: `tests/aika.test.ts`. Jokainen rivi on poimittu
   `tests/fixtures/vanhat-viestit.json`:sta — ilmaus, viestin saapumispäivä, gold-aika.
   **Keksittyjä tapauksia ei lisätä.** Jos tapaus ei ole goldissa, se ei ole taulukossa.
2. **Ei verkkoa, ei kantaa**: `src/aika.ts` on puhdas, joten sen testi ajaa ilman `GEMMA_STUB`ia
   ja ilman kantaa. Jos testi alkaa tarvita jompaakumpaa, moduuli on vuotanut.
3. **Vertailu malliin ennen kuin regexiä lisätään**: `node --experimental-strip-types
   scripts/aika-vertailu.mjs`. Jos malli osaa tapauksen jonka koodi ei osaa, kysymys ei ole
   "mikä regex puuttuu" vaan "kannattaako tämä kohta enää tehdä koodilla".
4. Uusi ilmaustyyppi = uusi rivi taulukkoon **ennen** korjausta, ei jälkeen.

## Mitattu tilanne 2026-08-18 (T5)

Gold-joukko, 14 viestiä joissa tasan yksi tapahtuma, koodi ja malli samalla syötteellä ja samalla
viitepäivällä (`docs/mittaukset/t5-aika-vertailu.json`):

| | päivä oikein | kello oikein |
|---|---|---|
| koodi (`src/aika.ts`, koko viesti syötteenä) | 14/14 | 12/14 |
| malli (`gemma4-26b`, 3 ajoa) | 13, 12, 12 | 13, 12, 12 |

**Tasapeli, eri vikaprofiililla.** Koodi hävisi kaksi kellonaikaa siksi että se sai koko viestin
eikä rajattua ilmausta — hand-poimitulla ilmauksella molemmat menevät oikein (taulukkotesti).
Malli hävisi viikonpäivälaskennassa (*"La klo 12"* torstaina → valitsi saman päivän) ja
menneisyyteen kirjatussa merkinnässä (viesti 33, 2/3 ajossa väärin).

**Johtopäätös:** koodi ei ole mallia parempi, mutta se on **toistettava** — sama syöte antaa aina
saman tuloksen, ja mallilla oli 12–13/14 hajontaa samalla promptilla. A4 ei aukea tämän luvun
perusteella automaattisesti; kun se avataan, tämä moduuli jää vertailukohdaksi eikä sitä poisteta
ennen kuin malli voittaa sen mitattuna.

## Jos putken vaiheistus vaihdetaan

Putki on `teksti → normalisointi → henkilöehdokkaat → Gemma → kevyt portti → tapahtuma tai
kysymys`. Vaiheiden siirtäminen mallille (A2–A5) tarkoittaa aina samat kolme asiaa:

1. Vaihe muuttuu **tooliksi** jonka malli saa kutsua, ei funktioksi jota koodi kutsuu ensin.
2. Vertailumittaus ajetaan **ennen ja jälkeen** samalla gold-joukolla — muuten ei tiedetä
   siirtyikö kyky vai hävisikö se.
3. Poistettu koodi jää repoon vertailukohdaksi kunnes malli on voittanut sen kahdesti.

Kevyt portti (§V1) ei siirry mallille missään portaassa: se estää mahdottoman (päivä on
kelvollinen, viittaus osoittaa olemassa olevaan riviin) eikä arvostele tulkintaa.
