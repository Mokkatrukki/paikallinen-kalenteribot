# SPEC — V4: repo julkaisukuntoon — pseudonymisointi ja julkaisuraja

Status: valmis · aloitettu ja valmis 2026-08-20 · julkaistu https://github.com/Mokkatrukki/paikallinen-kalenteribot · vaihe: julkaisu (ei VISION-vaihe, tämä on hygieniaerä)
Edellinen: `specs/003/SPEC.md` (V3 — sivu käyttökuntoon; T31–T37 `x`, T10 jatkuu tässä rinnalla)

## §G

Voin näyttää tämän projektin kenelle tahansa — koodi, mittaukset ja opit ovat julkisia GitHubissa
nimellä `paikallinen-kalenteribot`, eikä niistä pysty tunnistamaan perhettäni, kotiverkkoani tai
lasteni koulua.

**Ei tässä erässä**: CI, lisenssin juridinen tarkistus, dokumentaation kääntäminen englanniksi.

## §C

- C1 **Julkinen repo, aito data samalla koneella.** Sovellus jatkaa ajoa oikealla perhedatalla
  (`data/kalenteri.db`) siivouksen aikana ja jälkeen. Siivous ei saa vaatia palvelun pysäytystä
  eikä muuttaa kannan sisältöä — pseudonymisointi koskee **repon tiedostoja**, ei kantaa.
- C2 **Johdonmukaisuus on mittauksen ehto.** Fixture, gold-luokitus ja `docs/mittaukset/`
  viittaavat samoihin merkkijonoihin. Osittainen korvaus rikkoo mittaukset hiljaa — ilman että
  yksikään testi kaatuu. Kartta on siksi yksi ja sitä sovelletaan kaikkiin tiedostoihin kerralla.
- C3 **Semantiikka säilyy.** Päiväkoti pysyy päiväkotina, seura seurana, kaupunginosa
  kaupunginosana. Pseudonyymi joka muuttaa viestin merkitystä pilaa mittausdatan arvon.
- C4 **Ulkopuoliset ovat henkilöitä sekin.** Viesteissä esiintyvät opettajat ja palaverikumppanit
  pseudonymisoidaan siinä missä perhe.
- C5 **Historiaa ei ole.** `git log` on tyhjä (0 committia) → ei `filter-repo`-vaihetta. Sen
  kääntöpuoli: **ensimmäinen commit on lopullinen**, koska sen jälkeen mikä tahansa vuoto vaatii
  historian uudelleenkirjoitusta. Skannerin on oltava vihreä ennen sitä.
- C6 **Kaikki paikallista pysyy** (VISION §C1). Julkaisu ei tuo pilveä kriittiselle polulle:
  GitHub on peili, ei riippuvuus. Sovellus toimii ilman verkkoa siivouksen jälkeenkin.

## §R

