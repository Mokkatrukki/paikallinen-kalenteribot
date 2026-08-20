# SPEC — V3: sivu käyttökuntoon — mobiilichat, logitus, perhetieto, 24/7

Status: valmis (arkistoitu 2026-08-20; T10 jatkuu spec 004:ssä rinnalla) · aloitettu 2026-08-19 · vaihe `VISION.md` V5 (admin)
Edellinen: `specs/002/SPEC.md` (V2 — tuonti + sivu + vienti; kaikki `x` paitsi T10 joka jatkuu tässä)

## §G

Hoidan perheen kalenterin puhelimen selaimesta arjen keskellä: kirjoitan viestin, näen keskustelun
etenevän ja vastaan mallin kysymykseen, korjaan perhetiedon kun tunnistus meni pieleen, ja näen
lokista mitä oikeasti tapahtui — ilman terminaalia ja ilman että palvelu kuolee kun suljen koneen.

**Ei tässä erässä** (käyttäjän päätös 2026-08-19): muistutukset klo 18 (VISION V3), Telegram,
tailscale, autentikointi. Chat on tässä *sivun* chat, ei viestisovellus.

## §C

- C1 **Sivu ei ole uusi päätöspaikka** (peritty spec 002 §C6, pysyy voimassa). Chat-syöte ajaa
  saman silmukka-agentin kuin CLI, perhetiedon käsin muokkaus kulkee samojen kirjoitusfunktioiden
  läpi kuin mallin toolit. Jos sivulle syntyy oma tulkinta, sama syöte käyttäytyy kahdella tavalla.
- C2 **LAN, ei autentikointia** (käyttäjän päätös 2026-08-19, peritty §V19). Sijainti on suojaus.
  Chat-historia ja loki ovat perheen dataa: ne eivät saa muuttaa sivun sijaintia julkiseksi.
- C3 **Loki on kantataulu, ei tiedosto** (käyttäjän päätös 2026-08-19). Sama paikka kuin
  `gemma_kutsut`: rakenteinen rivi jota voi suodattaa, ei tekstiä jota pitää grepata palvelimelta.
- C4 **Chat on taustaajo, ei pyyntö-vastaus.** Ajo kestää mitattuna 19–190 s (§R71) ja isomankeli
  voi olla nukkumassa. Yksikään käyttöliittymäpolku ei saa olettaa vastausta sekunnissa.
- C5 **Tila kestää uudelleenkäynnistyksen.** Keskustelu ja loki ovat kannassa; prosessimuistissa
  saa olla vain se mikä on aidosti ajonaikaista (elävä ajo, avoin kysymyksen lupaus).
- C6 **Perhetieto on dataa jota ihminen ja malli muokkaavat samaan tauluun** (VISION §C7).
  Kummankin kirjoitus merkitään lähteellä, jottei "kuka tämän aliaksen lisäsi" ole arvaus.
- C7 Testi-isolaatio ennallaan: `:memory:`-kanta, `GEMMA_STUB`, `GOOGLE_STUB`, portti `0`.

## §R

Numerointi jatkuu spec 002:sta (R1–R83).

| id | havainto | lähde |
|---|---|---|
| R84 | **Sivu pyörii ilman prosessinvalvontaa**: `ps` näyttää `node scripts/sivu.mjs` (pid 1769759) Claude-session bash-prosessin lapsena, ja `systemctl list-units \| grep kalenteri` on tyhjä. Sivu kuolee session mukana ja bootissa ei käynnisty mitään. "Täysin toimiva" ei siis ole totta tänään, ja syy on käyttöönotossa eikä koodissa | probe 2026-08-19 |
| R85 | `sudo -n` toimii ja `systemctl is-system-running` → `running` tässä LXC:ssä (`paja`, uid 1000 `<käyttäjä>`, ryhmä `sudo`). systemd-yksikkö on siis tehtävissä ilman uusia oikeuksia | probe 2026-08-19 |
| R86 | **Ajo on jo taustalla, historia ei**: `POST /syote` käynnistää `void aja(...)` eikä odota sitä (`src/sivu.ts:263–295`). Puuttuva osa ei ole taustaajo vaan (a) keskusteluhistoria — muistissa on vain `viimeisin` ja `kesken`, (b) automaattinen päivitys — mallin kysymys näkyy vasta kun ihminen lataa sivun uudestaan (kommentti `src/sivu.ts:265`), (c) toisen viestin kohtalo — ajon aikana lähetetty viesti päätyy `hylatty`-muuttujaan eikä koskaan aja | `src/sivu.ts`, luettu 2026-08-19 |
| R87 | Kannassa on 12 taulua (`migrations/001–006`); **keskustelulle ja lokille ei ole taulua**. `syotteet` tallentaa ihmisen tekstin mutta ei mallin vastausta eikä ajon tilaa. Koko `src/`:ssä on 9 `console.*`-kutsua eikä muuta lokitusta — kaatunut ajo näkyy vain siinä prosessissa jonka stdoutia kukaan ei lue | probe 2026-08-19 |
| R88 | Perhetiedon tauluissa on jo lähdesarake aliakselle (`migrations/003-alias-lahde.sql`), eli §C6:n merkintä on osin olemassa — mutta kirjoituspolku on tänään siemenskripti (`npm run kylva`) ja mallin toolit. Sivulta ei pääse käsiksi. §R73 näytti mitä tämä maksaa: prod-kanta oli 41 tapahtuman jälkeen ilman perhettä, ja vika näkyi vasta live-ajon mallivastauksena | probe 2026-08-19 |

