# SPEC — V2: vanha kalenteri sisään, sivu käyttöliittymäksi

Status: käynnissä · aloitettu 2026-08-19 · vaihe `VISION.md` V5 (admin) + kalenteriadapteri
Edellinen: `specs/001/SPEC.md` (V1 — eka putki; kaikki `x` paitsi T10 joka jatkuu tässä)

## §G

Näen perheen koko kalenterin — myös vanhan järjestelmän tapahtumat — ja pääsen puhelimen
selaimesta lisäämään, korjaamaan ja vastaamaan mallin kysymyksiin ilman terminaalia.

**Nopea käyttöönotto ensin** (käyttäjän päätös 2026-08-19): tuonti + sivu tekevät kannasta
testattavan heti. Telegram ja kalenterivienti (Google *tai* Apple) tulevat perään, ja siksi
vientipuoli speksataan **adapterina** eikä Google-kohtaisena ratkaisuna.

## §C

- C1 **Kanta on totuus, kalenteri on adapteri** (VISION §C2, käyttäjän päätös 2026-08-19).
  Vienti on yksisuuntainen kanta → kalenteri. Kalenterissa käsin tehty muutos **ei** palaa kantaan
  ja katoaa seuraavassa viennissä. Tämä on tietoinen kauppa: kaksisuuntainen synkka tekisi
  pilvestä hiljaa totuuden.
- C2 **Vienti tehdään Googlella nyt, backend vaihtuu myöhemmin** (käyttäjän päätös 2026-08-19:
  "käytetään aluksi googlea, vaihdan tulevaisuudessa"). Vaihto on siis *odotettu*, ei
  teoreettinen — se on syy siihen että T25 rakentaa rajapinnan ennen toteutusta. Siksi tapahtuma→kalenteri-muunnos saa olla vain yksi (`haeVientiin`, §V15) ja
  backendikohtaista koodia vain adapterimoduulissa. ICS on jo tämä sama muunnos — Google/Apple
  eivät saa kasvattaa toista totuutta.
- C3 **Tuonti on kertaluontoinen skripti, ei ajonaikainen riippuvuus.** Sama sääntö kuin
  goldilla (§V8, spec 001): mikään koodipolku ei kysele vanhaa kalenteria ajon aikana.
- C4 Kaikki päättely pysyy paikallisena. Google on tässä vain kuljetus — ei LLM, ei totuus.
  Vanha service account -avain kierrätetään käyttöön (käyttäjän päätös 2026-08-19).
- C5 **Sivu ei ole julkisessa internetissä.** Tailnet/LAN, ei porttiohjausta. Koska sivulla ei ole
  autentikointia, sen sijainti *on* sen suojaus (§V19).
- C6 **Sivu ei ole uusi päätöspaikka.** Sivun tekstisyöte ajaa saman silmukka-agentin kuin CLI
  (spec 001 T7), ja käsin muokkaus kulkee saman portin läpi (§V1 pysyy voimassa).
- C7 Testi-isolaatio laajenee kalenteriin: `GOOGLE_STUB=true` estää oikeat kalenterikutsut, kuten
  `GEMMA_STUB` estää mallikutsut. Testi ei kirjoita perheen oikeaan kalenteriin.
- C8 Salaisuudet eivät mene repoon: avainpolku env-muuttujasta (`GOOGLE_SA_KEY_PATH`),
  `.gitignore`een avaintiedostot.

## §R

Numerointi jatkuu spec 001:stä (R1–R60 siellä), jotta viittaukset eivät mene ristiin.

