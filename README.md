# paikallinen-kalenteribot

Perheen kalenteri, jota ajaa **paikallinen kielimalli**. Ei pilveä, ei API-avaimia, ei dataa ulos
talosta: malli pyörii llama.cpp:llä omalla koneella, ja kaikki tapahtumat elävät yhdessä
SQLite-tiedostossa.

Käytännössä: kirjoitat puhelimen selaimesta *"ti 31.3. klo 12 Nellin vasu"* tai liität päiväkodin
tiedotteen sellaisenaan, ja malli päättää kenestä on kyse, milloin ja mitä kalenteriin kirjataan.
Kun se ei tiedä, se kysyy.

## Miksi tämä on olemassa

Projekti on kalenterin lisäksi **koeasetelma**: kuinka pitkälle 26B-kokoinen paikallinen malli
yltää itsenäisesti, kun sille annetaan vastuuta askel kerrallaan sen sijaan että koodi tekisi
päätökset sen puolesta.

Kantava periaate on **"malli päättää, koodi tarjoilee"**. Kun tulos on väärä, ensimmäinen korjaus
on prompti tai työkalun muoto — ei uusi if-lause. Koodiportti saa estää vain mahdottoman, ei
arvostella mallin tulkintaa. Jokainen porras avataan vasta kun edellinen on **mitattu** vihreäksi.

Koska malli on paikallinen, testaaminen on ilmaista ja rajatonta. Siksi täällä mitataan paljon ja
arvaillaan vähän: `docs/mittaukset/` on mittausten raakadata ja `docs/gemma-opit.md` niistä
yleistetyt opit — kirjoitettu niin että ne kelpaavat mihin tahansa paikallisen mallin projektiin,
ei vain tähän.

## Käyttöönotto

### Mitä tarvitset

- **Node 22.9 tai uudempi.** Sovellus käyttää Noden omaa SQLitea ja ajaa TypeScriptin suoraan,
  ilman käännösvaihetta.
- **llama.cpp-palvelin**, jossa on OpenAI-yhteensopiva päätepiste (`llama-server --host … --port
  8080`) ja ladattuna ohjeita seuraava malli. Kaikki tämän repon mittausluvut on ajettu
  `gemma4-26b`:llä; pienempi malli toimii, mutta luvut eivät ole vertailukelpoisia.
- Ei mitään muuta. Ei tiliä, ei avainta, ei verkkoyhteyttä ulos.

### Askeleet

```bash
git clone <repo> paikallinen-kalenteribot && cd paikallinen-kalenteribot
npm ci

cp docs/deploy/env.esimerkki .env      # tämä on ainoa konfigurointi
$EDITOR .env                           # täytä LLAMA_URL ja KALENTERI_DB_PATH

npm test                               # 364 testiä — ei vaadi mallia (stub), varmistaa asennuksen
npm run kylva                          # luo kannan, ajaa migraatiot, kylvää esimerkkiperheen
npm run sivu                           # käyttöliittymä osoitteessa http://<kone>:8124
```

`.env` luetaan automaattisesti kaikissa `npm run` -komennoissa. Kanta ja migraatiot syntyvät
itsestään ensimmäisellä avauksella — erillistä `migrate`-vaihetta ei ole.

Kokeile ilman selainta:

```bash
npm run lisaa -- "ensi torstaina klo 17 jalkapallo"
npm run kutsu -- "vietämme päiväkodin pihatapahtumaa laskiaistiistaina 17.2. klo 8.30-9.30"
```

### Oma perhe tilalle

`siemen/perhe.json` on **dataa, ei koodia** — se on tarkoitettu muokattavaksi. Kirjoita siihen
omat henkilösi, heidän nimimuotonsa ja piirteensä (päiväkoti, koulu, ryhmä, harrastus, joukkue)
sekä paikat, ja aja `npm run kylva` uudestaan. Kylvö on idempotentti eikä pyyhi sitä mitä malli on
matkan varrella oppinut.

Piirre on siellä siksi, että malli voi päätellä kenestä viesti puhuu silloin kun nimeä ei mainita:
"päiväkodilta tullut tiedote" rajautuu niihin lapsiin joilla on kyseinen päiväkoti. Piirre
**rajaa ehdokasjoukkoa, se ei tunnista henkilöä** — kaksi lasta samassa päiväkodissa on oikea
vastaus, ei bugi, ja malli kysyy tarkennusta kun se ei voi valita.

Perhettä voi muokata myös selaimesta `/perhe`-näkymässä, ja jokainen rivi kantaa tiedon siitä
lisäsikö sen ihminen vai malli.

### Valinnaista