| R89 | **`<meta http-equiv=refresh>` pyyhkii kesken kirjoitetun tekstin**: ajo kesken, teksti kentässä, yksi 3 s:n kierros → kentän arvo `""`. Toistettu kahdesti, myös oikealla näppäimistösyötöllä. Syy: refresh on täysi navigaatio, ei osittainen päivitys | selainkoe (Playwright) 2026-08-19 |
| R90 | **Poll-fetch säilyttää kirjoitetun tekstin vain jos arvot palautetaan swapin jälkeen.** Pelkkä "ohita kierros kun fokus on kentässä" ei riitä: fokuksen vienti (puhelimessa näppäimistön sulkeminen) päästi seuraavan kierroksen tyhjentämään puoliksi kirjoitetun vastauksen. Molemmat suojat mitattu erikseen | selainkoe 2026-08-19 |
| R91 | **Sivun 6 näkymää mahtuvat 390 px:iin ilman vaakavieritystä** (`scrollWidth == clientWidth`) kun leveä taulukko vierittää itsensä `.vieritin`-kääreessä. Ilman taulukon `min-width`iä sarakkeet kutistuvat kirjain kerrallaan ja otsikot katkeavat muotoon "k es to" — mahtuu, mutta ei ole luettava | selainkoe 390×844 2026-08-19 |

| R92 | **Kaksi prosessia samaan SQLite-kantaan yhtä aikaa kaatoi migraation**: `kalenteri-sivu` ja `kalenteri-ics` käynnistyivät samalla sekunnilla, molemmat lukivat "007 ei ajettu", jälkimmäinen kaatui `UNIQUE constraint failed: schema_migrations.versio`. `Restart=always` toipui 6 s:ssa, joten vika olisi jäänyt näkymättä ilman journalia. Korjattu `BEGIN IMMEDIATE` + uudelleentarkistus lukon takana | tuotantokäynnistys 2026-08-19 |
| R93 | **`systemd-analyze verify` nappasi hiljaisen konfiguraatiovirheen**: `StartLimitIntervalSec` oli `[Service]`-osiossa, jossa systemd ohittaa sen ilmoittamatta. Oikea paikka on `[Unit]`. Yksikkö "toimi" molemmissa tapauksissa — ero näkyisi vasta kaatumissilmukassa | probe 2026-08-19 |
| R94 | Vienti-env pääsi ensimmäistä kertaa sivun prosessiin (§B36): `/vienti` näyttää nyt kohdekalenterin id:n eikä "Kohdekalenteria ei ole asetettu", ja jono on tyhjä. Kohdekalenterin id ei ollut kirjattuna mihinkään — se haettiin service accountin `calendarList`ista (`owner`-rooli, yksi osuma) | probe 2026-08-19 |