| id | havainto | lähde |
|---|---|---|
| R61 | Vanha botti kirjoitti **service accountilla** omaan ryhmäkalenteriin: `google-service-account.json` (LXC 102, myös `credentials/`), `GOOGLE_CALENDAR_ID=…@group.calendar.google.com` (`app/config.py:24`). Avain on yhä koneella | probe 2026-08-19 |
| R62 | Vanhan `events`-taulun jokainen rivi kantaa `calendar_event_id` + `calendar_event_link` → **54 tapahtumaa Google-kalenterissa**, aikaväli 2026-02-02 … 2026-05-26. Linkin `eid` sisältää kalenterin id:n base64:na | `bot.db` events, luettu 2026-08-19 |
| R63 | Tämä LXC (`paja`, 10.0.0.132) **ei aja tailscalea** — `tailscale`-komentoa ei ole. Sivun tailnet-sijainti on siis vielä auki (§B25), mutta LAN-tarjoilu toimii tänään (`src/ics-palvelin.ts` kuuntelee `0.0.0.0:8123`) | probe 2026-08-19 |
| R64 | Vientipolku on jo olemassa yhtenä muunnoksena: `haeVientiin(db)` → `vieIcs`, ja RRULE/EXDATE/RECURRENCE-ID rakennetaan siinä (`src/ics.ts`, `src/toisto.ts`). Google-adapteri saa saman datan — se ei tarvitse omaa kantakyselyään | `src/ics.ts`, 2026-08-19 |
| R65 | **Vanhassa kalenterissa on 41 riviä, ei 54** (T21, `scripts/gcal-probe.mjs`): 22 ajallista, 19 koko päivän, 2 toistuvaa sarjaa, 0 sarjapoikkeusta, 0 peruttua. Aikaväli 2026-02-02 … 2026-05-26. bot.db tuntee 54 `calendar_event_id`:tä joista **32 on yhä kalenterissa** ⇒ ~22 on poistettu käsin. Kalenterissa on 9 riviä joita bot.db ei tunne (vanhemman kanta-sukupolven jäänteitä; `creator` on kaikissa 41:ssä sama service account, joten käsin **lisättyjä** ei ole — käsin on vain poistettu) | T21 2026-08-19 |
| R66 | **Molemmat toistuvat sarjat ovat ikuisia** (`RRULE:FREQ=WEEKLY` ilman `UNTIL`/`COUNT`): `Niittypuisto - Eero` ja `Lehtomäen koulun kenttä - Eero` (§R14:n harjoituspaikat). `singleEvents=true` laajentaa kalenterin **41 → 1499 esiintymäksi** — juuri se täyttyminen jota §V11 estää. §B26 on siis aito päätös, ei teoreettinen | T21 2026-08-19 |
| R67 | Vanhan kalenterin rivit kantavat **henkilön otsikossa** (`Hiihto - Eero`), 28/41. `description` on pelkkää boilerplatea (`Created via WhatsApp at …` / `Luotu 29.04.2026`) — alkuperäistä viestiä ei ole tallessa kalenterissa, joten tuonnin ainoa jäljitettävyys on Googlen id. Otsikossa oleva henkilö on **T24:n syöte, ei koodin kartoitussääntö**: tuonti kirjoittaa otsikon raakana, malli päättää henkilön (§C6, VISION §C3) | T21 2026-08-19 |
| R70 | **Agentin aikaraja mittasi ihmisen miettimisaikaa**: sivun kautta kysytty ajo kaatui `agenttiajo ylitti aikarajan 180000 ms` sekunteja sen jälkeen kun ihminen oli vastannut — odotus söi rajan. Raja on olemassa silmukkaa vastaan, eli se mittaa **koneen työtä**; korjaus on vahti joka siirtää rajaa `ihmisenOdotusMs()`:n verran (`src/konteksti.ts`, kirjaus `kysy_ihmiselta`ssa). CLI ei paljastanut tätä koskaan, koska stdin-vastaus tulee sekunneissa | T28 2026-08-19 |
| R71 | **Sivun live-ajo päästä päähän** (viesti → kysymys sivulla → vastaus → tapahtuma): `Neuvola 9.9 klo 8.15-9.15` → malli kysyi *"Ketä neuvola koskee?"*, vastaus `Nelli` → tapahtuma `Neuvola 2026-09-09T08:15–09:15, henkilö Nelli`, **18,8 s** konetyötä. Ilman kysymystä ajo vei ~190 s konetyötä (10 vuoroa) — kysyminen ei siis ole kallis polku vaan halpa | T28 2026-08-19 |
| R72 | **Malli raportoi kirjoituksen jota ei tapahtunut**: kun prod-kannassa ei ollut perhettä lainkaan, se vastasi *"Lisäsin tapahtuman: Neuvola 9.9. (ilman henkilöä)"* vaikka portti oli hylännyt kirjoituksen (§V13: henkilötön rivi vaatii vastaamattoman kysymyksen). Mallin loppuselostus ei siis ole todiste lopputuloksesta — **sivu näyttää siksi kannan muutokset erikseen** (`luotu N, siirretty N`), ei vain mallin tekstiä | T28 2026-08-19 |
| R76 | **T25 rakennettu, 17 uutta testiä vihreänä** (koko sarja 19 tiedostoa / 288 testiä). Ajuri `src/vienti.ts` on backendistä riippumaton ja lukee `haeVientiin`ia (§V15); Google-toteutus on yhä `src/gcal.ts` yksinään (§V14-grep: 1 tiedosto). Kaksi mitattua rajatapausta: (a) **sarjan poikkeusrivi (`RECURRENCE-ID`) ei mene Googleen** — se vaatii instanssin patchaamista, joten rivi jää jonoon syyn kanssa eikä katoa hiljaa (§V16); oikeassa datassa näitä on 0 (§R65). (b) **Muutoksen tunnistus nojaa `muokattu_at` vs `viety_at` -vertailuun sekunnin tarkkuudella**, joten raja on `>=`: sama sekunti johtaa turhaan PUT:iin eikä koskaan väliin jääneeseen muutokseen. Turha PUT on idempotentti, väliin jäänyt muutos olisi hiljainen hajaannus | T25 2026-08-19 |
| R77 | **T25:n oikea ajo läpi**: uusi kalenteri `3995c8db…@group.calendar.google.com` luotu, owner `kalenteri@example.com`. Vienti **42/42 luotu, 22,5 s** (~0,5 s/rivi), jono tyhjä. Toinen ajo `luotu 0, ohitettu 42` ⇒ idempotenssi todistettu oikeaa API:a vasten, ei vain stubilla. Kalenterista luettuna: 42 riviä, 2 toistuvaa (`RRULE:FREQ=WEEKLY;UNTIL=20270819T205959Z` — §B26:n arvattu loppu näkyy Googlessa asti), 19 koko päivän, aikaväli 2026-02-02 … 2026-09-09, koko päivän `end` eksklusiivinen, ajallisten vyöhyke `+02:00` ja henkilöt `Keitä: …`-kuvauksessa | T25 2026-08-19 |
| R78 | **T26 live-verifiointi oikeaa kalenteria vasten** (prod-kanta, itsesiivoava): luonti → `jonossa: [T26 live-testi]` → `laukaiseVienti` `luotu 1, ohitettu 42` → rivi Googlessa `2026-12-30T18:00+02:00`; poisto → `poistojono: [T26 live-testi]`, kannan rivi poissa heti → seuraava laukaisu `poistettu 1` → Googlessa 0 riviä, molemmat jonot tyhjät. Kanta palasi 42 tapahtumaan. **Poistoketju on se osa joka ei toimisi ilman omaa jonoa**: `kalenteri_synkka` katoaa FK-cascadessa tapahtuman mukana, joten ulkoinen id on otettava talteen ennen poistoa | T26 2026-08-19 |
| R79 | **ICS-feedin ETag ei osunut koskaan**: se laskettiin tuotetusta tekstistä, jossa on `DTSTAMP` (seinäkello) — kaksi peräkkäistä hakua eri sekunnilla antoivat eri ETagin ja `304` jäi tulematta. Vika näkyi vasta koko sarjan ajossa (yksi lentävä testi 288:sta), ei yksittäistä tiedostoa ajaessa: **flakyys oli oire, ei satunnaisuutta**. Korjattu laskemaan ETag kannan tilasta (`COUNT`, `SUM(id)`, `MAX(muokattu_at)`). Tilaava puhelin hakee feedin usein, joten tämä oli turha siirto joka kerta | T26 2026-08-19 |
| R80 | **§B21 ei ollut korjattu vaan kadonnut mittarista.** `t9-eval.mjs` suodatti joukon `gold.luokka === 'yksi-tapahtuma'` -ehdolla, ja viestin 26 gold muutettiin `monta-tapahtumaa`ksi samana päivänä → n 48 → 45 ja "paras mitattu 45/45" mitattiin ilman vaikeinta tapausta. Erikseen ajettuna 3/4 ajoa aikarajaan, 63–66 kutsua samaan tooliin, 0 tapahtumaa. Korjaus: `--luokat`-valitsin, oletuksena **koko** gold-joukko (28 tekstiviestiä; 9 kuvaviestiä rajattu tekstin puuttumisen perusteella, §B3) | T10 k3 2026-08-19 |
| R81 | **Toolin esiehto mounttina, ei toolin sisällä** (`if (onVastattuKysymys()) useTool(perheLisaaNimimuoto)`): viesti 26 aikakatkaisut **3/4 → 0/4**, kestot 120 s → 24–54 s. T13:n oppimissilmukka ei kärsinyt vaan parani: tallensi 7/9 → 8/9, loi tapahtuman 8/9 → **9/9**, henkilöt oikein 7/9 → 8/9. Keino on Fluen dokumentoitu `guide/tools#conditional-tools`, ei oma keksintö — ja se oli mainittu omassa skillissämmekin yhtenä sivulauseena väärällä sanalla (`docs/gemma-opit.md` Oppi 39, 42) | T10 k3 2026-08-19 |
| R82 | **`terminate: true` kumoaa Oppi 37:n johtopäätöksen, muttei ratkaise ongelmaa.** Kolme asetelmaa × 3 ajoa samalla jumiviestillä: kontrolli 0/3 päättyi (90 s aikaraja, 0–1 tapahtumaa); `terminate` heti ensimmäisestä hylkäyksestä **3/3 päättyi 1,1–2,6 s** ja tuotti **0 tapahtumaa**; ehdollinen mount + `terminate` vasta kulutetusta työkalusta **3/3 päättyi, 3/3/3 oikeaa tapahtumaa**, 24–40 s. Lopettaminen ei ole tavoite vaan työn valmistuminen | T10 k3 2026-08-19 |
| R83 | **Uusi lähtötaso koko tekstijoukolla** (28 viestiä, 2 kierrosta, n=56): kutsu onnistui 55/56, loi tapahtuman 45/56, **tapahtumamäärä oikein 24/48**, päivä 37/39, alku 37/39, otsikko 39/39, kysyi 25/56, portti hylkäsi 0, henkilö `oikein` 30 / `unclear-oikein` 18 / `puuttuu` 6 / **`keksitty` 0** / `vaara` 2, mediaani 9,1 s. Tapahtumamäärä on selvästi heikompi kuin kapealla joukolla (aiemmin 38/39) — ero on monitapahtumaiset viestit, jotka olivat piilossa vanhan suodattimen takana. **Tämä on nyt oikea lähtötaso, ei regressio** | T10 k3, `docs/mittaukset/t9-kaikki-luokat.json` |
| R74 | **T24-mittaus, 3 ajoa identtisiä** (n=41, mediaani 817 ms/rivi, koko joukko 35 s): (A) rivit joilla vanhalla botilla oli henkilö, n=21 → **oikein 20, vaara 1**; (B) rivit joilla vanhalla ei ollut linkkiä, n=20 → `unclear` 11, `ok` 9. **0 tuntematonta nimeä** eli malli ei keksinyt perheen ulkopuolisia. Ainoa `vaara` on puolustettava: otsikko `… - <vanhempi>` nimeää yhden, vanha botti oli linkittänyt kolme — kalenterirviltä yksin mallin vastaus on kapeampi muttei väärä | T24 2026-08-19 |
| R75 | **Vertailujoukko A ei mittaa päättelyä**: kaikilla 21:llä vertailtavalla rivillä nimi oli otsikossa (§R67), eli vanha botti oli linkittänyt henkilön **vain** silloin kun nimi luki tekstissä. Päättely näkyy vain B-joukossa: 2 riviä ilman nimeä tunnistettiin joukkuepiirteen kautta, ja 11 jäi `unclear`iksi (kotitalousasiat, `Kauppatilausten hakuaika`, `Läheisen päivä`, koko perheen menot). **Tuonnin jälkeinen tila: 11/41 ilman henkilöä (27 %) vs. vanhan 33/54 (61 %), ja Nelli sai ensimmäisen linkkinsä** — §R13:n rakennevika ei toistunut | T24 2026-08-19 |
| R73 | Prod-kanta oli 41 tuodun tapahtuman jälkeen yhä **ilman perhettä** (`henkilot` 0 riviä): siemen oli ajettu vain testikannoissa. Uusi `npm run kylva`. Vika näkyi vasta live-ajossa mallin vastauksena, ei virheenä missään | T28 2026-08-19 |
| R69 | **Toistuva sarja piiloutui menneisiin heti oikealla datalla**: listaus vertaili vain `alku`-saraketta, joten viikoittainen harjoitus jonka sarja alkoi keväällä näkyi menneissä vaikka se jatkuu 2027 asti. Vika ei näkynyt yhdessäkään yksikkötestissä ennen tuontia, koska keksityissä riveissä toistuvan alku oli aina tulevaisuudessa. **Tuotu oikea data on halvin tapa löytää tämä luokka vikoja** | T27 2026-08-19 |
| R68 | Vanhan kalenterin rivit sisältävät samat vikatyypit jotka §R15 löysi kannasta: 2 kpl `Muistutus: …`-riviä omina tapahtumina ja duplikaattiotsikoita (`Koulu - Eero` ×5, `KPS talviliiga` ×2, `Hiihto - Eero` ×2, `Kauppatilausten hakuaika` ×2). Osa duplikaateista on aitoja toistoja eri päivinä — **tuonti ei saa siivota niitä koodilla**, koska ero (aito toisto vs. duplikaatti) on tulkinta | T21 2026-08-19 |

