---
name: kalenteri-admin
description: Sivun omistaja kalenteri-ja-huomio-appissa — se selainkäyttöliittymä (chat, kalenterinäkymät, ajojono, Gemma-kutsujen jälki) jolla ihminen käyttää koko sovellusta puhelimella. Käytä kun kysytään "tee sivu", "muuta sivua", "admin-näkymä", "chat", "uusi näkymä", "miksi tämä tapahtuma on tässä", "näytä gemma-kutsut", "vientijono", "poista roskatapahtuma", "sivu ei päivity", "näyttää rikkinäiseltä puhelimessa", tai kun mikä tahansa `/`-alkuinen polku pitää lisätä tai korjata. Omistaa `src/sivu.ts`:n ja `src/ajojono.ts`:n kokonaan. Ei omista tapahtumamallia (kalenteri-kalenteri), kannan skeemaa (kalenteri-db), perhetietoa (kalenteri-rag) eikä kysymyskanavan rajapintaa (kalenteri-fluetools).
---

# kalenteri-admin

Sivu on **ihmisen ainoa sisäänkäynti sovellukseen** ja **ihmisen silmä kantaan**. Kanta on totuus
(VISION §C2); sivu on paikka jossa se totuus näkyy kokonaisena: keskustelu, tapahtumat, mikä on
jonossa, mikä meni väärin.

**Sivu ei päätä mitään.** Tekstisyöte ajaa saman silmukka-agentin kuin CLI (`ajaViesti`
`src/cli.ts`:stä), käsin korjaus kulkee saman kirjoituspolun läpi. Jos sivulle syntyy oma
tulkintalogiikka, meillä on kaksi eri käytöstä samalle syötteelle — se vika maksoi spec 001:ssä
oman taskinsa (§B17).

## Mitä sivussa on nyt (spec 003, T27–T34)

| polku | mitä | huom |
|---|---|---|
| `/` | **chat**: keskusteluvirta kannasta, ajon tila, mallin kysymys vastauskenttineen virrassa, syötekenttä alalaidassa | `chatSivu()`. Ei otsikkoa — koko ruutu on virtaa |
| `/virta` | poll-vastaus: pelkkä virran sisältö + `x-ajossa`-otsake | sama merkkaus kuin sivulla (`virranSisalto()`); kaksi renderöintiä erkanisi |
| `POST /syote` | viesti **jonoon** (`jono.lisaa`) → 303 → `/` | ei koskaan hylkää, ei odota ajoa (§C4) |
| `POST /vastaus` | vastaus avoimeen kysymykseen → **samaan ajoon** | `jono.kanava.vastaa(id, teksti)` |
| `/tulevat` | tulevat tapahtumat + poistonappi | toistuva sarja on tuleva loppuehtoonsa asti, ei `alku`n mukaan |
| `/menneet` | menneet tapahtumat | tuonti toi menneisyyttä; ne eivät saa täyttää tulevia |
| `/kutsut` | `gemma_kutsut`: rooli, kesto, tokenit, ok/fail | "miten hyvin Gemma osaa" on luku, ei fiilis (VISION §C8) |
| `/vienti` | vientijono, poistojono, käsin laukaisu | §V16 ihmisen silmin |
| `/perhe` | perhetieto hallintamuodossa: henkilöt, nimimuodot, piirteet, paikat ja aliakset — **kirjaaja per rivi** (🌱 siemen / 🧍 käsin / 🤖 malli) | `perheNakyma()`. Kaikki kirjoitukset ovat POSTeja `/perhe`en `toimi`-kentällä ja menevät `src/perhe.ts`:n funktioihin (§V24). Poisto on pehmeä, poistettu rivi jää näkyviin palautusnapin kanssa. Muokkaus (nimi, rooli, laji) on samassa `<details>`-lohkossa |
| `/loki` | `loki`-taulu: suodatus `?taso=` ja `?lahde=`, uusin ensin, ajo-id linkkinä | `lokiNakyma()`. Suodatin on **GET-lomake**: jaettava linkki, toimii ilman JS:ää |
| `/ajo/:id` | yhden ajon elinkaari, keskustelu ja koneen jälki samalla sivulla | mihin `/loki`n ajo-linkki osoittaa; chatin virta on kaikkien ajojen sekoitus eikä vastaa "mitä tässä ajossa tapahtui" |
| `/tapahtuma/:id` | yksi rivi + syöte ja Gemma-kutsu josta se syntyi | "miksi tämä tapahtuma on tässä" ilman lokeja |
| `/kalenteri.ics` | ICS-feed | sama `vieIcs` kuin `src/ics-palvelin.ts` |
| `POST /poista` | poistaa rivin `poistaTapahtuma`n kautta | jonouttaa kalenterikopion poiston ensin (T26) |
| `/favicon.ico` | 204 | selain pyytää joka latauksella; 404 roskaisi lokin |

