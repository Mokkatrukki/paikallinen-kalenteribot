# T10 kierros 4 — monitapahtumaisten tapahtumamäärä (§R83: 24/48)

## 1. Havaittu ongelma

`docs/mittaukset/`-lähtötaso sanoo monitapahtumaisilla viesteillä "tapahtumamäärä oikein 24/48".
Luku on peräisin `scripts/t9-eval.mjs`:stä, jossa mittari on:

```js
tapahtumamaara_oikein: rivit.length === 1,
```

Se on **kiinteä 1** riippumatta siitä montako tapahtumaa gold odottaa. Gold-joukon
`monta-tapahtumaa`-viestit odottavat 2, 3, 4, 5 ja 6 tapahtumaa (10 viestiä, id 6, 7, 13, 14, 17,
19, 26, 29, 31, 36). Mittari siis merkitsee oikean 6 tapahtuman poiminnan virheeksi ja
väärän yhden tapahtuman poiminnan oikeaksi.

Sama koskee aika- ja otsikkomittareita: ne lukevat vain `rivit[0]`:n ja vertaavat sitä
`gold.tapahtumat[0]`:aan, eli 5/6 tapahtumasta jää mittaamatta.

## 2. Hypoteesi

**H1 (mittari):** §R83:n 24/48 ei mittaa mallin kykyä vaan mittarin rajoitetta. Ennuste: kun
mittari korjataan vertaamaan gold-määrään, monitapahtumaisten luku **muuttuu** — kumpaan suuntaan
tahansa. Jos se paranee, aiempi luku oli pessimistinen; jos huononee, malli tuotti oikean määrän
harvemmin kuin luultiin ja "1 tapahtuma" oli mittarin antama ilmainen piste.

**H2 (malli):** korjatun mittarin jälkeen jäljelle jäävä virhe on **alipoiminta** — malli
tuottaa yhden rivin monen sijaan, koska mikään promptissa ei kerro että yksi viesti voi tuottaa
monta tapahtumaa. Ennuste: virheellisten ajojen `tapahtumia` on tyypillisesti 1 vaikka gold on
2–6.

Vasta H1 mitattuna päätetään promptimuutos. Mittarin korjaus ei ole koodiportti mallille: se ei
muuta mitään mitä malli näkee, vain sen mitä me luemme (Oppi 38 — mittausjoukko ja mittari ovat
osa mittaustulosta).

## 3. Muutos

- `scripts/t9-eval.mjs`: `tapahtumamaara_oikein` = `rivit.length === gold.tapahtumat.length`;
  aika- ja otsikkomittarit lasketaan **joukkona** (montako gold-tapahtumaa löytyi kannasta
  alkuajan perusteella), ei `[0]`-vertailuna.
- Promptimuutos (`roles/*.md`) päätetään vasta H1:n mittauksen jälkeen.

## 4. Toteutunut vs. ennustettu

**H1 toteutui vahvasti.** Korjatulla mittarilla sama malli ja sama prompti: 6/10 viestiä oikea
tapahtumamäärä, 23/26 gold-alkuaikaa löytyi. Vanha luku (24/48) oli mittarin, ei mallin.

**H2 kumoutui.** Ennustin alipoimintaa. Todellisuudessa vakaa virhe on **ylipoiminta**: id 6
tuotti 7/9/7 riviä gold-odotuksen 3 sijaan laajentamalla uintiviikon lukujärjestyksen päivä- ja
tuntiriveiksi. Alipoimintaa esiintyi vain viestillä jonka gold sisältää viikkotasoisia
tapahtumia, joita tapahtumamalli ei osaa ilmaista.

**Promptimuutos ei tuottanut mitattavaa eroa** (5/10 vs 6/10, toistoajo 6/10 → kohinaa) ja
peruttiin. Kolmen ajon vertailu paljasti että viestikohtainen hajonta on suuri vaikka summa on
vakaa — kirjattu Oppi 44:ksi.

**Seuraava askel** ei ole promptissa vaan tapahtumamallissa: nimetty monipäiväinen jakso jolla on
sisäinen ohjelma tarvitsee esitysmuodon, muuten malli purkaa sen riveiksi (Oppi 46).