## §T

| id | st | skill | task |
|---|---|---|---|
| T21 | x | kalenteri-kalenteri | **Avain käyttöön + vanhan kalenterin luku (read-only probe).** Kopioi vanha service account -avain LXC 102:lta paikalliseen polkuun `GOOGLE_SA_KEY_PATH` (ei repoon, `.gitignore`), lue `GOOGLE_CALENDAR_ID` vanhan kontin ympäristöstä, ja listaa kalenterin tapahtumat **kirjoittamatta mitään**. Raportoi §R65:n luvut: kpl, aikaväli, toistuvat, ikuiset toistot (ei `UNTIL`), koko päivän, montako `calendar_event_id`:tä löytyy bot.db:stä ja montako on käsin lisättyjä. Ilman näitä lukuja T23 on arvausta |
| T22 | x | kalenteri-db | **Migraatio 005: synkkataulu + tuonnin lähde.** `kalenteri_synkka(tapahtuma_id, backend, ulkoinen_id, viety_at, virhe)` — oma taulu eikä sarake `tapahtumat`issa, koska backendejä voi olla useita rinnakkain (§C2: Google *ja* mahdollinen Apple) eikä tapahtuma omista minkään pilven id:tä. Lisäksi tuoduille riveille merkintä `lahde='tuonti-gcal'` niin että "mitä me tiesimme ennen tuontia" säilyy vastattavana (sama periaate kuin §V9). Testi: idempotentti migraatio, ja synkkarivi katoaa tapahtuman mukana (FK cascade) |
| T23 | x | kalenteri-kalenteri | **Tuonti vanhasta kalenterista kantaan** (`scripts/tuo-gcal.mjs`, kertaluontoinen, §C3). Kartoitus: koko päivän `DTEND` on eksklusiivinen (§R46 toisin päin), toistuva → `toisto_saanto` + loppuehto erillisinä (§V11), ikuinen toisto → §B26:n päätös, siirretty kerta (`RECURRENCE-ID`) → poikkeusrivi (spec 001 T19). **Henkilöä ei arvata koodilla** — tuotu rivi jää henkilöttömäksi (§V10 sallii sen), henkilölinkitys on T24. Idempotentti: sama ajo kahdesti ei tuplaa (avain `kalenteri_synkka.ulkoinen_id`). Testi: fixture-JSON Googlen vastauksesta → odotetut rivit, ja toinen ajo ei muuta mitään |
| T27 | x | kalenteri-admin | **Sivu pystyyn (Moodi S: luo skilli ensin).** Sama prosessi kuin ICS-palvelin, LAN/tailnet. Näkymät: (a) tulevat tapahtumat listana, (b) tekstisyöte joka ajaa silmukka-agentin ja näyttää mitä syntyi, (c) yhden tapahtuman käsin korjaus/poisto kirjoitusportin kautta, (d) Gemma-kutsujen jälki `gemma_kutsut`-taulusta (prompt, vastaus, kesto, tokenit — §C8 spec 001). **Ei uutta päätöslogiikkaa** (§C6). Tämä on käyttäjän testipenkki, joten se ajetaan ennen vientiä |
| T28 | x | kalenteri-fluetools | **`kysy_ihmiselta` sivukanavaksi.** CLI-kanava (spec 001 T12) on synkroninen stdin; sivu on asynkroninen. Kysymys näkyy sivulla ja vastaus palautuu **samaan ajoon** niin kauan kuin ajo elää; aikarajan jälkeen vastaamaton kysymys on kelvollinen lopputulos (§V10) ja ajonlaajuinen lippu pätee yhä (§V13). Toolin rajapinta ei saa tietää kumpaa kanavaa käytetään — sama adapteri kantaa myöhemmin Telegramin. Testi: stub-kanava vastaa skriptatusti + yksi live-ajo sivun läpi |
| T24 | x | kalenteri-gemma | **Tuotujen tapahtumien henkilölinkitys mallilla, mitattuna.** Syöte: otsikko + päivä + perhe piirteineen; vastaus: henkilöt tai `unclear` → ei henkilöä. Mittari: vanhan `event_persons`-taulun tuntemat rivit (§R13: Eero 18, Aatos 4, Sanna 1, Nelli 0 — vanhan oma linkitys on heikko, joten se on **vertailukohta eikä gold**). Raportoi oikein / väärin / unclear erikseen, ja aja vasta sitten kantaan. Massa-arvaus on tässä pahin vikatyyppi: 50 riviä väärää henkilöä on kalliimpi kuin 50 henkilötöntä riviä |
| T25 | x | kalenteri-kalenteri | **Vientiadapteri kanta → kalenteri.** **Google ensin** (käyttäjän päätös 2026-08-19), Apple/CalDAV myöhemmin samaa rajapintaa vasten. Rajapinta ensin (`luo`/`paivita`/`poista`, syötteenä `VientiTapahtuma` §R64), Google-toteutus sen taakse; Apple/CalDAV on sama rajapinta toisella toteutuksella (§C2). Kohdekalenteri on **uusi**, ei vanha lähde — muuten tuonti ja vienti tuplaavat samat rivit. Idempotentti `kalenteri_synkka`n kautta. Testi: `GOOGLE_STUB` (§C7) + yksi oikea ajo erikseen |
| T26 | x | kalenteri-kalenteri | **Vienti laukeaa kirjoituksesta eikä kaada kirjoitusta.** Tapahtuman luonti/siirto/poisto merkitsee synkkarivin jonoon; vienti ajaa jonon ja kirjaa virheen riville. Kalenteri alhaalla ⇒ tapahtuma on silti kannassa ja näkyy jonossa (§V16), ei koskaan häviä hiljaa. Sivu (T27) näyttää jonon ja virheet |
| T10 | ~ | kalenteri-flueagents | **Jatkuu spec 001:stä.** Eskaloiva Gemma-testilooppi kahdella akselilla (syötteen vaikeus × autonomia). Avoinna: §B21 (gold-viesti 26 ei pääty) ja §B24:n jäännös (T13 kysyi 6/9, "ei kysynyt uudestaan" 7/9 vs. §R41:n 9/9). Jokainen kierros appendaa `docs/gemma-opit.md`:hen mittauksen ja siitä yleistyvän opin |