| id | havainto | lähde |
|---|---|---|
| R105 | `git log` → *"branch 'master' does not have any commits yet"*. 0 committia, 0 remotea, 0 tracked-tiedostoa | `git log`, `git ls-files` 2026-08-20 |
| R106 | `src/` ei sisällä yhtään henkilönimeä. PII on data-, fixture- ja dokumenttikerroksessa, ei logiikassa | `grep -rniE '(nimet)' src/` → 0 osumaa |
| R107 | Nimiosumia 3272 kpl / 68 tiedostoa. Jakauma: `docs/mittaukset/` 36 tiedostoa, `tests/` 16, `.claude/skills/` 4, `specs/`+`plans/` 6 | `grep -rc` 2026-08-20 |
| R108 | Taivutusmuotoja on enemmän kuin varren katkaisu kestää: `Aatos/Aatoksen/Aatosta/Aatokselle/Aatokseen/Aatoksesta/Aatokselta`, `Nelli/Nellin/Nellillä/Nelliä/Nellille` + mallin kirjoitusvirhe `Nelli`. Syy miksi tämä on §C2:n riski: varsi-regex tuottaisi roskaa keskelle gold-dataa | muotolaskenta 2026-08-20 |
| R109 | Viestikorpus sisältää perheen lisäksi: ulkopuolisen aikuisen (`Marjan`, 138 osumaa), koulun ja päiväkodin nimen, kaksi kaupunginosaa, kirjaston, retkikohteen, jalkapalloseuran ja luokkatunnukset `5A`/`5B`. Yhdessä ne paikantavat perheen kaupunginosan tarkkuudella | `tests/fixtures/vanhat-viestit.json` luettu 2026-08-20 |
| R110 | `specs/002/SPEC.md` sisältää kaksi oikeaa Gmail-osoitetta ja Google-kalenterin täyden ID:n (`5f79ec24…@group.calendar.google.com`) | `grep -noE` 2026-08-20 |
| R111 | `.gitignore` blokkaa jo `data/`, `*.db`, `.env`, `*sa.json`, `.secrets/`. Oikea kanta (913 kt) ei siis ole vuotamassa | `.gitignore` luettu 2026-08-20 |
| R112 | Yksityisiä IP-osoitteita 19 tiedostossa (`10.0.0.26` isomankeli, `10.0.0.128` vanha botti), `/home/kayttaja` 4 tiedostossa | `grep -roE` 2026-08-20 |
| R113 | `.playwright-mcp/*.yml` on selainsnapshot `/perhe`-sivusta ja renderöi oikean kannan henkilörivit | tiedosto luettu 2026-08-20 |
| R115 | Pseudonyymi ei saa olla suomen sanan osajono: `Onni` osui `epäonnistuu`:aan ja `Aada` `kaadaa`:an, jolloin `tests/perhe.test.ts`:n "nimiä ei esiinny src/:ssä" -tarkistus tuotti 59 väärää osumaa. Valittiin `Aatos`/`Nelli` (0 osumaa `src/`+`scripts/`). **Sama ilmiö skannerissa**: osajonohaku poimi seuran nimen sanasta `tools` → sanaraja pakollinen molemmissa | mittaus 2026-08-20 |
| R116 | Testit paljastivat kaksi kohtaa joissa pseudonymisointi oli oikeasti rikkonut odotuksen, ei vain kohinaa: nimien aakkosjärjestys (`['Sanna','Aatos',…]` → `['Aatos','Eero',…]`) ja WoL-testin tavutaulukko, joka jäi osoittamaan vanhaan MACiin syötteen jo vaihduttua. Molemmat olisivat menneet läpi hiljaa jos testejä ei olisi ajettu | `npm test` 2026-08-20 |
| R117 | Ennen tätä erää `.env`-tiedostoa **ei luettu lainkaan** — ei `dotenv`ia, ei `--env-file`iä, ei `loadEnvFile()`ia. Ohje "kopioi env.esimerkki .env:ksi" ei siis olisi tehnyt yhtään mitään vieraalla koneella; tuotanto toimi vain koska systemd lukee `EnvironmentFile`n | koodihaku 2026-08-20 |
| R118 | Puhdas käyttöönotto mitattu: kopio repoa + `.env` mallista + `npm run kylva` → `{ henkilot: 4, aliakset: 0, piirteet: 8, paikat: 4 }`, `npm run sivu` → `/perhe` 200 ja siemenperhe näkyvissä. Migraatiot ajautuvat kannan avauksessa, erillistä migrate-vaihetta ei tarvita | ajo 2026-08-20 |
| R119 | Julkaistu 2026-08-20: 166 tiedostoa, yksi commit, haara `main`. Skanneri vihreä sekä työpuuta että staged-sisältöä vasten ennen pushia. Commitin tekijätiedot ovat myös julkista historiaa — käytettiin tunnusta `mokkatrukki`, ei oikeaa nimeä (käyttäjän valinta) | julkaisu 2026-08-20 |
| R114 | Wilma, 5A/5B ja "kotiväki" ovat geneerisiä suomalaisen koulun termejä, eivät tunnisteita. `?` siitä, riittääkö luokkatunnus + pseudonymisoitu koulu tunnistamiseen — arvioitu ei, ei mitattu | arvio 2026-08-20 |

## §T

