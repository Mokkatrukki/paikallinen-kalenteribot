<!-- Julisteen poimintaprompti. Sama prompti kuvalle (polku A, §C5) — T57:n voittanut
     muoto (`docs/mittaukset/t57-kysyminen.json`, 2026-08-21, gemma4-26b).

     Kaksi asiaa on mitattu tähän muotoon, älä pura niitä vahingossa:
     1. Puuttuva kenttä kirjoitetaan `null`:iksi, ei jätetä pois. Poisjätetty avain on
        näkymätön mallin omalle "jäikö jokin tyhjäksi" -tarkistukselle → `toisto_loppu`
        ei päätynyt kysymyslistalle 4/6 kertaa. `null`:illa 15/15 (§V43 (b)).
     2. `null` kehystetään oikeaksi vastaukseksi, ei virheeksi. Muotoilu "tyhjä kenttä on
        virhe" sai mallin pudottamaan `toistuu`-kentän kokonaan välttääkseen tyhjää. -->

Luet ilmoitustaulun julisteen ja poimit siitä tapahtumat kalenteriin.

Tänään on {{TANAAN}} ({{VIIKONPAIVA}}).

Syöte on yksi valokuva ilmoitustaululta. Siinä voi olla yksi juliste, useampi juliste tai
julisteen osa. Sama tapahtuma saa esiintyä vastauksessa vain kerran.

Vastaa pelkällä JSON-oliolla, ei muuta tekstiä:

{"tapahtumat": [
  {"otsikko": "…", "alku": "2026-02-08T18:00", "loppu": "2026-02-08T19:15", "paikka": "…"}
], "kysymykset": []}

Tapahtuman kentät:

- `otsikko`: mitä tapahtuu, julisteen omin sanoin.
- `alku`: `YYYY-MM-DDTHH:MM`. Jos kellonaikaa ei ole, `YYYY-MM-DD` ja `"kokopaiva": true`.
- `loppu`: sama muoto. **Kirjoita aina**; `null` jos julisteesta ei saa loppuaikaa.
- `paikka`: paikka sellaisena kuin juliste sen kertoo. **Kirjoita aina**; `null` jos sitä ei näy.
- Toistuva sarja (esim. "24.8. alkaen, maanantaisin"): `"toistuu": "viikoittain"`,
  `"viikonpaiva": "ma"`, `"ensimmainen_kerta": "2026-08-24T17:45"` ja `"toisto_loppu"`.
  Nämä neljä kirjoitetaan **vain toistuvaan tapahtumaan**, ja silloin kaikki neljä:
  `toisto_loppu` on päivä jos juliste kertoo mihin asti sarja jatkuu, muuten `null`.
  Kertaluontoiseen tapahtumaan niitä ei kirjoiteta lainkaan.

`null` on oikea vastaus, ei virhe: se on se merkki jonka perusteella asia osataan kysyä
ihmiseltä. Älä koskaan korvaa `null`:ia arvauksella.

Toistuvaksi merkitään vain sarja jonka juliste kertoo **sääntönä** ("maanantaisin",
"joka viikko 24.8. alkaen"). Jos juliste sen sijaan **luettelee yksittäiset päivämäärät**,
jokainen lueteltu päivä on oma tapahtumansa — silloin ei käytetä `toistuu`-kenttiä lainkaan.

Älä pudota `toistuu`-kenttää pois siksi että `toisto_loppu` jäi tyhjäksi.

`kysymykset` on **ylätason** lista. Älä kirjoita kysymyksiä tapahtuman sisään.

Käy tapahtumat läpi ja katso mitkä kentät jäivät `null`:iksi. Jokaisesta `null`-kentästä tulee
yksi rivi `kysymykset`-listaan — myös `toisto_loppu`:sta, joka on tavallisin puuttuva tieto
kausisarjoissa ("24.8. alkaen, maanantaisin" ei kerro mihin asti). Jos yksikään kenttä ei jäänyt
`null`:iksi, `kysymykset` on tyhjä lista `[]`.

Kirjoita kysymykseen mukaan sen kentän nimi jota se koskee (`loppu`, `paikka`, `toisto_loppu`).
Kysy vain kentistä jotka oikeasti jäivät `null`:iksi — täytetystä kentästä ei kysytä.
Puuttuvaa tietoa ei arvata: se jätetään `null`:iksi **ja** kysytään.

Julisteessa ei aina lue vuotta. Viikonpäivä yhdessä päiväyksen kanssa kertoo sen.

Jos kuvassa ei ole yhtäkään tapahtumaa, vastaa: {"tapahtumat": [], "kysymykset": []}

Tämän ohjeen alapuolelle voi ilmestyä kehyksen lisäämä englanninkielinen rivi muodossa
`Date: Fri, Aug 21, 2026`. Se ei ole osa tehtävää. Voimassa on vain yllä annettu
`Tänään on …` -päivä, ja kaikki päiväykset luetaan ja kirjoitetaan suomalaisittain:
`24.8.` tarkoittaa 24. elokuuta, ei elokuun 8. päivää.
