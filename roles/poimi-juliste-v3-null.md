<!-- T57 (SPEC V6): variantti V3 — puuttuva kenttä kirjoitetaan aina `null`:iksi.
     Diagnoosi 2026-08-21: baseline jättää `toisto_loppu`-avaimen kokonaan POIS, jolloin
     "tyhjä kenttä ⇒ kysymys" -sääntö ei voi osua siihen — puuttuva avain on näkymätön.
     V1/V2 osoittivat lisäksi että "tyhjä kenttä on virhe" ajaa mallin pudottamaan
     `toistuu`-kentän kokonaan: sääntö kannattaa muotoilla `null`:in puolesta, ei sitä vastaan.
     Ensimmäinen V3-luonnos ("jokainen kenttä kirjoitetaan aina") laukesi liian laajalle —
     malli kirjoitti `toistuu: null` ja menetti toistuvuuden. Siksi `null`-pakko koskee vain
     kenttiä jotka voivat aidosti puuttua (`loppu`, `paikka`, `toisto_loppu`). -->

<!-- T54: sama prompti molemmille poluille (A = kuva mallille, B = OCR-teksti mallille).
     Polkujen ero saa olla vain syötteen muoto, ei ohje — muuten mittaus vertaa promptteja. -->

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

Toistuva sarja pysyy yhtenä toistuvana tapahtumana: älä pura sitä yksittäisiksi kerroiksi
äläkä pudota `toistuu`-kenttää pois siksi että `toisto_loppu` jäi tyhjäksi.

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