Järjestys on tarkoituksellinen: **T21 → T22 → T23 → T27 → T28** tekee kalenterista testattavan
puhelimella (tuonti täyttää kannan, ICS-feed näyttää sen jo tänään, sivu antaa syötteen ja
kysymykset). Vienti (T25/T26) on vasta sen jälkeen, koska backend on auki.

## §V

Numerointi jatkuu spec 001:stä (V1–V13 siellä; ne pysyvät voimassa).

- V14 ∀ kalenteri-API-kutsu kulkee yhden adapterimoduulin läpi → yksi paikka joka tietää
  backendistä. Tarkistus: `grep -rl "googleapis\|calendar/v3" src/` → vain adapteri. Ilman tätä
  "Google → Apple" on uudelleenkirjoitus eikä tiedoston vaihto (VISION §C4).
- V15 ∀ vienti (ICS *ja* pilvikalenteri) lukee saman `haeVientiin(db)`-muunnoksen. Kaksi
  muunnosta = kaksi totuutta samasta tapahtumasta, ja ne eroavat juuri toistoissa ja koko päivän
  rajoissa — siis siellä missä virhe on vaikein huomata (§R46).
- V16 ∀ kannan tapahtuma on joko viety (`kalenteri_synkka.viety_at IS NOT NULL`) tai näkyy
  jonossa/virheellisenä. Hiljainen hävikki on kielletty: kalenteri joka näyttää *melkein* kaiken
  on pahempi kuin kalenteri joka kertoo mitä puuttuu.