| mitä | miten |
|---|---|
| **ICS-feed** muuhun kalenterisovellukseen | `npm run ics` → `http://<kone>:8123/kalenteri.ics` |
| **Vienti Google-kalenteriin** | täytä `GOOGLE_*`-muuttujat `.env`:iin; ilman niitä vientijono vain kasvaa eikä mikään hajoa |
| **Wake-on-LAN** jos mallikone nukkuu | `ISOMANKELI_MAC` + `WOL_BROADCAST`; ilman MACia herätystä ei yritetä |
| **24/7-ajo** | systemd-yksiköt `docs/deploy/`:ssä, ohje `.claude/skills/kalenteri-ajo/` |

### Jos jokin ei toimi

- **Sivu ei vastaa** → `KALENTERI_SIVU_PORT` varattu, tai palvelu kuoli; aja `npm run sivu`
  edustalla ja katso virhe. Sivu kuuntelee `0.0.0.0`:aa eikä siinä ole autentikointia, joten pidä
  se lähiverkossa.
- **Malli ei vastaa** → tarkista `LLAMA_URL` (`curl $LLAMA_URL/models`) ja että `GEMMA_MALLI`
  vastaa listauksen tunnistetta. Yhteysvirhe tulkitaan nukkuvaksi koneeksi, ei bugiksi: kutsupolku
  yrittää herättää ja odottaa.
- **Tunnistus menee väärin** → katso `/loki` ja `/kutsut`: siellä on jokaisen mallikutsun prompti,
  vastaus, tokenit ja kesto. Ensimmäinen korjaus on `roles/`-prompti tai perhetieto, ei koodi.

## Mitä sisällä on

| polku | mitä |
|---|---|
| `src/` | sovelluslogiikka: kanta, tapahtumamalli, mallikutsut, työkalut, selainkäyttöliittymä |
| `roles/` | roolipromptit — promptit asuvat yhdessä paikassa, ei kopioina koodissa |
| `siemen/perhe.json` | esimerkkiperhe; korvaa omallasi |
| `tests/` | 364 testiä; mallikutsut stubattuina (`GEMMA_STUB=true`), erillinen testikanta |
| `tests/fixtures/` | evaljoukko: 37 aitoa viestiä käsin tehtyine gold-luokitteluineen |
| `docs/mittaukset/` | mittausten raakatulokset |
| `docs/gemma-opit.md` | mitä paikallisesta mallista opittiin, mittaus kerrallaan |
| `specs/`, `SPEC.md`, `VISION.md` | speksivetoinen kehityshistoria: mitä rakennettiin ja miksi |
| `.claude/skills/` | domain-skillit, joiden kautta työ tehdään (`kalenteri-*`) |

## Datasta: fixture on pseudonymisoitua aitoa dataa

`tests/fixtures/vanhat-viestit.json` on **oikeaa** viestiliikennettä — koulun ja päiväkodin
tiedotteita, perheen omia merkintöjä — edeltävän WhatsApp-botin kannasta. Se on tämän projektin
mittatikku, koska keksityt esimerkit ovat aina liian siistejä: aidoissa viesteissä päivämäärä on
kesken lauseen, sama asia toistuu kahdesti eri sanoin ja puolet tiedosta on rivien välissä.

Henkilöiden, koulujen, päiväkotien, kaupunginosien ja seurojen nimet on korvattu
johdonmukaisilla pseudonyymeillä (`Aatos`, `Eero`, `Nelli`, `Sanna`, `Havukallio`, …). Viestien
rakenne, kieli ja ajankohdat ovat ennallaan, joten mittaukset ovat vertailukelpoisia — mutta
mikään täällä ei osoita oikeaan perheeseen. Ks. `.claude/skills/kalenteri-julkaisu/`.

`npm run tarkista` on portti joka estää oikean nimen, osoitteen tai avaimen päätymisen tänne. Se
ajetaan ennen jokaista committia. Jos otat repon omaan käyttöösi, oma perheesi elää `.env`:issä ja
kannassa — kumpikaan ei ole versionhallinnassa.

> Huom: `docs/vanha-botti.md`, johon muutama dokumentti viittaa, on paikallinen muistiinpano
> vanhan botin rakenteesta eikä kuulu julkiseen repoon.

## Tila

Toimii ja on päivittäisessä käytössä: viestin vastaanotto, tapahtuman tunnistus, tarkentava
kysymys, perhetiedon käsin korjaus, ICS-feed ja vienti Google-kalenteriin. Kehitys jatkuu
`SPEC.md`:n mukaan; suunta on `VISION.md`:ssä.

Kieli on suomi — sekä käyttöliittymässä, koodissa että dokumenteissa. Se on tarkoituksellista:
malli lukee suomenkielisiä viestejä, ja käsitteiden kääntäminen kesken matkan on virhelähde.

## Lisenssi

MIT, ks. `LICENSE`.
