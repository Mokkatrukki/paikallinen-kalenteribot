# SPEC — V5: julkaisurajan jälkihoito ja T10:n jatko

Status: aloitettu 2026-08-20 · vaihe: hygienia + VISION-porras (T10 jatkuu)
Edellinen: `specs/004/SPEC.md` (V4 — repo julkaisukuntoon; kaikki `x` paitsi T10)

## §G

Julkinen repo lukee itsensä ehjänä ilman paikallisia liitteitä, kannasta ei pääse
skrubbaamatonta dataa fixtureksi, ja Gemman itsenäisyyden mittaus jatkuu pseudonyymeillä.

**Ei tässä erässä**: boot-todiste (B41 — tuotanto siirtyy toiseen paikkaan, todiste kirjataan
siellä), CI, B46:n luokkatunnusgeneerointi, B48:n push-automaatio.

## §C

- C1 **Julkinen repo, aito data samalla koneella** (peritty V4 §C1). Kanta ei muutu.
- C2 **Portti > ohje.** Jos sääntö on voimassa vain koska joku muistaa sen, se ei ole voimassa.
  Tämän erän molemmat korjaukset muuttavat ohjeen ajettavaksi tarkistukseksi.
- C3 **Repo ei viittaa siihen mitä lukija ei näe.** Paikallinen muistiinpano saa olla olemassa,
  mutta julkinen dokumentti ei saa osoittaa siihen polulla — myöskään "tämä on paikallinen"
  -selityksellä, koska selitys itse paljastaa polun ja jää roikkuvaksi viitteeksi.
- C4 **Uudet mittaukset pseudonyymeillä** (V4 §V31). T10:n kierrokset menevät julkiseen repoon
  sitä mukaa kun ne syntyvät, joten skrubbaus ei ole jälkikäteinen vaihe vaan kirjoitushetken.
- C5 **Kaikki paikallista** (VISION §C1). T10 ajaa oikeaa `gemma4-26b`:tä; nukkuva isomankeli
  herätetään WoL:lla eikä korvata stubilla mittausajossa.

## §R

| id | havainto | lähde |
|---|---|---|
| R120 | Vanhan botin paikallinen muistiinpano on `.gitignore`ssa, mutta sen polku esiintyi 7 julkisessa tiedostossa: `README.md`, `VISION.md`, `CLAUDE.md`, `specs/001/SPEC.md` (§R8:n lähde) ja kolme skilliä (`kalenteri-db`, `kalenteri-julkaisu`, `kalenteri-pm`). Viittaus osoitti tiedostoon jota lukija ei näe | grep 2026-08-20 |
| R121 | Skanneri on vihreä näistä viittauksista — sillä ei ole sääntöä roikkuvalle paikalliselle polulle. Julkaisuraja tunnistaa vuodon (nimi/IP/avain), ei rikkinäistä viitettä | `node scripts/julkaisutarkistus.mjs` → exit 0 |
| R122 | `10.0.0.x` repossa **on jo pseudonyymi** (kartta: "esimerkkiosoite"), oikea kotiverkko on eri lohko. Skannerin IP-sääntö kattaa `192.168.*` ja `172.16–31.*` muttei `10.*` — tarkoituksella | `kartta.json`, `julkaisutarkistus.mjs` luettu 2026-08-20 |
| R123 | Kannasta fixtureksi -polku on `scripts/poimi-vanha-kanta.mjs`: lukee vanhan botin SQLiten ja kirjoittaa `tests/fixtures/vanhat-viestit.json`. Se ei kutsu skrubberia — V31 on tässä kohtaa pelkkä ohje (B47) | tiedosto luettu 2026-08-20 |
| R124 | Skrubberi on olemassa ja ajettava (`scripts/skrubbaa.mjs --kirjoita`), kartta `~/.secrets`:ssä. Uudelleenkäytettävä osa on siis jo koodina; puuttuu vain kytkentä dump-polkuun | `scripts/skrubbaa.mjs` |
| R126 | **Julkaisuportti oli hiljaa vuotava**: vartalot tulkittiin kokonaisiksi sanoiksi (`(?<!kirjain)varsi(?!kirjain)`), joten lyhyt varsi ei osunut yhteenkään taivutukseen. Istutettu oikea nimi läpäisi sekä työpuu- että staged-skannauksen, ja koecommit meni läpi. Korjaus: sanaraja vain vasemmalta, taivutuspääte sallitaan (`varsi[kirjaimia]*`). Sivuvaikutus: GitHub-tunnus osui uuteen sääntöön → kartan `sallitut`-lista tietoisesti julkisille muodoille | portin todiste 2026-08-20 |
| R127 | Mittauskirjoittajat (`t3b.mjs` → `docs/mittaukset/`, `t9-eval.mjs`/`aika-vertailu.mjs` → stdout) eivät skrubbaa itse, mutta kirjoittavat repon sisään ja ovat siten skannerin kattamia. Aito data tulee niihin fixtureista, jotka on jo pseudonymisoitu. Ainoa skrubbaamaton kirjoituspolku oli kannasta lukeva dump (T49) | `grep -rn writeFileSync` 2026-08-20 |
| R128 | **Spec 003 §R83:n "24/48" oli mittarin artefakti**: `t9-eval.mjs`:ssä `tapahtumamaara_oikein = (rivit.length === 1)` myös monitapahtumaisilla, ja aika/otsikko luettiin vain `rivit[0]`:sta. Korjatulla mittarilla sama malli ja prompti: **6/10 viestiä oikea tapahtumamäärä, 23/26 gold-alkuaikaa löytyi** | T10 k4 ajo 2026-08-20, `docs/mittaukset/t10-k4-monitapahtuma.json` |
| R129 | Kolme ajoa samalla joukolla: summa 6/10, 5/10, 6/10, mutta viestikohtaisesti id 19 tuotti 7/6/0 riviä ja id 7 4/5/2. Aggregaatin vakaus ei ole tapauskohtaisen vakauden todiste | sama ajo |
| R130 | Ainoa **vakaa** virhe: nimetty monipäiväinen jakso jonka sisällä on päiväohjelma laajenee 7–9 riviksi (gold 3). Promptisääntö ei korjannut (ero kohinan sisällä) → muutos peruttu. Juuri on tapahtumamallissa: jaksolle ei ole esitysmuotoa | sama ajo, Oppi 46 |
| R131 | Yksi viesti tuotti aina 0 tapahtumaa, koska agentti kysyi "mihin asti toisto jatkuu" ja evalin kanava vastaa vain henkilökysymykseen. Mittari kirjasi mallin virheeksi sen mitä testikanava jätti vastaamatta | sama ajo, Oppi 45 |
| R125 | T10:n lähtötaso spec 003:sta: monitapahtumaisissa viesteissä tapahtumamäärä oikein 24/48 (§R83), avoinna §B31 (malli ei tallentanut tarkennusta) ja §B37 (1/56 aikakatkaisu) | `specs/003/SPEC.md` |