| R95 | **`grep -rn "catch" src/` ei tarkista §V23:a** — se kertoo missä haara alkaa, ei mitä siellä tapahtuu. Sulkuparia myöten lukeva skripti (`npm run v23`) löysi 8 haaraa jotka grep olisi hyväksynyt silmäyksellä: 6 gemma.ts:ssä (jäsennys, WoL-odotus, uudelleenyrityssilmukka), kanavan aikakatkaisu ja selainpuolen poll. Kaikki osoittautuivat aidoiksi poikkeuksiksi, mutta vasta luettuina — ja ne on nyt merkitty `V23-poikkeus:`-kommentilla eikä jätetty oletuksen varaan | T34 2026-08-19 |
| R96 | **Yksi stub-ajo tuottaa 4 lokiriviä** (`Viesti jonoon`, `Ajo alkoi`, `Ajo valmis`, `Vientibackendia ei ole` `debug`). Oikea ajo lisää tähän CLI-ajon alun ja lopun (`debug`), yhden rivin per kirjoitettu tapahtuma, kysymykset ja epäonnistuneen Gemma-kutsun — arviolta 7–10 riviä + tapahtumat. §B39:n mittaus on siis tehty, ja retentio ei ole vielä kiireellinen | mittaus 2026-08-19 |
| R97 | **Auki oleva `data_json` teki lokista lukukelvottoman 390 px:llä**: yksi stack tracen sisältävä rivi vei koko ruudun, jolloin "mitä juuri tapahtui" ei näkynyt lainkaan. `<details>`-kääre (suljettu) palautti 7 riviä yhteen ruutuun. Sama §R91:n vika toisesta suunnasta: siellä sarake murskaantui, tässä se paisui | selainkoe 390×844 2026-08-19 |
| R98 | **Lähde on kaksi akselia, ei yksi**: `lahde` (`siemen\|tarkennus\|korjaus`) kertoo *miksi* rivi syntyi, §C6:n kysymys on *kuka* sen kirjasi. Ihmisen sivulta tekemä korjaus ja mallin ajon aikana tekemä korjaus ovat molemmat `lahde='korjaus'` — yhteen sarakkeeseen pakattuna juuri se ero olisi kadonnut. T35 lisäsi `kirjaaja`n (`siemen\|kasin\|agentti`) viiteen perhetauluun (migr. 008); vanhat `tarkennus\|korjaus`-rivit backfillattiin `agentti`ksi, mikä on havainto eikä oletus: käsin kirjoituksen rajapintaa ei ollut olemassa ennen tätä taskia | T35 2026-08-19 |
| R99 | **Perhetiedon poiston on oltava pehmeä**: `tapahtuma_henkilot.henkilo_id` on `ON DELETE CASCADE` ja `tapahtumat.paikka_id` `ON DELETE SET NULL`, joten kova poisto muuttaisi menneitä tapahtumia takautuvasti — henkilö katoaisi tapahtumasta ja paikka tyhjenisi. Poisto = `aktiivinen = 0` molemmille (`paikat` sai lipun 008:ssa, `henkilot`illa se oli jo). Mallille tarjoiltava `haePerhe` suodattaa poistetut, hallintanäkymä näyttää ne | T35 2026-08-19 |

| R100 | **Perhetiedon rivinapit jäivät alle kosketusrajan**: `.poista` on 2.5 rem (40 px), mikä riitti tapahtumalistan harvassa rivissä mutta ei `/perhe`n tiheässä palasrivissä jossa ✕ on tekstin vieressä. Mitattu selaimella 390 px:llä, korjattu omalla säännöllä (`.palanen .poista` 2.75 rem) — sama luokka, eri tiheys | T36 selainkoe 2026-08-19 |
| R101 | **Nimikielto osui lomakkeen placeholderiin**: `tests/perhe.test.ts`:n invariantti (perheen nimet eivät saa esiintyä `src/`-logiikassa) kaatui esimerkkitekstistä "esim. Nellille". Havainto on että invariantti kattaa myös käyttöliittymätekstin, ei vain logiikkaa — ja se on oikein: sivun esimerkki on yhtä lailla kovakoodattu perhetieto | T36 2026-08-19 |
| R102 | **Prod käynnistyi vahingossa uudelle koodille**: testiserverin siivous (`pkill -f sivu.mjs`) osui systemd-yksikköön, `Restart=always` nosti sen 1 s:ssa ja `/perhe` vastaa nyt myös portissa 8124. §B43 (vanha koodi tuotannossa) siis poistui sivun osalta — vahingossa, mikä on itsessään havainto: deploy tapahtuu tässä repossa yhä sivutuotteena eikä taskina | T36 2026-08-19 |