Navigaation lähde on **yksi taulukko** (`NAVI` `src/sivu.ts`:ssä). Uusi näkymä lisätään sinne,
ei jokaisen sivun HTML:ään erikseen.

## Rakenne

- **`src/sivu.ts`** — `node:http`, palvelinrenderöity HTML, ei build-vaihetta eikä JS-nippua, ei
  riippuvuuksia. Sisältö luetaan kannasta **joka pyynnöllä**. Ainoa selainpuolen JS on
  `POLL_SKRIPTI` (n. 35 riviä inline). Sivu on työkalu, ei tuote — sen pitää pysyä muutamassa
  sadassa rivissä.
- **`src/loki.ts`** — `info`/`varoitus`/`virhe`/`debug`/`nielty` + `haeLoki`. **Loki on havainto,
  ei portti**: mikään päätös ei saa riippua siitä mitä lokissa lukee, ja `loki()` ei koskaan heitä
  (lokitus joka kaataa kutsujansa kääntää havainnon viaksi).
- **`src/ajojono.ts`** — ajon elinkaari: `luoJono({db, aja, kanava})` → `lisaa`, `tila()`,
  `otaViimeisin()`, `tyhjenee()` (testeille), `kanava` (kirjaava kääre). Sivu ei käynnistä ajoja
  itse eikä pidä ajon tilaa muuttujassa.
- **Tila on kannassa, ei muistissa** (§C5): `ajot`, `keskustelu`, `loki` (migraatio 007,
  luku- ja kirjoitusfunktiot `src/ajot.ts` ja `src/loki.ts`). Prosessimuistissa on vain elävä ajo
  ja avoin kysymyksen lupaus (`src/kanava.ts`:n `sivuKanava`).
- **`escape()` jokaiseen kannasta tulevaan arvoon.** Otsikot ja mallin vastaukset ovat *dataa*,
  eivät luotettua merkkausta.
- Käynnistys `npm run sivu`, portti `KALENTERI_SIVU_PORT` (oletus 8124), osoite
  `KALENTERI_SIVU_HOST` (oletus `0.0.0.0`).

## Päivitys on poll, ei meta refresh (§B38, mitattu 2026-08-19)

Koe: ajo kesken, teksti kirjoitettuna kenttään, odota yksi 3 s:n `<meta http-equiv=refresh>`
→ kentän arvo `""`. Kahdesti, myös oikealla näppäimistösyötöllä. **Refresh pyyhkii kesken
kirjoitetun viestin**, ja chatissa ihminen kirjoittaa nimenomaan silloin kun ajo on kesken.

Poll (`/virta`, 3 s) vaihtaa vain `#virta`n sisällön. Kaksi suojaa, molemmat mitattu tarpeellisiksi:
1. **Fokus virran sisällä → kierros ohitetaan** kokonaan.
2. **Kirjoitetut arvot palautetaan swapin jälkeen** — puhelimessa näppäimistön sulkeminen vie
   fokuksen, ja ilman tätä puoliksi kirjoitettu vastaus katosi seuraavalla kierroksella (mitattu).

Pollaus alkaa vain kun `data-ajossa="1"` ja loppuu kun `/virta` vastaa `x-ajossa: 0`. Välilehden
piilottaminen pysäyttää sen, esiin ottaminen hakee heti tuoreen tilan. `<noscript>`-fallback on
`<meta refresh 5>` **paitsi kun kysymys on auki** — ilman JS:ää ei ole muuta suojaa.

§C4: lyhyt toistuva pyyntö on sallittu, **auki jäävä pyyntö ei**. Älä tee long pollia, SSE:tä tai
websockettia ilman että se on erikseen speksattu.

## Lokin lukeminen on eri asia kuin lokin kirjoittaminen (T34)

Kutsupolut kirjaavat (`grep -rn "from './loki.ts'" src/`): `ajojono` (ajon elinkaari), `ajo`
(CLI-ajo, `debug`), `putki` (jokainen kirjoitettu tapahtumarivi), `vienti` (jokainen yritys ja
jokainen epäonnistunut rivi), `kanava` (vastaamaton kysymys odotusaikoineen), `gemma`
(epäonnistunut kutsu), `sivu` (kaatunut pyyntö, käsin laukaistu vienti, poisto).

