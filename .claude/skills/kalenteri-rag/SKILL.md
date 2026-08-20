---
name: kalenteri-rag
description: >-
  Perhetiedon omistaja kalenteri-ja-huomio-appissa: henkilöt, nimialiakset, piirteet
  (päiväkoti, koulu, ryhmä, harrastus), paikat ja niiden aliakset — sekä se tooli joka
  tarjoilee ne Gemmalle raakana. Käytä kun tarvitaan "mistä Gemma tietää kuka Nelli on",
  "lisää lapselle harrastus", "siemenperhe kantaan", "ehdokastooli", "miksi piirre ei osu",
  "lisää paikka tai alias", tai kun henkilö- tai paikkatunnistus menee pieleen ja pitää
  ratkaista onko vika datassa vai promptissa. Ei rakenna Flue-tooleja tyhjästä
  (kalenteri-fluetools) eikä omista kannan skeemaa (kalenteri-db) — omistaa sen mitä
  perhetieto on ja missä muodossa se annetaan mallille.
---

# kalenteri-rag

Perhetieto on **dataa, ei koodia** (VISION §C7). Ei kovakoodattuja lapsia lähdekoodiin,
ei nimiä prompteissa. Tämä skilli omistaa sen mitä perheestä tiedetään ja **missä muodossa
se annetaan Gemmalle**.

Muoto on koko homman ydin. Gemma päättää kenen tapahtuma on — se on mallin työtä, ei koodin.
Meidän työmme on antaa sille se mitä päätökseen tarvitaan, rakenteisena ja karsimatta.
Vanha botti hävisi juuri tässä: perhetieto oli `notes`-proosaa promptissa ja alias-taulu
pakotti yhden kontekstisanan yhdelle henkilölle.

## Kaksi tasoa jotka eivät saa sekoittua

| taulu | mitä | mitä osuma tarkoittaa |
|---|---|---|
| `henkilo_aliakset` | **vain nimimuodot**: `Nelli`, `Nellillä`, `Nellin`, `Nelli` | **vahva ehdokas** — nimi tekstissä |
| `henkilo_piirteet` | konteksti: `paivakoti`, `koulu`, `ryhma` (kuuset/vaahterat), `luokka`, `harrastus`, `joukkue`, `hoitopaikka` | **rajaus, ei tunnistus** — "päiväkoti" → {Aatos, Nelli} |

Kontekstisana ei koskaan mene alias-tauluun. Jos "päiväkoti" on aliaksena, se osoittaa yhteen
henkilöön ja toinen päiväkotilapsi katoaa — täsmälleen se bugi joka jätti Nellin nollaan
tapahtumaan 54:stä (SPEC §R13). Piirteillä ei ole eikä saa olla globaalia uniikkiutta arvon yli:
`UNIQUE (henkilo_id, laji, arvo_norm)` on oikea rajoite, `UNIQUE (arvo)` on se väärä.

Sama koskee paikkoja: `paikat` + `paikka_aliakset`. Paikat taipuvat kuten nimet
(`niittypuistossa` → Niittypuisto, SPEC §R14) ja paikka kuuluu omaan kenttäänsä, ei
tapahtuman otsikoksi.

## Toteutus tässä repossa

- Taulut ovat `migrations/001-alkuskeema.sql`:ssa: `henkilot`, `henkilo_aliakset`,
  `henkilo_piirteet`, `paikat`, `paikka_aliakset`. Skeema kuuluu `kalenteri-db`:lle —
  uusi sarake tai taulu tilataan sieltä, ei kirjoiteta tässä.
- Kanta avataan **aina** `src/kanta.ts`:n `avaaKanta()`-funktiolla (SPEC §V6). Kahvan tyyppi
  johdetaan `ReturnType<typeof avaaKanta>`:lla — älä importtaa tyyppiä `node:sqlite`sta,
  koska §V6:n tarkistus on grep ja pelkkä tyyppi-importti kaataa sen. Invariantin pitää olla
  luettavissa ilman että lukija arvioi kumpi importti on vaaraton.