## §T

| id | st | skill | task |
|---|---|---|---|
| T47 | x | kalenteri-julkaisu | **Roikkuvat viitteet pois.** Poista ignoretun muistiinpanon polku R120:n tiedostoista niin että teksti pysyy ymmärrettävänä ilman sitä: `CLAUDE.md`/`VISION.md`/`kalenteri-pm` puhuvat vanhasta botista ideapankkina ilman tiedostoviitettä, `kalenteri-db` kuvaa taulurakenteen itse, `specs/001` §R8:n lähde on nyt dashboard-havainto, README:n selittävä lohko pois (§C3). Polku jää `.gitignore`en — se rivi on ainoa sallittu esiintymä. Todiste: `grep -rn` koko työpuussa → 1 osuma, `.gitignore` |
| T48 | x | kalenteri-julkaisu | **Julkaisuportti tunnistaa roikkuvan viitteen.** `scripts/julkaisutarkistus.mjs`: uusi sääntö joka lukee `.gitignore`n paikalliset polut ja löytää niiden mainitsemisen missä tahansa muussa tiedostossa (poikkeus: `.gitignore` itse). Ilmiöpohjainen, ei yhden tiedostonimen kovakoodaus — sama sääntö suojaa tulevat ignoretut polut. Testi: istutettu maininta löytyy, poiston jälkeen exit 0 |
| T49 | x | kalenteri-julkaisu | **Skrubbaus sisään dump-polkuun (B47).** `scripts/poimi-vanha-kanta.mjs` skrubbaa kartan läpi ennen kirjoitusta ja **kieltäytyy kirjoittamasta** jos tulos sisältää yhä yhdenkin vartalon (`~/.secrets`-kartta puuttuu → kirjoitus estyy, ei hiljaista ohitusta). Skrubberin logiikka jaetaan, ei kopioida (R124). Verifiointi: aja dump aidosta kannasta väliaikaispolkuun ja tarkista `julkaisutarkistus` vihreäksi lopputulosta vasten; oikea fixture ei muutu ajossa |
| T50 | x | kalenteri-julkaisu | **V31 portiksi loppuunkin.** Kirjoituspolut käyty läpi (R127): mittauskirjoittajat ovat skannerin kattamia, kannasta lukeva dump skrubbaa itse (T49). Portiksi asti vietiin kaksi asiaa: `.githooks/pre-commit` ajaa skannerin staged-sisältöä vasten (`npm run hookit` asentaa) ja skannerin vartalosääntö korjattiin osumaan taivutuksiin (R126) — portti todistettiin istuttamalla oikea nimi ja yrittämällä committia: estyi |
| T10 | ~ | kalenteri-flueagents | **Kierros 4 ajettu 2026-08-20** (R128–R131, Opit 43–46): mittari korjattu, lähtötaso mitattu uudelleen, yksi promptimuutos mitattu ja peruttu kohinana. Jatkuu edelleen. **Jatkuu spec 001/002/003/004:stä.** Eskaloiva Gemma-testilooppi (syötteen vaikeus × autonomia). Seuraava kierros: R125:n avoimet — monitapahtumaisten tapahtumamäärä (24/48), §B31 tarkennuksen tallennus, §B37 aikakatkaisu. Jokainen kierros appendaa `docs/gemma-opit.md`:hen mittauksen + siitä yleistyvän opin niin että oppi kelpaa mihin tahansa Flue-projektiin. **Mittaustiedostot pseudonyymeillä** (§C4) |