- V17 ∀ tuotu rivi kantaa `lahde='tuonti-gcal'` eikä tuonti koskaan kirjoita perhetietoa
  (`henkilo_piirteet`, `henkilo_aliakset`). Tuonti on vanhan järjestelmän dataa, ei sen päättelyä.
- V18 ∀ sivun kirjoitus kulkee saman portin läpi kuin agentin kirjoitus (§V1 spec 001). Sivulla ei
  ole omaa `INSERT INTO tapahtumat`ia. Tarkistus: `grep -rl "insert into tapahtumat"` → yhä yksi
  moduuli.
- V20 ∀ `INSERT INTO tapahtumat` on tasan kahdessa moduulissa: `src/putki.ts` (mallin tulkinta,
  portin takana) ja `src/tuonti.ts` (vanhan järjestelmän data raakana, `lahde='tuonti-gcal'`
  kiinni kirjoitettuna). Tämä **tarkentaa spec 001:n §V1:tä** eikä höllennä sitä: kielto koskee
  mallin tuotoksen kirjoittamista portin ohi, ja tuonti ei kirjoita mallin tuotosta. Rajaus
  pidetään voimassa testillä joka kieltää `'agentti'`- ja `'kasin'`-lähteet tuontipolussa —
  muuten sallittu poikkeus olisi takaovi. Kolmas kirjoittaja kaataa testin ja vaatii saman
  perustelun.