- Normalisointi (`arvo_norm`, `alias_norm`) on **kirjoitus- ja hakupolulla sama funktio**.
  Jos ne eroavat, osuma katoaa hiljaa. Pienaakkoset + ääkköset säilytetään (suomi ei siedä
  ASCII-taittoa: `Nellillä` ≠ `nellillä` mielekkäästi), `laji`-arvot ovat ASCII-avaimia
  (`paivakoti`) koska ne ovat CHECK-rajoitteessa.

## Ehdokastooli — muoto on sopimus

Tooli tarjoilee **koko perheen piirteineen raakana**. Ei pisteytystä, ei sumeaa hakua, ei
karsintaa "todennäköisimpiin". Neljä henkilöä mahtuu promptiin (SPEC §C3), ja mallin pitää
nähdä myös ne joita se ei valitse — muuten se ei voi tietää olevansa epävarma.

Kolme sääntöä joita ei rikota ilman mittausta:

1. **Ei karsintaa toolissa.** Karsinta on päätös, ja päätökset kuuluvat mallille. Tooli joka
   palauttaa yhden ehdokkaan on jo päättänyt.
2. **Piirreosuma palauttaa kaikki osuvat.** `paivakoti` → kaksi henkilöä. Testi vartioi tätä.
3. **`unclear` on kelvollinen lopputulos** (SPEC §C4, §V5). Tooli ei saa rakenteellaan estää
   mallia olemasta epävarma.

Kun tunnistus menee pieleen, korjausjärjestys on **prompti → toolin muoto → Fluen mekanismi →
vasta viimeisenä koodiportti** (VISION). Käytännössä useimmin vika on datassa: piirre puuttuu,
alias puuttuu, tai normalisointi ei täsmää. Tarkista se ennen kuin syytät mallia.

## Halpa leveys ennen kallista mekanismia

Kun jokin ei tunnistu, ensimmäinen kysymys on **paljonko maksaa lisätä puuttuva alias tai
piirre** — ei "rakennetaanko sumea haku" tai "haetaanko lisää kontekstia ajon aikana".
Varasto täytetään etukäteen; runtime-täydennys on oikea vasta kun etukäteistäyttö on
**mitattu** riittämättömäksi. Neljän hengen perheessä varasto on pieni.

## Mistä data tulee

Siemen on `siemen/perhe.json` (ei `data/` — se on `.gitignore`ssa). Koodi lukee sen,
koodi ei sisällä nimiä: `src/`-logiikassa ei esiinny perheenjäsenten nimiä, ja testi
vartioi sitä.

Sisältö (SPEC §R6, vanhan botin kannasta luettu): Aatos (lapsi, päiväkoti, ryhmä *kuuset*),
Eero (lapsi, Havukallion koulu), Nelli (lapsi, päiväkoti, ryhmä *vaahterat*), Sanna (aikuinen).
Siemen on **idempotentti**: sama ajo kahdesti ei tuota kaksoiskappaleita eikä heitä.

Piirteen `lahde` kertoo mistä tieto tuli: `siemen` / `tarkennus` (ihminen kertoi chatissa) /
`korjaus` (ihminen korjasi väärän tunnistuksen). Korjauksesta syntynyt piirre on arvokkain
rivi taulussa — se ei saa hukkua lokiin.

## Verifiointi (tämän skillin oma)

Testit ajetaan ilman verkkoa ja ilman prod-kantaa (`KALENTERI_DB_PATH`, vitest asettaa
`:memory:`). Gemmaa ei kutsuta.

1. **Siemen on idempotentti**: kaksi ajoa → 4 henkilöä, ei duplikaatteja, ei heittoa.
2. **Tooli palauttaa koko perheen**: 4 henkilöä piirteineen ja aliaksineen.
3. **Piirre rajaa, ei tunnista**: `paivakoti` → **2** ehdokasta (Aatos, Nelli). Tämä testi
   vartioi §R13:n rakennebugia; jos se palauttaa yhden, olet toistanut vanhan virheen.
4. **Alias-mekanismi kantaa taivutuksen** kun alias on lisätty. Huom: siemenessä EI ole
   taivutuksia — §C3 kieltää taivutustaulut ennen mittausta ja §R2 mittasi että malli osui
   taivutettuun nimeen ilman niitä. Testi lisää aliaksen itse ja todistaa mekanismin; se ei
   väitä että siemenessä pitäisi olla aliaksia.