| id | st | skill | task |
|---|---|---|---|
| T38 | x | kalenteri-julkaisu | **Pseudonyymikartta ja sen kaksi kopiota.** Oikea kartta `~/.secrets/kalenteri-pseudonyymit.json` (repon ulkopuolella, sisältää oikea→keksitty), julkinen `.claude/skills/kalenteri-julkaisu/kartta.json` (vain keksityt arvot + taivutusmuodot, ei yhtään oikeaa). Katettava R108:n muotolista muoto muodolta, R109:n paikat ja ulkopuoliset. Semantiikka säilyy (§C3): päiväkoti→päiväkoti, kaupunginosa→kaupunginosa. Testi: kartta on täydellinen, kun R107:n grep ei löydä yhtään oikeaa muotoa jonka kartta ei kata |
| T39 | x | kalenteri-julkaisu | **Skrubberi ja sen ajo.** Skripti joka soveltaa kartan **kaikkiin** repon tekstitiedostoihin yhdellä ajolla, pisin muoto ensin (§C2). Ei kosketa `data/`:iin, `node_modules`:iin eikä `.git`:iin. Ajo tuottaa diffin joka luetaan silmin ennen hyväksymistä. **Ei kosketa kantaan** (§C1) |
| T40 | x | kalenteri-julkaisu | **Infra-anonymisointi.** `10.0.0.26` ja `10.0.0.128` → env-muuttuja tai placeholder, `/home/kayttaja` → geneerinen polku, `specs/002`:n Gmail-osoitteet ja kalenteri-ID pois (R110). Koodin oletusarvot eivät saa osoittaa kotiverkkoon: `LLAMA_URL`-fallback `127.0.0.1`, ei LAN-IP. Verifiointi: sovellus toimii yhä oikealla env-tiedostolla — `sudo systemctl restart` + sivu vastaa |
| T41 | x | kalenteri-julkaisu | **`scripts/julkaisutarkistus.mjs` — automaattinen portti.** Skannaa työpuun ja exit 1 jos löytää oikean nimen taivutuksen, paikannimen, sähköpostin, kalenteri-ID:n, yksityisen IP:n, `/home/<käyttäjä>`-polun tai avaintiedoston. **Hakusanat luetaan `~/.secrets`-kartasta** — skanneri itse ei saa sisältää yhtään oikeaa nimeä, muuten se on itse vuoto. Testi: skanneri löytää tahallaan istutetun nimen ja on vihreä sen poiston jälkeen |
| T42 | x | kalenteri-julkaisu | **Julkaisuraja `.gitignore`:en ja poistot.** `.playwright-mcp/` (R113) ja vanhan botin paikallinen kanta-analyysi jäävät paikallisiksi — lisää ignoreen ja korjaa `CLAUDE.md`:n viittaus. Poista `.playwright-mcp/`-snapshotit levyltä, ne renderöivät oikeaa kantaa |
| T43 | x | kalenteri-gemma | **Mittausdatan eheys pseudonymisoinnin jälkeen.** Aja koko testijoukko + tarkista että gold-luokitus, fixture ja `docs/mittaukset/` viittaavat yhä samoihin merkkijonoihin. §C2:n riski on hiljainen: testi voi olla vihreä vaikka mittaus on rikki. Tarkistus siis myös suoraan: jokainen gold-kentän henkilönimi löytyy pseudonymisoidusta `siemen/perhe.json`:sta |
| T44 | x | kalenteri-julkaisu | **README, lisenssi ja repon nimi.** `package.json` → `paikallinen-kalenteribot`, MIT-lisenssi, README joka kertoo mikä tämä on (paikallinen Gemma kalenterin ajurina, koeasetelma sille miten pitkälle 26B-malli yltää itsenäisesti), miten sen ajaa, ja **että fixture-data on pseudonymisoitua aitoa dataa** — se on lukijalle olennainen tieto mittausten tulkinnassa |
| T46 | x | kalenteri-julkaisu | **Vieraan koneen käyttöönotto** (käyttäjän lisäys 2026-08-20: "kaverikin voi ottaa käyttöön"). Todistettu ajamalla, ei oletettu: repo kopioitiin puhtaaseen hakemistoon, `.env` mallista, `npm run kylva` → kanta + migraatiot + siemenperhe syntyivät itsestään, `npm run sivu` → `/perhe` vastasi 200 (§R118). Korjattu kolme adoptioestettä: `.env`iä ei ladattu lainkaan (`--env-file-if-exists` npm-skripteihin), mallitunniste oli kovakoodattu (`GEMMA_MALLI`), Node-versiovaatimus oli kirjaamatta (`engines`) |
| T45 | x | kalenteri-julkaisu | **Ensimmäinen commit ja julkaisu.** Vasta kun T41 on vihreä (§C5: ensimmäinen commit on lopullinen). Yksi commit, `main`-haara, GitHub public `paikallinen-kalenteribot`. Ennen pushia: `git show --stat` luettuna läpi ja skanneri ajettuna staged-sisältöä vasten |
| T10 | ~ | kalenteri-flueagents | **Jatkuu spec 001/002/003:sta.** Eskaloiva Gemma-testilooppi. Ei blokkaa tätä erää, mutta huom: uudet mittaukset kirjoitetaan tästä lähtien **pseudonyymeillä**, koska ne menevät julkiseen repoon |

