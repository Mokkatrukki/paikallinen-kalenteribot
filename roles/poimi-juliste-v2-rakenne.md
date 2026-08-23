<!-- T57 (SPEC V6): variantti V2 — sama sääntö + kysymys rakenteisena oliona (tapahtuma+kentta). Ero baselineen (`roles/poimi-juliste.md`) on VAIN
     kysymyslohko — tapahtumakentät ovat sanasta sanaan samat, jotta mittaus vertaa
     kysymisen ohjetta eikä poimintaohjetta (§V43). -->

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
- `alku` ja `loppu`: `YYYY-MM-DDTHH:MM`. Jos kellonaikaa ei ole, `YYYY-MM-DD` ja
  `"kokopaiva": true`. `loppu` jätetään pois jos julisteesta ei saa loppuaikaa.
- `paikka`: paikka sellaisena kuin juliste sen kertoo, tai `null` jos sitä ei näy.
- Toistuva sarja: `"toistuu": "viikoittain"`, `"viikonpaiva": "ma"`,
  `"ensimmainen_kerta": "2026-08-24T17:45"`, `"toisto_loppu"` vain jos juliste kertoo sen.

`kysymykset` on **ylätason** lista. Älä kirjoita kysymyksiä tapahtuman sisään.
Jokainen rivi on olio:

{"tapahtuma": 0, "kentta": "toisto_loppu", "kysymys": "Mihin asti sarja jatkuu?"}

- `tapahtuma`: sen tapahtuman järjestysnumero `tapahtumat`-listassa (0 = ensimmäinen).
- `kentta`: sen kentän nimi jonka jätit tyhjäksi — esim. `loppu`, `paikka`, `toisto_loppu`.
- `kysymys`: kysymys ihmiselle.

Sääntö kysymyksille, molempiin suuntiin:
- Jos jätit jonkin kentän tyhjäksi (`null` tai kokonaan pois) koska juliste ei kerro sitä,
  siitä kentästä **täytyy** olla yksi rivi `kysymykset`-listassa.
- Jos et jättänyt yhtäkään kenttää tyhjäksi, `kysymykset` on tyhjä lista `[]`.

Tyhjä kenttä ilman kysymystä on virhe. Kysymys ilman tyhjää kenttää on myös virhe.
Puuttuvaa tietoa ei arvata: se jätetään tyhjäksi **ja** kysytään.

Julisteessa ei aina lue vuotta. Viikonpäivä yhdessä päiväyksen kanssa kertoo sen.

Jos kuvassa ei ole yhtäkään tapahtumaa, vastaa: {"tapahtumat": [], "kysymykset": []}