| R103 | **Muokkaus ei vaihda `kirjaaja`a**: ihmisen sivulta korjaama siemenrivi jää `kirjaaja='siemen'`, koska `muokkaaHenkilo`/`muokkaaPaikka` eivät ota kirjaajaa. Sarake vastaa kysymykseen "kuka rivin *loi*", ei "kuka sitä viimeksi kosketti" — mitattu selainkokeella (paikka id=1 nimi vaihtui, kirjaaja ei). Riittääkö tämä, on `kalenteri-rag`in päätös eikä sivun (§B45) | T36 selainkoe 2026-08-19 |
| R104 | **Deploy on kaksi yksikköä yhdellä komennolla**: `systemctl restart kalenteri-sivu kalenteri-ics` nosti molemmat 3 s:ssa, `/perhe` vastaa portissa 8124 uudella koodilla ja ICS portissa 8123 (200). §R92:n migraatiokilpailua ei toistunut yhtäaikaisessa käynnistyksessä — `BEGIN IMMEDIATE` pitää | deploy 2026-08-19 |

## §T

| id | st | skill | task |
|---|---|---|---|
| T31 | x | kalenteri-db | **Migraatio 007: keskustelu + loki.** `keskustelu(id, ajo_id, rooli, teksti, luotu_at)` — rooli `ihminen` \| `malli` \| `kysymys` \| `vastaus` \| `jarjestelma`, ja `ajot(id, teksti, tila, alkoi_at, paattyi_at, virhe)` jossa `tila` ∈ `jonossa`/`kesken`/`valmis`/`kaatui`/`katkesi`. `loki(id, aika, taso, lahde, viesti, data_json, ajo_id)`. **Miksi kaksi taulua eikä yksi**: keskustelu on ihmiselle näytettävä virta, loki on koneen jälki — ne suodattuvat eri kysymyksillä ja kasvavat eri tahtiin. `syotteet` säilyy eikä sitä korvata: se on mallin näkemä syöte, keskustelu on ihmisen näkemä. Testi: idempotentti migraatio, FK-käytös kun ajo poistetaan, ja indeksi jolla sivun kysely ei skannaa koko lokia |
| T32 | x | kalenteri-admin | **Ajojono: viesti ei katoa eikä jää roikkumaan.** Ajon aikana lähetetty viesti menee jonoon (`tila='jonossa'`, §R86c: nyt se katoaa `hylatty`-muuttujaan) ja ajetaan kun edellinen valmistuu. Käynnistyksessä `kesken`-tilaan jääneet ajot merkitään `katkesi` syyn kanssa — hiljainen ikuinen "kesken" on pahempi kuin näkyvä katkos (sama periaate kuin §V16). Ajot yhä yksi kerrallaan (malli ja isomankeli ovat yksi resurssi), mutta *jono* on näkyvä ja kestävä. Testi: kaksi viestiä peräkkäin stub-ajolla → molemmat ajetaan järjestyksessä; simuloitu restart kesken ajon → `katkesi` |
| T33 | x | kalenteri-admin | **Chat-näkymä mobiiliin.** `/` on keskusteluvirta kannasta (T31): viestit aikajärjestyksessä, ajon tila näkyvissä, mallin kysymys vastauskenttineen virrassa eikä erillisenä laatikkona. **Päivittyy itsestään** niin kauan kuin ajo on kesken (halvin riittävä keino ensin — `<meta http-equiv=refresh>` tai pieni `fetch`-poll; §C4 kieltää pitkän auki jäävän pyynnön). Mobiililayout: yksi palsta, kosketuskokoiset napit, syötekenttä alalaidassa, ei vaakavieritystä. Nykyiset näkymät (`/menneet`, `/kutsut`, `/vienti`, `/tapahtuma/:id`) pysyvät ja saavat saman leveyssäännön. Testi: `:memory:`-kanta + `portti: 0`, escapaus `<script>`-otsikolla, ja ettei sivu kirjoita tapahtumaa ohi kirjoituspolun (§V18) |
| T34 | x | kalenteri-admin | **Logituksen kutsupolut + `/loki`-näkymä.** Jokainen ajo (alku, loppu, kesto), kirjoitus kantaan, vientiyritys ja **jokainen nielty virhe** kirjaa rivin (T31:n taulu). Näkymä `/loki`: suodatus tasolla ja lähteellä, uusin ensin, ajo-id linkittää keskusteluun. Erityisesti ne kohdat joissa virhe tänään katoaa: `src/sivu.ts`:n `.catch`, `laukaiseVienti`in `void`-kutsut, kanavan aikakatkaisu. **Ei uutta päätöslogiikkaa** — loki on havainto, ei portti |
| T35 | x | kalenteri-rag | **Perhetiedon kirjoitusrajapinta käsin muokkaukselle.** Henkilö, alias, piirre, paikka, paikka-alias: lisää / muokkaa / poista yhtenä moduulina jota sekä mallin toolit että sivu käyttävät (§C1). Jokainen rivi kantaa lähteen (`kasin` \| `agentti`, §C6, §R88 — aliaksella se on jo). Validointi vain mahdottoman estoon: tyhjä nimi, duplikaattialias samalle henkilölle, viittaus olemattomaan henkilöön. **Ei tulkintaa** — ihmisen kirjoittama alias menee sellaisenaan, koodi ei taivuta eikä normalisoi (VISION §C3). Testi: sama alias kahdesti, poisto joka jättää tapahtumat ehjiksi |
| T36 | x | kalenteri-admin | **Perhenäkymä sivulle** (`/perhe`): henkilöt piirteineen ja aliaksineen, paikat aliaksineen, lomakkeet lisäykselle ja poistolle T35:n rajapinnan kautta. Näytä **lähde per rivi** (kuka lisäsi: ihminen vai malli) — se on ainoa tapa nähdä mitä malli on itse oppinut (§B31:n kysymys elää tästä). Mobiililayout kuten T33 |
| T37 | x | kalenteri-ajo | **24/7 käyttöönotto (Moodi S: luo skilli ensin).** systemd-yksiköt sivulle ja ICS-feedille: käynnistyy bootissa, uudelleenkäynnistyy kaatuessa, env tiedostosta repon ulkopuolelta (§B36:n vienti-env mukana, `GOOGLE_SA_KEY_PATH`, `GOOGLE_TARGET_CALENDAR_ID`). `sudo` ja systemd todettu toimiviksi (§R85). Verifiointi ei ole "yksikkö on olemassa" vaan **`systemctl restart` + sivu vastaa + boot-simulaatio** (`systemctl disable/enable`, tai reboot jos käyttäjä sallii). Kirjaa myös mitä pitää tehdä jos kontti vaihtuu — se on skillin olemassaolon syy |
| T10 | ~ | kalenteri-flueagents | **Jatkuu spec 001:stä ja 002:sta.** Eskaloiva Gemma-testilooppi (syötteen vaikeus × autonomia). Avoinna: §R83:n lähtötaso (tapahtumamäärä oikein 24/48 monitapahtumaisilla), §B31 (malli ei tallentanut tarkennusta), §B37 (viesti 30, 1/56 aikakatkaisu). Jokainen kierros appendaa `docs/gemma-opit.md`:hen mittauksen ja siitä yleistyvän opin |