Järjestys: **T38 → T39 → T40 → T41 → T42 → T43 → T44 → T46 → T45.** Kartta ennen skrubberia, skrubberi
ennen skanneria (skanneri todistaa skrubberin työn), ja commit vasta kun skanneri on vihreä.

## §V

- V27 **∀ repon tekstitiedosto: ei sisällä perheen tai ulkopuolisen oikeaa nimeä missään
  taivutuksessa.** Ei "korjattu tiedosto X" vaan koko työpuu. Kuluttajalista koneellisesti:
  `node scripts/julkaisutarkistus.mjs` exit 0.
- V28 **∀ commit: skanneri on ajettu ja vihreä ennen sitä.** Julkinen historia ei unohda.
- V29 **∀ oikea arvo (IP, polku, sähköposti, kalenteri-ID, avain): asuu env-tiedostossa tai
  `~/.secrets`:ssä, ei koskaan repossa** — ei myöskään koodin oletusarvona tai dokumentin
  esimerkkinä. Peritty §C8:sta, laajennettu koskemaan oletusarvoja.
- V30 **∀ pseudonymisoitu merkkijono: sama korvaus kaikissa tiedostoissa.** Rikkoutuminen on
  hiljaista (§C2), joten tämä tarkistetaan erikseen eikä luoteta testien vihreyteen.
- V31 **∀ uusi aito data (fixture, mittaus, snapshot): pseudonymisoidaan ennen `git add`:ia.**
  Koskee myös tulevia `docs/mittaukset/`-tiedostoja ja `.playwright-mcp`-snapshotteja.

## §B

| id | pvm | note |
|---|---|---|
| B46 | 2026-08-20 | **R114 on arvio, ei mittaus**: riittääkö luokkatunnus `5A`/`5B` + pseudonymisoitu koulu tunnistamiseen? Arvioitu ei (tuhansia suomalaisia 5A-luokkia), mutta jos halutaan varmuus, luokkatunnukset voi geneeristää samalla kartalla |
| B47 | 2026-08-20 | **Kanta jää pseudonymisoimatta tarkoituksella** (§C1) — `data/kalenteri.db` sisältää oikeat nimet ja pysyy `.gitignore`ssa. Riski siirtyy sinne: jos joku tulevaisuudessa dumppaa kannan fixtureksi ilman skrubbausta, V31 on ainoa este ja se on ohje, ei portti. Harkittava dump-skriptiin sisäänrakennettu skrubbaus |
| B49 | 2026-08-20 | **Vanhan botin paikallinen muistiinpano jää repon ulkopuolelle** (käyttäjän valinta), mutta siihen viitataan kuudessa julkiseksi menevässä dokumentissa (`VISION.md`, `CLAUDE.md`, `specs/001`, kolme skilliä). Viittaukset osoittavat siis tiedostoon jota lukija ei näe. README kertoo tämän yhdellä rivillä; vaihtoehto on julkaista tiedosto — se on pseudonymisoinnin jälkeen sisällöltään vaaraton (LXC-numero ja polkuja) |
| B48 | 2026-08-20 | **Repo on peili, ei totuus** — päätettävä erikseen ajetaanko `git push` käsin vai automaattisesti. Automaattinen push tekisi julkaisusta polun jolla vuoto pääsee ulos ilman ihmisen katsetta |