Näkymän säännöt, molemmat mitattu 390 px:llä:
- **`data_json` on `<details>`-elementissä suljettuna.** Auki se vei stack tracen kanssa koko
  ruudun yhdeltä riviltä, jolloin lokista ei näe mitä juuri tapahtui — sama vika kuin §R91:n
  murskattu sarake, eri suunnasta.
- **`taso` ja `lahde` ovat `nowrap`.** Lyhyt arvo ei saa katketa muotoon "kanav a" (§R91).

Tasovalinta on kohinan hallintaa: `debug` sille mikä toistuu joka ajolla (CLI-ajon alku/loppu,
"vientibackendia ei ole"), `info` sille mikä on tapahtuma (kirjoitus, vientiyritys), `varoitus`
sille mikä vaatii ihmisen katseen. Onnistunut Gemma-kutsu ei kirjaa mitään — se olisi lokin
suurin yksittäinen kasvaja, ja `/kutsut` näyttää sen jo.

**§V23 on koneellisesti tarkistettu**: `npm run v23` (`scripts/tarkista-v23.mjs`) lukee jokaisen
`catch`-haaran sulkuparia myöten ja vaatii siitä `throw`in, lokikutsun tai kommentin
`V23-poikkeus:` perusteluineen. Pelkkä `grep -n catch` kertoo missä haara alkaa, ei mitä siellä
tapahtuu — siksi tämä on skripti eikä silmämääräinen tarkistus.

## Perhenäkymä: sivu ei validoi (T36)

`/perhe` on ainoa näkymä joka *kirjoittaa muuta kuin tapahtumia*, ja sen sääntö on että se ei
tiedä perhetiedosta mitään: se purkaa lomakkeen ja kutsuu `src/perhe.ts`:ää samoilla funktioilla
joita mallin toolit kutsuvat, ainoa ero on `kirjaaja='kasin'` (§C1, §C6). Portti — tyhjä nimi,
sama nimimuoto kahdella henkilöllä, olematon id — on siellä ja **heittää**; sivu ottaa heiton
kiinni, kirjaa lokirivin ja ohjaa `/perhe?virhe=…`. 500-sivu olisi umpikuja lomakkeesta, mutta
virheen nieleminen olisi pahempi (§V23).

**Muokkaus ei ole sama asia kuin poista + lisää.** Koska poisto on pehmeä, poistettu rivi jää kiinni
menneisiin tapahtumiin: väärin kirjoitettu nimi korjattuna "poistamalla ja lisäämällä uudestaan"
jättäisi vanhan nimen historiaan ja loisi rinnakkaisen rivin. Siksi `/perhe`ssä on
`muokkaaHenkilo`/`muokkaaPaikka` — sama rivi, historia korjautuu mukana. `kirjaaja` **ei** vaihdu
muokatessa: se kertoo kuka rivin loi, ei kuka sitä viimeksi kosketti.

Kaksi asiaa jotka menivät tässä pieleen ja menevät uudestaan:
- **Lomakkeen esimerkkiteksti on perhetietoa.** `tests/perhe.test.ts` kieltää perheen nimet koko
  `src/`:stä, myös placeholderista (§R101). Kirjoita "nimimuoto tai taivutus", älä oikeaa nimeä.
- **CSS on template literalissa.** Backtick kommentissa (`` `.poista` ``) katkaisee sen ja TS
  kaatuu vasta oudolla virheellä `Property 'poista' does not exist on type '"…"'`.
- Rivin sisäinen nappi (✕, 🗑) ei peri `.poista`n 2.5 rem:iä riittävänä: tiheässä palasrivissä
  se on 40 px eli alle kosketusrajan (§R100).

## Mobiili (§V25)

- Yksi palsta, mobiili ensin. **Ei kiinteitä pikselileveyksiä** — mitat `rem`/`%`. Tarkistus:
  `grep -nP "(?<!max-)(?<!min-)width: *[0-9.]+px" src/sivu.ts` → tyhjä.
- Napit ja navigaatiolinkit ≥ 2.75 rem korkeat (sormenpää, ei hiiri).
- Leveä sisältö (taulukot) menee `.vieritin`-kääreeseen ja **vierittää itsensä**, ei sivua.
  Taulukolla on `min-width: 30rem`: ilman sitä sarakkeet kutistuvat kirjain kerrallaan ja otsikot
  katkeavat muotoon "k es to" (mitattu 390 px:llä).