Järjestys: **T31 → T32 → T33 → T34 → T35 → T36 → T37**. Kanta ensin (kaikki muu lukee sitä),
sitten ajojono (chat-näkymä näyttää sen tilan), sitten näkymät, ja käyttöönotto viimeisenä koska
sen verifiointi vaatii valmiin sivun. T10 kulkee rinnalla eikä blokkaa.

## §V

Numerointi jatkuu spec 002:sta (V1–V21; ne pysyvät voimassa).

- V22 ∀ ihmisen sivulta lähettämä viesti päätyy joko ajetuksi tai näkyvästi jonoon/katkenneeksi.
  Hiljainen hylkäys on kielletty (§R86c on juuri se vika). Tarkistus: `grep -rn "hylatty" src/`
  → tyhjä, ja jokaisella `ajot`-rivillä on lopputila.
- V23 ∀ nielty virhe kirjaa lokirivin. Tarkistus koneellisesti: `grep -rn "catch" src/` — jokaisen
  osuman haarassa on joko `throw` tai lokikutsu, ei tyhjä blokki eikä pelkkä `console.error`.
  Ilman tätä "miksi tämä ei toiminut" vaatii palvelimelle kirjautumisen (§R84 näytti että sinne ei
  edes jää stdoutia luettavaksi).
- V24 ∀ perhetiedon kirjoitus (sivu *ja* mallin tooli) kulkee yhden moduulin läpi ja merkitsee
  lähteen. Tarkistus: `grep -rln "INSERT INTO henkilo\|INSERT INTO paikat\|INSERT INTO paikka_"`
  → vain T35:n moduuli (+ siemenskripti, joka merkitsee `lahde='siemen'`). Kaksi kirjoittajaa =
  kaksi validointia, ja se ero näkyy vasta kun malli ja ihminen lisäävät saman aliaksen.
- V25 ∀ sivun näkymä on luettava 390 px leveydellä ilman vaakavieritystä. Tarkistus on ihmisen
  puhelimella; koodissa sääntö on ettei kiinteitä pikselileveyksiä ole (`grep -n "width: *[0-9]"`).
