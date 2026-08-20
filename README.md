# paikallinen-kalenteribot

Perheen kalenteri, jota ajaa **paikallinen kielimalli**. Ei pilveä, ei API-avaimia, ei dataa ulos
talosta: malli pyörii llama.cpp:llä omalla koneella, ja kaikki tapahtumat elävät yhdessä
SQLite-tiedostossa.

Käytännössä: kirjoitat puhelimen selaimesta *"ti 31.3. klo 12 Nellin vasu"* tai liität päiväkodin
tiedotteen sellaisenaan, ja malli päättää kenestä on kyse, milloin ja mitä kalenteriin kirjataan.
Kun se ei tiedä, se kysyy.

Tavoite yhdellä rivillä: **muistan tehdä lasten hoito-, koulu- ja palaveriasiat ajallaan, koska
kaikki tieto valuu yhteen paikalliseen kalenteriin ja muistuttaa itse itsestään.**

---

## Sisällys

- [Idea](#idea)
- [Periaatteet](#periaatteet)
- [Miten se toimii](#miten-se-toimii)
- [Autonomiaportaat](#autonomiaportaat--mitä-malli-saa-hoitaa)
- [Mittaaminen](#mittaaminen-on-halpaa-joten-sitä-tehdään-paljon)
- [Skilliperhe](#skilliperhe-kalenteri-)
- [Käyttöönotto](#käyttöönotto)
- [Datasta](#datasta-fixture-on-pseudonymisoitua-aitoa-dataa)
- [Hakemistot](#hakemistot)

---

## Idea

Projekti on kalenterin lisäksi **koeasetelma**: kuinka pitkälle 26B-kokoinen paikallinen malli
yltää itsenäisesti, kun sille annetaan vastuuta askel kerrallaan sen sijaan että koodi tekisi
päätökset sen puolesta.

Kalenteri on hyvä koekenttä, koska se on armoton. Viesti *"Muista hae herkut 15.30"* ei kerro
päivää. *"Sunnuntaina uimaan 12.00-14.00"* on suhteellinen päiväys, joka riippuu viestin
saapumishetkestä. Päiväkodin tiedote mainitsee kolme päivättyä asiaa, joista vain yksi on
kalenteritapahtuma — kaksi muuta ovat muistutuksia ottaa villasukat mukaan. Ja *"neuvola"*
yksinään ratkeaa vain katsomalla kenellä perheessä on aiemmin ollut neuvola.

Näissä ei ole yhtä oikeaa regexiä. On päättelyä — ja kysymys kuuluu, kuinka paljon siitä
päättelystä paikallinen malli kestää harteillaan.

## Periaatteet

**Kaikki paikallista.** Malli, kanta ja käyttöliittymä pyörivät omalla raudalla. Pilvikalenteri ei
ole totuus vaan adapteri: totuus on oma SQLite, ja ulos tarjotaan ICS-feed jonka puhelin tilaa.

**Malli päättää, koodi tarjoilee.** Tämä on projektin kantava sääntö. Koodin tehtävä on antaa data
oikeassa muodossa — perhe ja piirteet raakana, lähitapahtumat, tämän päivän päivämäärä ja
viikkonumero — ei tehdä päätöstä mallin puolesta. **Kun tulos on väärä, ensimmäinen korjaus on
prompti tai työkalun muoto, ei uusi if-lause.** Koodiportti saa estää vain mahdottoman (viittaako
valinta oikeasti olemassa olevaan riviin, onko päivä kelvollinen); se ei arvostele mallin
tulkintaa.

Jokaisesta koodiportista kysytään: **onko tämä mitattu tarpeelliseksi vai oletettu?** Mittaamaton
portti on tämän projektin toistuvin virhe.

**Epävarmuus on ominaisuus, ei virhe.** `unclear` on kelvollinen vastaus ja johtaa tarkentavaan
kysymykseen. Hiljainen paras arvaus on pahempi kuin näkyvä kysymys — arvauksen huomaa vasta kun
lapsi on väärässä paikassa väärään aikaan. Siksi myös epäonnistumispolku kirjoitetaan promptiin
näkyväksi.

**Perhe on dataa, ei koodia.** Nimet, nimimuodot, päiväkodit, koulut ja harrastukset ovat
kannassa ja `siemen/perhe.json`:issa, eivät lähdekoodissa. Mallikin saa kirjoittaa sinne, ja
jokainen rivi kantaa tiedon siitä lisäsikö sen ihminen vai malli.

**Pieni erä kerrallaan.** Uusi vaihe ei ala ennen kuin edellisen testit ovat vihreitä. Hajonnut
askel perutaan yhdellä askeleella, ei hylätä koko suuntaa.

## Miten se toimii

```
teksti ─→ malli agenttina, työkaluineen:
        → työkalu: perhe + piirteet raakana kannasta
        → työkalu: lähitapahtumat ja aiemmat samannimiset (uusi vai muutos -aineisto)
        → työkalu: tämä päivä ja viikkonumero (kalenterifakta, ei päättelyä)
        → malli päättää: kuka, mikä päivä ja aika, uusi | muutos | unclear, perustelu
        → kevyt portti: onko valinta olemassa, onko päivä kelvollinen
        → unclear ─→ malli muotoilee tarkentavan kysymyksen
                     ihminen vastaa ─→ malli tallentaa opitun perhetietoon itse
```

Tunnistuksen tukena on neljä muistia: **perhetieto** (kuka, mikä ryhmä, mikä koulu),
**paikkatieto**, **tapahtumamuisti** (mitä kalenterissa jo on — tärkein yksittäinen tunnistusapu)
ja **korjausmuisti** (kun ihminen korjasi tunnistuksen, mitä hän korjasi). Korjaus on sovelluksen
arvokkain yksittäinen datapiste; se ei saa hukkua lokiin.

Piirre — päiväkoti, koulu, ryhmä, harrastus, joukkue — **rajaa ehdokasjoukkoa, se ei tunnista
henkilöä.** Kaksi lasta samassa päiväkodissa on oikea vastaus eikä bugi: päiväkodilta tullut
tiedote osoittaa molempiin, ja malli kysyy tarkennusta jos sillä on väliä kummasta on kyse.

## Autonomiaportaat — mitä malli saa hoitaa

Toinen akseli sen rinnalla *mitä sovellus osaa*: kuinka paljon siitä on mallin vastuulla. Porras
avataan vasta kun edellinen on **mitattu**, ja jokainen porras kirjaa oppinsa
`docs/gemma-opit.md`:hen.

| porras | mitä koodi teki ennen | mitä malli saa hoitaa |
|---|---|---|
| **A1** | kaiken | yksi rakenteinen kutsu: valitse henkilö listasta, palauta kentät tai `unclear` |
| **A2** | koodi haki datan valmiiksi | **työkalut**: malli hakee itse perheen, piirteet ja lähitapahtumat |
| **A3** | koodi päätti järjestyksen | **monivaiheinen ketju**: hae → tulkitse → tarkista → kirjoita, mallin valitsemassa järjestyksessä |
| **A4** | koodi normalisoi päivät ja ajat | **ajan päättely**: "ensi torstai", viikkonumerot, vuodeton päiväys |
| **A5** | koodi erotti uuden ja muutoksen | **muutospolku**: löydä oikea tapahtuma monen ehdokkaan joukosta |
| **A6** | — | **konteksti yli ajon**: tarkennuskysymys ja vastaus samassa säikeessä |
| **A7** | — | **aliagentit**: monta viestiä tai tapahtumaa rinnakkain omissa konteksteissaan |

Korjausjärjestys hajonneelle portaalle on aina sama: **prompti → työkalun muoto → kehyksen
mekanismi → vasta viimeisenä koodiportti.**

## Mittaaminen on halpaa, joten sitä tehdään paljon

Paikallinen malli ei laskuta tokeneista. Sama koe voi ajaa sata kertaa yöllä. Siksi täällä
mitataan paljon ja arvaillaan vähän — ja mittaus on ainoa peruste avata seuraava porras.

- `tests/fixtures/` — evaljoukko: 37 aitoa viestiä ja käsin tehty gold-luokittelu. Gold on
  totuus; vanhan botin tulos on mukana **vertailulukuna, ei tavoitteena**.
- `docs/mittaukset/` — jokaisen mittauksen raakadata: mitä kysyttiin, mitä malli vastasi.
- `docs/gemma-opit.md` — mitä niistä opittiin, kirjoitettuna niin että ne kelpaavat **mihin
  tahansa paikallisen mallin projektiin**, ei vain tähän.

Onnistumisprosentti lasketaan **vaiheittain** — normalisointi, henkilö, uusi-vai-muutos — ei
yhtenä lukuna. "52 %" ei kerro mitä korjata.

Jokainen mallikutsu auditoidaan kantaan: prompti, vastaus, tokenit, kesto, onnistuiko. Selaimen
`/kutsut`- ja `/loki`-näkymät lukevat tätä. "Miten hyvin malli osaa" on mitattava luku, ei fiilis.

## Skilliperhe (`kalenteri-*`)

Työ tehdään Claude Code -skillien kautta. Jokainen skilli omistaa yhden domainin ja tietää
**miten juuri tämä toteutus toimii**: missä koodi on, miten sitä testataan, ja mitä pitäisi tehdä
jos taustajärjestelmä vaihdetaan. Se vaihdettavuus on skillien olemassaolon syy — geneerinen
osaaminen mallilla on jo, mutta "Googlessa piti hoitaa RRULE, värit ja service account, joten
Applelle tarvitaan nämä samat" ei löydy mistään muualta.

Skillit ovat `.claude/skills/`:ssä ja luettavissa sellaisenaan, vaikka et käyttäisi Claude Codea —
ne ovat samalla tämän järjestelmän dokumentaatio.

### Orkestrointi

| skilli | omistaa |
|---|---|
| **`kalenteri-pm`** | `SPEC.md`, koko kehityslooppi ja taskien reititys. **Ihmisen ainoa sisäänkäynti.** Ottaa löysän idean, grillaa sen teräväksi speksiksi, ja ajaa sen taski kerrallaan reitittäen jokaisen sille skillille joka omistaa domainin. Pysähtyy blokkeriin ja kysyy ihmiseltä sen sijaan että arvaisi läpi. Luo puuttuvan skillin kun taski tarvitsee sellaista, ja retro-moodissa parantaa looppia itseään. |

### Sovelluksen domainit

| skilli | omistaa |
|---|---|
| **`kalenteri-db`** | SQLite-skeema, migraatiot, testi-isolaatio, auditointitaulut. Myös sen, ettei mikään muu moduuli avaa kantaa itse. |
| **`kalenteri-kalenteri`** | Tapahtumamalli (ajallinen / koko päivä / monipäiväinen / toistuva), tapahtumamuisti jonka malli näkee, muutosten kirjaus, ICS/CalDAV-feed ja kalenteribackendin vaihto. |
| **`kalenteri-rag`** | Perhetieto: henkilöt, nimimuodot, piirteet, paikat ja aliakset — sekä se työkalu joka tarjoilee ne mallille **raakana**. Vastaa kysymykseen "mistä malli tietää kuka Nelli on" ja siihen, onko tunnistusvirhe datassa vai promptissa. |
| **`kalenteri-parsinta`** | Ajan ja tekstin deterministinen normalisointi: päivämäärät, kellonajat, viikkonumerot, vuosipäättely. Omistaa myös vastauksen *"milloin tämä moduuli poistetaan"* — se on suunniteltu korvattavaksi mallilla portaassa A4. |
| **`kalenteri-admin`** | Selainkäyttöliittymä: chat, kalenterinäkymät, ajojono, mallikutsujen jälki. Se millä ihminen käyttää koko sovellusta puhelimella. |
| **`kalenteri-ajo`** | Käyttöönotto ja ajossa pysyminen: systemd-yksiköt, portit, env-tiedosto repon ulkopuolella, käynnistys bootissa, toipuminen kaatumisesta. Omistaa sen että kaikki muu on pystyssä ilman ihmistä. |

### Malli ja kehys

| skilli | omistaa |
|---|---|
| **`kalenteri-gemma`** | Roolipromptit (`roles/*.md`), promptivarianttien mittaus, **"gate vai luota" -päätös** ja se mitä luvut tarkoittavat. Tänne tullaan kysymyksellä "osaako malli tämän" — ja vastaus on mittaus, ei mielipide. |
| **`kalenteri-flueagents`** | Agenttien **luotettavuus**: saako systemprompti ja työkalujoukko mallin tekemään monivaiheisen tehtävän oikein *joka kerta*, ei vain kerran. Omistaa eskaloivan testiloopin ja `docs/gemma-opit.md`:n. |
| **`kalenteri-fluetools`** | Yksittäisten työkalujen rakentaminen ja testaus oikeaa rajapintaa vasten: "osaako malli käyttää tätä". |
| **`kalenteri-flue`** | Agenttikehys itse — vastaa "miten Fluessa tehdään X" kehyksen omista dokeista, ei muistista. Tänne tullaan kun vika saattaa olla kehyksen mekaniikassa eikä promptissa. |

### Julkaisu

| skilli | omistaa |
|---|---|
| **`kalenteri-julkaisu`** | Julkaisuraja: mikä on julkista ja mikä ei. Pseudonyymikartta, skanneri ja vastaus kysymykseen "voiko tämän commitata". Ks. alla. |

Skillejä luodaan **vasta kun ensimmäinen taski niitä tarvitsee** — ei tyhjiä kuoria etukäteen.
`kalenteri-muistutus` (klo 18 -ajo, "ota mukaan" -päättely), `kalenteri-chat` (Telegram/WhatsApp)
ja `kalenteri-integraatiot` (Wilma, eVaka) ovat suunnitelmassa mutta eivät vielä olemassa.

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
git clone https://github.com/Mokkatrukki/paikallinen-kalenteribot
cd paikallinen-kalenteribot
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
omat henkilösi, heidän nimimuotonsa ja piirteensä sekä paikat, ja aja `npm run kylva` uudestaan.
Kylvö on idempotentti eikä pyyhi sitä mitä malli on matkan varrella oppinut. Perhettä voi muokata
myös selaimesta `/perhe`-näkymässä.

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
  vastaa listauksen tunnistetta. Yhteysvirhe tulkitaan nukkuvaksi koneeksi eikä bugiksi:
  kutsupolku yrittää herättää ja odottaa.
- **Tunnistus menee väärin** → katso `/loki` ja `/kutsut`: siellä on jokaisen mallikutsun prompti,
  vastaus, tokenit ja kesto. Ensimmäinen korjaus on `roles/`-prompti tai perhetieto, ei koodi.

## Datasta: fixture on pseudonymisoitua aitoa dataa

`tests/fixtures/vanhat-viestit.json` on **oikeaa** viestiliikennettä — koulun ja päiväkodin
tiedotteita, perheen omia merkintöjä — edeltävän WhatsApp-botin kannasta. Se on tämän projektin
mittatikku, koska keksityt esimerkit ovat aina liian siistejä: aidoissa viesteissä päivämäärä on
kesken lauseen, sama asia toistuu kahdesti eri sanoin ja puolet tiedosta on rivien välissä.

Henkilöiden, koulujen, päiväkotien, kaupunginosien ja seurojen nimet on korvattu
johdonmukaisilla pseudonyymeillä (`Aatos`, `Eero`, `Nelli`, `Sanna`, `Havukallio`, …). Viestien
rakenne, kieli ja ajankohdat ovat ennallaan, joten mittaukset ovat vertailukelpoisia — mutta
mikään täällä ei osoita oikeaan perheeseen.

Rajaa vartioi portti: **`npm run tarkista`** skannaa työpuun tai staged-sisällön ja kaatuu jos
oikea nimi, osoite, MAC, sähköposti tai avain on päätymässä committiin. Sen hakusanat luetaan
repon ulkopuolelta, joten skanneri itse ei ole vuoto. Jos otat repon omaan käyttöösi, oma perheesi
elää `.env`:issä ja kannassa — kumpikaan ei ole versionhallinnassa.

> Huom: `docs/vanha-botti.md`, johon muutama dokumentti viittaa, on paikallinen muistiinpano
> vanhan botin rakenteesta eikä kuulu julkiseen repoon.

## Hakemistot

| polku | mitä |
|---|---|
| `src/` | sovelluslogiikka: kanta, tapahtumamalli, mallikutsut, työkalut, selainkäyttöliittymä |
| `roles/` | roolipromptit — promptit asuvat yhdessä paikassa, ei kopioina koodissa |
| `siemen/perhe.json` | esimerkkiperhe; korvaa omallasi |
| `migrations/` | SQLite-migraatiot, ajautuvat itsestään kannan avauksessa |
| `tests/` | 364 testiä; mallikutsut stubattuina (`GEMMA_STUB=true`), erillinen testikanta |
| `tests/fixtures/` | evaljoukko: 37 aitoa viestiä käsin tehtyine gold-luokitteluineen |
| `docs/mittaukset/` | mittausten raakatulokset |
| `docs/gemma-opit.md` | mitä paikallisesta mallista opittiin, mittaus kerrallaan |
| `docs/deploy/` | systemd-yksiköt ja env-malli |
| `SPEC.md`, `VISION.md`, `specs/` | nykyinen erä, suunta, ja arkistoidut speksit |
| `plans/` | yksittäisten ongelmien selvittelymuistiinpanot |
| `.claude/skills/` | domain-skillit (`kalenteri-*`) — samalla järjestelmän dokumentaatio |

## Tila

Toimii ja on päivittäisessä käytössä: viestin vastaanotto, tapahtuman tunnistus, tarkentava
kysymys, perhetiedon käsin korjaus, ICS-feed ja vienti Google-kalenteriin. Kehitys jatkuu
`SPEC.md`:n mukaan; suunta on `VISION.md`:ssä.

Kieli on suomi — sekä käyttöliittymässä, koodissa että dokumenteissa. Se on tarkoituksellista:
malli lukee suomenkielisiä viestejä, ja käsitteiden kääntäminen kesken matkan on virhelähde.

## Lisenssi

MIT, ks. `LICENSE`.