Järjestys: **T47 → T48 → T49 → T50 → T10.** Viitteet ensin, sitten portti joka pitää ne poissa
(portti ennen siivousta olisi vain punainen), sitten dump-portti, sitten T10 rinnalla.

## §V

- V27–V31 pätevät edelleen (V4). Lisäksi:
- V32 **∀ `.gitignore`n paikallinen polku: ei esiinny missään muussa repon tiedostossa.**
  Koneellinen kuluttajalista: `node scripts/julkaisutarkistus.mjs` exit 0.
- V33 **∀ skripti joka kirjoittaa kannasta repoon: skrubbaa ennen kirjoitusta ja kieltäytyy
  kirjoittamasta jos vartalo jää jäljelle.** Ei "muista ajaa skrubberi" -ohjetta (§C2).
- V35 **∀ commit: portti ajaa skannerin, ei ihminen muistista.** `.githooks/pre-commit`,
  `git config core.hooksPath .githooks`. Ohitus vain tietoisella `--no-verify`:llä.
- V36 **∀ kartan vartalo: osuu myös taivutettuna.** Vihreä skanneri ilman todistetta ei kelpaa —
  portti verifioidaan istuttamalla oikea muoto ja katsomalla että se löytyy (R126).
- V34 **∀ T10-kierros: tuottaa sekä mittaustiedoston että rivin `docs/gemma-opit.md`:hen.**
  Mittaus ilman oppia ei ole kierros; oppi ilman mittausta ei ole oppi.

## §B

| id | pvm | note |
|---|---|---|
| B41 | 2026-08-19 | **Suljettu 2026-08-20 tässä repossa**: boot-todiste ei kuulu tänne, koska tuotantoajo siirtyy toiseen paikkaan. Todiste kirjataan siellä missä yksiköt lopulta ajetaan |
| B49 | 2026-08-20 | **Suljettu**: vanhan botin muistiinpano pysyy repon ulkopuolella, viittaukset poistettu (T47) ja portti estää uudet (T48) |
| B47 | 2026-08-20 | **Suljettu** (T49): dump skrubbaa kartan kautta ja kieltäytyy kirjoittamasta jos vartalo jää jäljelle; puuttuva kartta kaataa ajon |
| B50 | 2026-08-20 | **Skanneri oli vihreä väärästä syystä 2026-08-20 asti** (R126). Kaikki aiemmat "skanneri vihreä" -todisteet (V4 §R119 mukaan lukien) on siis annettu heikommalla portilla kuin luultiin. Julkaistu sisältö tarkistettiin uudelleen korjatulla säännöllä: puhdas. Opetus §V36:na |
| B51 | 2026-08-20 | Kartan `sallitut`-lista (GitHub-tunnus) on tietoinen aukko portissa. Se on tarkka merkkijono-ohitus, ei vartalon vaimennus — mutta jokainen lisäys sinne pitää perustella |
| B46 | 2026-08-20 | Avoin: riittääkö `5A`/`5B` + pseudonymisoitu koulu tunnistamiseen? Arvio: ei. Ei mitattu |
| B52 | 2026-08-20 | **Seuraava T10-askel on tapahtumamallissa, ei promptissa** (R130): nimetty monipäiväinen jakso jolla on sisäinen päiväohjelma tarvitsee esitysmuodon (`kalenteri-kalenteri`). Ilman sitä malli purkaa jakson päivä- ja tuntiriveiksi joka ajolla |
| B53 | 2026-08-20 | **Evalin kanava vastaa vain henkilökysymykseen** (R131). Kunnes se vastaa myös toistokysymykseen, "ei luonut tapahtumaa" -rivit pitää lukea lokeroittain eikä yield-lukuna |
| B48 | 2026-08-20 | Avoin: `git push` käsin vai automaattisesti. Automaattinen tekisi julkaisusta polun jolla vuoto pääsee ulos ilman ihmisen katsetta |