- V26 ∀ sivun ja feedin prosessi käynnistyy bootissa ilman ihmistä ja uudelleenkäynnistyy
  kaatuessa. Tarkistus: `systemctl is-enabled` + `is-active` molemmille yksiköille. Ilman tätä
  koko sovellus on yhden terminaalisession mittainen (§R84).

## §B

| id | pvm | note |
|---|---|---|
| B38 | 2026-08-19 | ~~Chatin päivitystapa~~ **ratkaistu T33:ssa: poll-fetch.** Mitattu selaimella: `<meta refresh 3>` pyyhki kesken kirjoitetun tekstin kentästä (arvo `""` yhden kierroksen jälkeen, toistettu myös oikealla näppäimistösyötöllä). Poll vaihtaa vain virran sisällön, ohittaa kierroksen kun fokus on virrassa ja palauttaa kirjoitetut arvot swapin jälkeen — jälkimmäinen tarvittiin koska puhelimessa näppäimistön sulkeminen vie fokuksen (myös mitattu). `<noscript>`-fallback on refresh paitsi kun kysymys on auki |
| B39 | 2026-08-19 | ~~Lokin kasvunopeus tuntematon~~ **mitattu T34:ssa: 4 riviä / stub-ajo, arviolta 7–10 + tapahtumarivit oikeassa ajossa** (§R96). Retentiota ei vieläkään ole millekään taululle, mutta luku on nyt tiedossa eikä arvattu: kymmenen ajoa päivässä ≈ 100 riviä. Päätös retentiosta odottaa viikon oikeaa käyttöä (§B42) |
| B40 | 2026-08-19 | ~~`kalenteri-ajo`-skilliä ei ole~~ **luotu T37:ssa** (`.claude/skills/kalenteri-ajo/SKILL.md`). Rajaus toteutui suunnitellusti: prosessit, yksiköt, env ja portit — ei kannan sisältöä eikä sivun näkymiä. VISION:in skillitaulukko päivitettävä |
| B45 | 2026-08-19 | **Muutetun rivin kirjaaja jää alkuperäiseksi** (§R103). Sivu näyttää "🌱 siemen" rivistä jonka ihminen on käsin korjannut. Vaihtoehdot: (a) muokkaus vaihtaa `kirjaaja='kasin'` — mutta silloin "mitä me tiesimme ennen kuin malli arvasi" hämärtyy, (b) oma `muokattu_at`/`muokkaaja` -sarake, (c) jätetään näin. Kuuluu `kalenteri-rag`ille |
| B41 | 2026-08-19 | **Boot-todiste jää auki: käyttäjä ei salli reboottia** (päätös 2026-08-19). `is-enabled` → `enabled` molemmille ja kaatumistoipuminen mitattu (`kill -9` → uusi PID vastaa 200; sama toistui T36:ssa vahingossa, §R102). §V26 on siis todistettu kaatumisen osalta ja *pääteltävissä* bootin osalta, mutta ei mitattu. Todiste tulee seuraavan oikean reboottin yhteydessä — kirjattava silloin |
| B43 | 2026-08-19 | ~~Tuotannon prosessit pyörivät vanhalla koodilla~~ **ratkaistu: deploy ajetaan koodimuutoksen jälkeen, ei omana taskina** (käyttäjän päätös 2026-08-19). Komento on `sudo systemctl restart kalenteri-sivu kalenteri-ics`, verifiointi `is-active` + molempien porttien vastaus (§R104). Ajettu T36:n jälkeen: prod on nyt T31–T37:n koodilla |
| B44 | 2026-08-19 | ~~`/perhe` ei tarjoa muokkausta~~ **tehty (käyttäjän päätös 2026-08-19)**: henkilölle nimi + rooli, paikalle nimi + laji, molemmat `muokkaaHenkilo`/`muokkaaPaikka`n kautta. Syy miksi tämä ei ollut nice-to-have: poisto on pehmeä (§R99), joten kirjoitusvirheen korjaaminen poistamalla ja lisäämällä jättäisi väärin kirjoitetun nimen kiinni menneisiin tapahtumiin. Muokkaus koskee samaa riviä, jolloin historia korjautuu mukana (testattu tapahtumalinkillä) |
| B42 | 2026-08-19 | **Lokin ja keskustelun retentio yhä auki** (ks. §B39) — nyt kun palvelut pyörivät 24/7, rivejä kertyy myös silloin kun kukaan ei katso. Mitataan viikon jälkeen |