5. **Normalisointi on symmetrinen**: kirjoituspolun ja hakupolun `*_norm` täsmäävät.
6. **Ei nimiä koodissa**: `grep -rniE "aatos|eero|nelli|sanna" src/` → osumat vain
   siemendatatiedostossa, ei logiikassa.

## Jos tunnistustapa vaihdetaan

Nykyinen tapa: koko perhe promptiin raakana, malli valitsee. Se toimii koska perhe on neljä
henkeä. Jos joukko kasvaa (suku, koululuokka, työkaverit) eikä mahdu enää promptiin, vaihto
tulee eteen. Mitä silloin pitää hoitaa:

- **Nämä ovat nykytavan varassa**: koko perheen palauttava tooli (muuttuu hakevaksi),
  oletus että malli näkee kaikki vaihtoehdot yhtä aikaa (embedding-haku rikkoo tämän),
  `unclear`in mielekkyys (osajoukosta valittaessa malli ei tiedä mitä siltä piilotettiin).
- **Nämä eivät muutu**: alias/piirre-erottelu, piirteen ei-uniikkius, normalisointi samana
  molemmilla poluilla, siemenen idempotenssi, "ei karsintaa jonka malli voisi tehdä itse".
- **Ennen vaihtoa mitataan**, ei oletetaan: aja gold-joukko (`tests/fixtures/vanhat-viestit.json`)
  nykytavalla ja vertaa. Sumea haku tai embedding lisätään vasta kun nykyinen on mitattu
  riittämättömäksi — ei koska se kuulostaa oikeammalta.

## Kirjoituspolku: yksi moduuli, kaksi kirjoittajaa (T35)

Kaikki perhetiedon kirjoitus kulkee `src/perhe.ts`:n läpi — sivun lomake ja mallin toolit samojen
funktioiden kautta (SPEC §V24, tarkistus `grep -rln "INSERT INTO henkilo\|INSERT INTO paikat\|INSERT INTO paikka_" src/` → vain `src/perhe.ts`).

**Kaksi akselia, kaksi saraketta.** `lahde` = *miksi* rivi syntyi (`siemen|tarkennus|korjaus`),
`kirjaaja` = *kuka* sen kirjasi (`siemen|kasin|agentti`, migr. 008). Ihmisen ja mallin tekemä
korjaus ovat molemmat `lahde='korjaus'`; ilman `kirjaaja`a "mitä malli on itse oppinut" ei olisi
vastattavissa. Mallin toolien oletus on `agentti`, sivun `kasin` — kumpikaan ei saa kirjoittaa
`siemen`iä.

**Poisto on pehmeä henkilölle ja paikalle** (`aktiivinen = 0`), kova aliakselle ja piirteelle.
Syy on FK-ketjussa: `tapahtuma_henkilot.henkilo_id` on `ON DELETE CASCADE` ja
`tapahtumat.paikka_id` `ON DELETE SET NULL`, joten kova poisto muuttaisi menneitä tapahtumia
takautuvasti. `haePerhe` (mallille) suodattaa poistetut; `haePerheHallinta` (sivulle) näyttää ne
id:llä, lähteellä ja kirjaajalla. Mallin promptiin ei viedä kirjanpitosarakkeita — ne olisivat
kohinaa jonka malli ohittaisi joka kutsulla.

**Validointi estää vain mahdottoman**: tyhjä nimi, sama nimimuoto kahdella henkilöllä, viittaus
olemattomaan riviin. Ihmisen kirjoittama alias tallentuu sellaisenaan — koodi ei taivuta eikä
normalisoi (VISION §C3); `alias_norm` on vain hakuavain samasta merkkijonosta. Paikan alias saa
kuulua kahdelle paikalle (rajaus, kuten piirre), nimimuoto ei (vahva ehdokas).

## Self-trigger

"siemenperhe", "ehdokastooli", "lisää alias", "lisää piirre", "lisää paikka", "kenen tapahtuma
tämä on", "miksi Nelli ei tunnistu", "perhetieto kantaan", "henkilötunnistus meni väärin".