- V21 ∀ tapahtuman kirjoitus (luonti, siirto, poisto) merkitsee vientijonon rivin **ilman
  verkkoa**: kirjoitus ei odota kalenteria eikä kaadu siihen. Tarkistus: `grep -rn
  "DELETE FROM tapahtumat" src/` → vain `src/tapahtumat.ts` (`poistaTapahtuma`, joka jonouttaa
  kalenterikopion poiston ennen kannan riviä). Suora `DELETE` jättäisi pilveen orvon jota mikään
  ei enää tunne — sama hiljainen hävikki kuin §V16, vain toiseen suuntaan.

- V19 ∀ sivun kuuntelu on tailnet- tai LAN-osoitteessa, ei julkisesti reititettävässä portissa.
  Sivulla ei ole autentikointia, joten sijainti on suojaus. Tarkistus on ihmisen: ei
  porttiohjausta reitittimeen, ei `--bind 0.0.0.0` julkiselle rajapinnalle.

## §B

| id | pvm | note |
|---|---|---|
| B25 | 2026-08-19 | Tailscale ei ole tässä LXC:ssä (`paja`, §R63). Sivu toimii LAN:issa heti; tailnet-sijainti (tämä kontti tailscaleen vai sivu toiseen konttiin) päätetään T27:ssä, ei tässä |
| B26 | 2026-08-19 | ~~Ikuinen toistuva vs. §V11~~ **ratkaistu 2026-08-19 käyttäjän päätöksellä**: kalenterissa on 2 ikuista viikkosarjaa (§R66). Tuonti asettaa `toisto_loppu_pvm = tuontipäivä + 12 kk` ja **merkitsee sen arvaukseksi näkyvästi** (kuvausriville), jotta korjaus on tehtävissä sivulta eikä arvaus katoa dataan. Kysyminen (T17:n mitattu 18/18 -polku) hylättiin koska tuontiin halutaan päästä kerralla läpi |
| B30 | 2026-08-19 | **Tuonti ei siivoa mitään** (käyttäjän päätös 2026-08-19): §R68:n `Muistutus: …`-rivit ja duplikaattiotsikot tuodaan raakana. Perustelu: duplikaatti vs. aito toisto on tulkinta, ja tuonti ei ole tulkintapaikka. Roskan poisto tapahtuu sivulta (T27) kun ihminen näkee rivit — mikä tekee T27:n poistopolusta pakollisen, ei valinnaisen |
| B27 | 2026-08-19 | ~~Vanhan SA-avaimen luku LXC 102:lta estyi~~ **ratkaistu 2026-08-19**: avain kopioitu `~/.secrets/kalenteri-gcal-sa.json` (chmod 600, repon ulkopuolella) ja `GOOGLE_CALENDAR_ID=KOHDEKALENTERI_ID@group.calendar.google.com` luettu vanhan kontin `.env`:stä. Auto mode -luokittelija esti avaimen **sisällön** luvun ja etä-sqliten, ei tiedoston kopiointia — kutsupolku ei siis koskaan näe avainta lokissa |
| B28 | 2026-08-19 | Googlessa käsin tehdyt muutokset katoavat viennissä (§C1). Hyväksytty kauppa, mutta se tarkoittaa että **sivun (T27) on oltava se paikka jossa korjaus tehdään** — muuten käyttäjä korjaa kalenterissa ja muutos häviää. Tämä on peruste sille että T27 ajetaan ennen T25:tä |
| B29 | 2026-08-19 | ~~Telegram siirtyi tämän speksin ulkopuolelle~~ **osin ratkaistu 2026-08-19**: T28:n kanava-adapteri (`sivuKanava`) toteutettiin niin että kysymys ja vastaus tulevat eri yhteyksistä — juuri se mitä Telegram vaatii. Telegram on siis uusi `Kanava`-toteutus, ei uusi mekanismi |
| B31 | 2026-08-19 | **Malli ei tallentanut tarkennusta live-ajossa** (§R71): vastaus `Nelli` liitettiin tapahtumaan mutta `perhe_lisaa_piirre`ä ei kutsuttu, joten "neuvola → Nelli" ei jää muistiin. Ero §R42:n 9/9-mittaukseen on että siellä vastaus oli *piirre* (päiväkotiryhmä), tässä pelkkä nimi — tallennettavaa ei ehkä ollut. **Mitattava T10:ssä**, ei korjattava promptilla arvaamalla |
| B33 | 2026-08-19 | **Kohdekalenterin omistaja on `kalenteri@example.com`** (käyttäjän päätös 2026-08-19), ei `omistaja@example.com`. T25:n kertaluontoinen skripti luo service accountin kalenterin ja antaa ACL-roolin `owner` tälle osoitteelle; id talteen `GOOGLE_TARGET_CALENDAR_ID`:hin, adapteri lukee vain envin eikä koskaan luo kalentereita ajossa |
| B34 | 2026-08-19 | **Sarjan poikkeus (`RECURRENCE-ID`) ei mene pilvikalenteriin** (§R76): Google vaatii sarjan instanssin patchaamista, joten poikkeusrivi jää jonoon syyn kanssa. Ei purra nyt: oikeassa datassa poikkeuksia on 0 kpl (§R65) ja ICS-feed näyttää ne oikein. Purettava jos ihminen alkaa siirtää yksittäisiä kertoja sivulta — silloin tarvitaan instanssihaku (`instances`-endpoint) ja patch, ja sama mekanismi puuttuu myös CalDAV-toteutuksesta |
| B35 | 2026-08-19 | **Migraatio 006 (`kalenteri_poistojono`) kirjoitettiin T26:ssa kalenteri-kalenterin toimesta**, vaikka skeema on `kalenteri-db`:n domain. Syy: poistoketju ei ole toteutettavissa ilman taulua joka elää tapahtuman poiston yli (FK-cascade, §R78). **kalenteri-db:n katsottava läpi** — erityisesti pitäisikö jonolla olla yritysten laskuri / vanhojen rivien siivous, jos backend on pitkään alhaalla |
| B36 | 2026-08-19 | **Sivun prosessi on käynnistettävä vienti-envin kanssa** (`GOOGLE_SA_KEY_PATH`, `GOOGLE_TARGET_CALENDAR_ID`), muuten `laukaiseVienti` palauttaa `null` ja jono vain kasvaa. Se on oikea tila eikä virhe — sivun `/vienti` kertoo "kohdekalenteria ei ole asetettu" ja jonon pituuden — mutta ilman enviä kalenteri ei päivity, ja se huomataan vasta puhelimesta. Ei ratkaistu koodilla, koska env-tarkistus käynnistyksessä kaataisi sivun myös silloin kun sivua halutaan ajaa tarkoituksella ilman vientiä |
| B37 | 2026-08-19 | **Viesti 30 kaatui aikarajaan kerran (1/56) mutta ei toistu erikseen ajettuna** (2 ajoa: 7,6 s ja 6,3 s, molemmat puhtaita). Luokittelematon: joko harvinainen fiksaatio tai palvelimen hetkellinen hidastuminen. Ei korjata arvaamalla — ajetaan uudestaan seuraavalla T10-kierroksella ja katsotaan toistuuko. Sivuhavainto samasta ajosta: malli kirjasi `perhe_lisaa_piirre(laji='harrastus', arvo='matikan koe')` eli tapahtuman piirteeksi — sama vikaluokka kuin Oppi 32:n keksityt nimimuodot, eri taulussa |
| B32 | 2026-08-19 | Sivun ajolle annettiin isommat aikarajat kuin CLI:lle (`GEMMA_AIKAKATKAISU_MS=600000`, kysymys 30 min) mitattujen lukujen (§R71) perusteella. Raja on yhä olemassa, mutta **600 s on mitoitus yhdelle mitatulle ajolle** — jos monitapahtumainen viesti vie enemmän, luku on säädettävä uudestaan mittaamalla eikä nostamalla varmuuden vuoksi |