- Mittaustapa: renderöi sivu 390 px leveään iframeen ja vertaa
  `documentElement.scrollWidth > clientWidth`. Silmämääräinen arvio ei kelpaa.

## Turva: sijainti on suojaus

Sivulla **ei ole autentikointia**, joten se ei saa olla julkisessa internetissä (§V19). LAN tai
tailnet. Chat-historia ja loki ovat perheen dataa — ne eivät muuta tätä sääntöä, ne kiristävät
sitä. Jos sivu joskus julkaistaan ulos, autentikointi tehdään *ennen* sitä, ei samassa taskissa.

## Verifiointi (tämän skillin oma)

1. `npx vitest run tests/sivu.test.ts` — `:memory:`-kanta, `portti: 0`, injektoitu `aja` (ei mallia,
   ei verkkoa). Testi ei koskaan varaa kiinteää porttia.
2. **Escapaus oikealla hyökkäysmerkkijonolla** kannassa (`<script>`-otsikko, `<img onerror>`
   mallin vastauksessa) — ei silmämääräisesti.
3. `grep -n "INSERT INTO tapahtumat" src/sivu.ts` → tyhjä (§V18: sivu ei kirjoita ohi
   kirjoituspolun), ja `npm run v23` vihreä (§V23: nielty virhe kirjaa aina lokirivin).
4. **Selainverifiointi kun muutat päivitystä tai layoutia**: käynnistä sivu tmp-kannalla, aja
   Playwrightilla, ja mittaa (a) säilyykö kirjoitettu teksti pollin yli, (b) 390 px ilman
   vaakavieritystä. Ilman kumpaakin mittausta layout-muutos on arvaus.
5. Testipalvelimet kuolevat sessioon: aja verifiointi tmp-kantaa vasten, älä koskaan prod-kantaa.

## Jos käyttöliittymä vaihdetaan (sivu → Telegram → mobiiliappi)

Nämä pitää hoitaa jokaisessa, ja lista on syy siihen että tämä skilli on olemassa:

- **Kysymyksen esittäminen ja vastauksen palautus samaan ajoon** — kanava-adapteri
  (`src/kanava.ts`), ei UI-kohtainen erikoistapaus.
- **Ajojono**: yksi ajo kerrallaan, viesti ei katoa, käynnistyksessä `kesken` → `katkesi`.
  `src/ajojono.ts` on UI-riippumaton — Telegram-adapteri käyttää samaa jonoa.
- **Ajon kesto**: 19–190 s ja isomankeli voi olla nukkumassa. Käyttöliittymä joka olettaa
  vastauksen sekunnissa on rikki tuotannossa.
- **Päivitysmekanismi**: jokaisessa UI:ssa on oma vastine sille miten kesken oleva ajo näkyy.
  Telegramissa se on viestin muokkaus, sivulla poll.
- **Poisto ja korjaus** — data tulee osittain vanhasta järjestelmästä eikä ole valmiiksi puhdasta.
- **Auditointinäkymä**: mikä prompt, mikä vastaus, montako tokenia, mikä nieltiin. Ilman sitä
  virheen syytä ei voi selvittää ilman palvelimelle kirjautumista. Loki on kannassa eikä UI:ssa,
  joten uusi käyttöliittymä perii sen — mutta *sen oma* kutsupolku (vastaanotto, lähetys,
  aikakatkaisu) pitää kirjata samalla tavalla, tai jälki katkeaa siihen mikä on uutta.

## Konteksti-kuri

`src/sivu.ts` on ~800 riviä ja `tests/sivu.test.ts` ~500 — **älä lue niitä kokonaan.** Paikanna
ensin (`grep -n "reitti\|app.get\|function renderoi" src/sivu.ts`), lue sitten vain osuma-alue
(`sed -n '120,190p'`). Koko tiedoston luku vie kontekstin yli 150k:n, ja se on tämän repon
suurin yksittäinen käyttökulu.

## Self-trigger

"tee sivu", "muuta sivua", "uusi näkymä", "admin", "chat ei päivity", "näytä kalenteri
selaimessa", "miksi tämä tapahtuma on tässä", "näytä gemma-kutsut", "poista tapahtuma sivulta",
"vientijono näkyviin", "näyttää rikkinäiseltä puhelimessa".
