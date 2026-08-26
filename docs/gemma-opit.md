# Gemma-opit — mihin `gemma4-26b` luottaa, mihin ei

Append-only. **Tämä tiedosto on projektin toinen tuote.** Sovellus on tekosyy: paikallinen malli
tarkoittaa että testaaminen on ilmaista ja rajatonta, joten tarkoitus on antaa Gemmalle yhä
vaikeampia tehtäviä, mitata, ja kirjoittaa opit niin että ne **kelpaavat mihin tahansa
Flue-projektiin** — eivät vain kalenteriin.

Siksi jokainen oppi kirjoitetaan kahdessa osassa: *mitä mitattiin* (tehtävä, prompti, syöte,
tulos, N) ja *mikä siitä yleistyy*. Ilman mittausta se ei ole oppi vaan mielipide, eikä sitä
kirjata tänne.

Vanhan `paikallinen-puristin`-repon peritty opit poistettu 2026-08-18 käyttäjän päätöksellä:
ne olivat toisen tehtävän mittauksia ja kielsivät etukäteen juuri sen mitä tässä kokeillaan.

Malli: `gemma4-26b`, llama.cpp, isomankeli `10.0.0.26:8080/v1`. Ei Ollamaa.

## Miten tätä luetaan

Tähän kirjataan **mitattuja tuloksia**, ei sääntöjä siitä mihin malli pystyy. Kyvykkyysrajaa ei
oleteta ennen kuin se on tässä repossa mitattu — ja jos jokin ei toiminut, kirjataan myös millä
promptilla ja millä syötteellä, koska seuraava kierros yrittää samaa toisin.

## Peritty: `paikallinen-flue-puristin`

Sama malli, sama rauta, Flue-polku, mitattu 1→15 kohteen skaalalla oikeassa tuotantokäytössä
(`../paikallinen-flue-puristin/LEARNINGS.md`). Nämä opit sanovat että **Gemma pärjää selvästi
paremmin kuin kapea valinta**, kunhan ohje on tarkka.

**Deterministinen tooli + tulkitseva agentti — ei kumpaakaan yksin.** Tooli palauttaa raakadatan
suodattamatta; semanttinen tulkinta jätetään mallille systempromptin ohjeella. Tooli pysyy
yksinkertaisena ja testattavana, päättely menee sinne missä siihen on työkalut.
*Meille:* tooli hakee perheen ja tapahtumat kannasta sellaisenaan; "kenen tämä on" on Gemman työ.

**Pieni malli ei kompensoi epätarkkaa ohjeistusta arvaamalla oikein — se tekee tarkalleen mitä
ohje sallii.** Löysä prompti tuotti 7 poimintaa kun piti tulla 1–2, ja yhden väärästä lähteestä.
**Yksi** tarkka systempromptilisäys korjasi sen kokonaan. Kun tulos on väärä, ensimmäinen korjaus
on prompti, ei koodiportti.

**Malli korjaa itse — mutta vain ohjeistettuna se on käytöstä eikä tuuria.** Väärään osunut haku
korjautui itsestään kolme kertaa peräkkäin. Silti se kirjoitettiin promptiin auki (tarkista osuma,
yritä kerran yksinkertaistettuna, ja jos ei löydy **älä korvaa toisella äläkä jätä hiljaa pois**,
vaan merkitse näkyviin). Ilman ohjetta hiljainen väärä tulos oli mahdollinen.
*Meille:* tämä on `unclear`in oikea muoto — epäonnistumispolku kirjoitetaan promptiin näkyväksi.

**Malli tunnistaa itse roskadatan** ja vaihtaa lähdettä, kun systemprompti antaa siihen luvan.

**Tool-valinta ja -ketjutus 4/4 oikein.** Ehto: **yksi tooli per toiminto, ei enum-parametria** —
hyvin nimetty tooli listasta on luotettavampi kuin oikea arvo enumin sisältä.

**Epämääräinen määräohje skaalautuu väärin.** "Käsittele nämä eränä" toimi 3:lla, hajosi 15:llä.
Korjaus: eksplisiittinen määrä + **kolme päällekkäistä ohjetta** (parent-prompti, toolin kuvaus,
aliagentin oma puolustava backstop) niin että epäonnistuminen näkyy sen sijaan että vuotaisi läpi.

**Älä lisää koneistoa ennen mitattua tarvetta.** Statea (`usePersistentState`) ja aliagentteja
harkittiin ja jätettiin pois kunnes mittaus näytti tarpeen. Aliagentti otettiin vasta kun konteksti
oikeasti loppui kesken.

**Live-acceptance-testi on ainoa joka todistaa mitään.** Typecheck ja mockit todistavat että koodi
on itsensä kanssa johdonmukainen; vasta oikea ajo oikealla promptilla todistaa että malli löytää
ja käyttää sitä oikein.

**Kaksi tiedostoa per palvelu:** `src/lib/<x>.ts` (raaka client) + `src/tools/<x>.ts` (ohuet
`defineTool`-wrapperit). Bugit asuvat lähes aina client-puolella, ja se on se osa jonka testaa
ilman elävää mallia.

## Nopeus ja kustannus

- **Ajattelu pois on oletus.** `gemma4-26b` tuottaa `reasoning_content`ia jota kukaan ei lue, ja
  se on valtaosa kutsun kustannuksesta: mitattu tässä repossa 2026-08-18, kapea luokittelu
  2–3 s ilman päättelyä. `GEMMA_THINKING=on` palauttaa sen kun sitä halutaan kokeilla —
  ajattelu on **kokeiltava muuttuja**, ei kielletty.

  **Miten se sammutetaan — kaksi eri mekanismia, riippuu kutsupolusta** :

  1. **Suora HTTP-kutsu** (`callStructured`, meidän V1-polkumme) → request-bodyyn kenttä:
     ```ts
     body: JSON.stringify({
       model, messages, stream: false, temperature,
       ...(thinking ? {} : { chat_template_kwargs: { enable_thinking: false } }),
     })
     ```
     Sammutus on **oletus**, ja env-lippu palauttaa
     vanhan käytöksen yhdellä muuttujalla ilman koodimuutosta:
     ```ts
     const THINKING_ENV = (process.env.GEMMA_THINKING ?? "").toLowerCase();
     function resolveThinking(explicit?: boolean): boolean {
       if (["off","0","false"].includes(THINKING_ENV)) return false;
       if (["on","1","true"].includes(THINKING_ENV))  return true;
       return explicit ?? false;          // ← oletus: ei ajattelua
     }
     ```
  2. **Flue-polku** (Pi:n provider-kerros) → **`reasoning: false` EI SAMMUTA AJATTELUA.**
     Mitattu tässä repossa 2026-08-18 proxyllä joka nappasi oikean pyyntöbodyn:

     | provider-asetus | mitä pyyntöön lähti | Gemman vastaus |
     |---|---|---|
     | `reasoning: false` | `chat_template_kwargs` **puuttui kokonaan** | täysi päättelyketju |
     | `reasoning: true` + compat-lohko | `chat_template_kwargs: {"enable_thinking":false}` | ei päättelyä |

     Syy on Pi:n ehdossa `openai-completions.js:586`:
     ```js
     else if (compat.thinkingFormat === "chat-template" && model.reasoning) {
         params.chat_template_kwargs = buildChatTemplateKwargs(model, options, compat);
     ```
     Kenttä lisätään **vain kun `model.reasoning` on tosi**. `reasoning:false` estää siis
     sammutuskäskyn lähtemisen — lippu, jonka luulee sammuttavan ajattelun, takaa ettei sitä voi
     sammuttaa. Lue `reasoning` merkityksessä *"tämä malli osaa ajatella"*, ei *"ajattele nyt"*.

     Toimiva muoto:
     ```ts
     reasoning: true,
     compat: {
         thinkingFormat: 'chat-template',
         chatTemplateKwargs: { enable_thinking: false },   // kiinteä false, ei $var
     },
     ```
     Provider omana moduulinaan jonka jokainen agentti importtaa (`flue run` lataa vain kohdeagentin).

     Vika ei näy mitenkään päällepäin — vastaus on oikea, vain 12–18× hitaampi.
     **Todista tämä aina proxylla, älä lue lippua koodista.**

  **`/no_think` tekstivihjeenä EI pure** (mitattu: 24,8 s, päättely jatkui) — vain template-kwarg.
- Iso konteksti/proosatehtävä ~14–17 s/inferenssi. Kapea luokittelu 2–3 s.
- Sarjassa ajettu per-item-kutsu dominoi ajon keston. Keinot: llama.cpp `--parallel`-slotit ensin
  (halvin), batch N/kutsu vasta evalin takana.

## Mekaniikka jota käytetään

- **`callStructured`**: valibot-skeema, JSON-poiminta ```json-aidasta, retry (temp 0.3 → 0.7),
  `status:'unclear'` on **onnistuminen** — kutsuja päättää mitä sillä tekee.
- **Audit-taulu jokaisesta kutsusta** (rooli, yritykset, ok, status, raw, tokenit, kesto). Ilman
  tätä "kuinka hyvin Gemma osaa" on fiilis, ei luku. Tämä on koko kokeilemisen edellytys.
- **Promptit yhdestä paikasta** (`roles/*.md`) — prod ja eval lukevat saman tiedoston.
- **Nukkuva isomankeli ei heitä virhettä vaan degradoi hiljaa** — herätys (WoL) kuuluu
  kutsukerrokseen, ei yhteen skriptiin, jotta se kattaa jokaisen kuluttajan.

## Flue-mekaniikka — tässä repossa mitattu

### 2026-08-18 · `src/db.ts` on Fluen varattu entry-moduuli

Oma SQLite-kantamme nimettiin `src/db.ts`:ksi. Yksikkötestit (13/13) ja `tsc --noEmit` menivät
läpi, mutta `flue run` kaatui heti: *"src/db.ts must provide a PersistenceAdapter with a
connect() method"*. Flue lataa `db.ts`:n omaksi keskustelukannakseen (`guide/database`).
Korjaus: oma kanta → `src/kanta.ts`.

**Yleistyvä oppi:** Fluen entry-moduulien nimet (`db.ts`, `app.ts`, `flue.config.ts`) ovat
varattuja koko projektissa. Testit eivät suojaa tältä, koska ne importtaavat moduulin suoraan
eivätkä koskaan käynnistä Fluen latausketjua. **Savutesti (`flue run`) kuuluu jokaiseen
kierrokseen, ei vain silloin kun agenttia muutettiin** — tässä rikkoutui pelkkä kanta-taski.

### 2026-08-18 · auditoinnin avain on `instanceId`, ei `conversationId` (T4)

Kutsujen auditointi (prompt + tokenit) rakennettiin Fluen tapahtumavirran varaan: `turn_request`
on ainoa tapahtuma joka kantaa **oikeasti lähetetyn systempromptin**, ja `turn.response.usage`
ainoa joka kantaa tokenit. Ensimmäinen versio korreloi tapahtumat kutsuun `conversationId`:llä
ja kirjasi joka kerta `prompt = viesti` ja `tokenit = null` — hiljaa, ilman virhettä.

Mitattu tapahtumadumpilla: `init(Agent, { id })`:lle annettu tunnus päätyy kenttään
**`instanceId`**; `conversationId` on Fluen itse generoima (`conv_01M0AH2…`). Korjauksen
jälkeen sama kutsu kirjasi promptin 1041 merkkiä, 657 prompt-tokenia, 22 completion-tokenia.

Samalla mittauksella selvisi että `usage.input` **ei** ole koko prompti: llama.cpp raportoi
prefix-välimuistiosuman erikseen (`input: 23, cacheRead: 623`). Auditointi joka kirjaa vain
`input`:in näyttää promptin kutistuvan aina kun välimuisti osuu.

**Yleistyvä oppi:** kun Flue-projektissa auditoidaan mallikutsuja, (1) korreloi omalla
`instanceId`:llä, älä kehyksen generoimalla keskustelutunnuksella, ja (2) laske prompt-tokenit
`input + cacheRead`. Molemmat viat ovat hiljaisia — auditointi näyttää toimivan ja kirjaa
väärää dataa, mikä on pahempi kuin puuttuva auditointi. Tarkista ensimmäinen rivi kannasta
silmillä, älä oleta.


## Oma mittaus — tämä repo

### 2026-08-18 · probe: suomalainen kalenterilause, henkilövalinta indeksillä

Systemprompt: "valitse henkilö VAIN listalta indeksillä, epävarmana `unclear` + kysymys".
4 henkilöehdokasta, `chat_template_kwargs:{enable_thinking:false}`, temp 0.3, ~300 prompt-tokenia. Vastausten
`completion_tokens` oli 62–92 eli sama kuin näkyvä JSON → **lippu meni perille, päättelyä ei syntynyt**.

| case | syöte | tulos | aika |
|---|---|---|---|
| 1 | "Nellillä neuvola 9.9 8.15-9.15" | `idx 2` (Nelli), 2026-09-09, 08:15–09:15 ✓ | 3,0 s |
| 2 | "Eero: Perjantaina 27.2. …hiihtoretki Kuusimajalle" | `idx 1` (Eero), otsikko ✓, **vuosi 2026-02-27 = menneisyys ✗** | 1,9 s |
| 3 | "neuvola siirtyy ensi viikon keskiviikoksi" | `unclear` + "Kenen neuvola on kyseessä?" ✓ | 1,9 s |

Johtopäätökset:
- Suomen taivutus (`Nellillä` → Nelli) ratkesi **ilman taivutustauluja ja ilman sumeaa hakua**,
  kun perhe annettiin listana. Neljän hengen perheelle koko lista mahtuu promptiin.
- `unclear` laukesi oikeasta syystä ilman että sitä piti opettaa.
- **Vuosipäättely meni pieleen**: vuodeton päiväys sai menneen vuoden. Tämä on toistaiseksi ainoa
  mitattu kohta jossa malli tarvitsee apua — kokeile ensin kertomalla mallille tämän päivän
  päivämäärä ja sääntö "lähin tuleva", vasta sitten siirrä vuosi koodiin.
- Vastaus tuli ```json-aidassa → poiminta pakollinen.

## T3b — henkilötunnistus: 3 promptivarianttia × päättely päällä/pois

**Mitattu** 2026-08-18, `gemma4-26b`, Flue-polku, `docs/mittaukset/t3b.json`.
Tehtävä: kenen perheenjäsenen tapahtumasta viesti kertoo. N = 28 aitoa viestiä
(gold-joukko `tests/fixtures/vanhat-viestit.json`, kuvat rajattu pois).
Variantit: **A** pelkkä nimilista · **B** nimet + piirteet · **C** = B + esimerkit +
eksplisiittinen `unclear`-ohje.

| variantti | päättely | oikein | unclear-oikein | puuttuu | keksitty | väärä | osui | mediaani |
|---|---|---|---|---|---|---|---|---|
| A | pois  | 14 | 9 | 2 | 0 | 3 | 23/28 | 0,8 s |
| **B** | **pois** | **17** | **9** | **2** | **0** | **0** | **26/28** | **0,9 s** |
| C | pois  | 17 | 8 | 2 | 1 | 0 | 25/28 | 1,2 s |
| A | päällä | 14 | 9 | 4 | 0 | 0 | 23/28 | 8,8 s |
| B | päällä | 16 | 8 | 3 | 1 | 0 | 24/28 | 10,3 s |
| C | päällä | 17 | 8 | 2 | 1 | 0 | 25/28 | 15,3 s |

Yksi ajo per yhdistelmä, N = 28 → **yhden tapauksen ero on kohinaa**, ei tulos. Vain
A vs. B (3 tapausta) ja päättelyn kesto (10–17×) ovat eroja joihin voi nojata.

### Oppi 1 — ilman erottelevaa dataa malli ei sano "en tiedä", se sanoo "kaikki"

Variantti A:n kolme `väärä`-tapausta olivat kaikki samaa muotoa: malli palautti **koko
perheen** (4/4 henkilöä), kun viesti viittasi päiväkotiin tai kouluun eikä nimilistassa ollut
mitään millä erottaa heidät. Se ei arvannut yhtä väärää — se kieltäytyi karsimasta.

Piirteiden lisääminen (B) poisti kaikki kolme. Sama prompti, sama malli, eri data.

*Yleistys:* kun ehdokkaat ovat mallin näkökulmasta erottamattomia, oletusvastaus on koko
joukko, ei epävarmuus. Se näyttää mittarissa "väärältä vastaukselta" mutta on itse asiassa
**puuttuvan datan oire**. Korjaus on erotteleva kenttä toolin vastauksessa, ei tiukempi
prompti — tiukempi prompti vain vaihtaa vikatyypin `väärä` → `puuttuu`.

### Oppi 2 — esimerkit lisäävät sitoutumishalua, ja se maksaa

Variantti C lisäsi B:hen esimerkit ja eksplisiittisen ohjeen "`unclear` on oikea vastaus,
älä koskaan valitse henkilöä siksi että jokin on valittava". Tulos oli **huonompi**, ei
parempi: `unclear`-osumat 9 → 8 ja mukaan tuli `keksitty`-tapaus (viesti 31), jota B:llä ei
ollut. Sama `keksitty` toistui C:llä molemmilla päättelyasetuksilla ja B:llä päättely päällä.

Esimerkit näyttivät kolme itsevarmaa vastausta ja yhden `unclear`in. Malli oppi niistä
**muodon** — ja samalla sen että vastaaminen on normaali lopputulos.

*Yleistys:* few-shot-esimerkit siirtävät mallia kohti sitoutumista, vaikka niiden viereen
kirjoittaisi vastakkaisen ohjeen. Jos pelkäämäsi vikatyyppi on **liika sitoutuminen**
(arvaa kun pitäisi kysyä), esimerkit ovat väärä työkalu; ne auttavat muotoon, eivät
harkintaan. Ohje ja esimerkit ovat ristiriidassa, ja esimerkit voittavat.

### Oppi 3 — päättely ei parantanut mitään, hinta 10–17×

Päättely päällä ei nostanut yhtäkään varianttia: A 23→23, B 26→24, C 25→25. Mediaanikesto
nousi 0,8–1,2 s → 8,8–15,3 s. B:llä se jopa toi `keksitty`-tapauksen.

*Yleistys:* kapeassa luokittelutehtävässä, jossa vastausjoukko on annettu ja konteksti mahtuu
prompttiin, päättelyketju ei tuo lisäarvoa. Se on hyödyllinen kun tehtävässä on välivaiheita
joiden tulos ei ole suoraan luettavissa syötteestä — tässä ei ollut. Oletus pois päältä on
oikea, ja kytkimen kuuluu olla mitattavissa (`GEMMA_THINKING`, yksi paikka koodissa).

### Oppi 4 — jäljelle jäävä virhe ei ole promptin vika

B:n kaksi `puuttuu`-tapausta olivat viestit joissa henkilö on pääteltävissä vain
**maailmantiedon** kautta: "A2-kielivalintainfo" ja "matikan murtolukujakson koe" ovat
kouluasioita, ja perheessä on yksi koululainen — mutta kumpikaan viesti ei sano "koulu".
Malli vastasi `unclear`.

Tämä on **puolustettava vastaus**, ei virhe. Gold merkitsi ne `paateltava`ksi, mikä on
gold-joukon aggressiivisin tulkinta.

*Yleistys:* kun jäljelle jäävät virheet ovat muotoa "malli olisi voinut päätellä tämän
maailmantiedosta mutta kysyi mieluummin", promptin kiristäminen on väärä seuraava askel —
se ostaa nuo tapaukset takaisin `keksityillä`. Oikea askel on antaa mallin **kysyä ja
tallentaa vastaus** (porras A6), jolloin sama kysymys ei toistu.

## T4 — rakenteinen kutsukerros

Mitattu 2026-08-18. Kutsukerros (`src/gemma.ts`): JSON aidasta, valibot-validointi, retry,
WoL-toipuminen, auditointi.

### Oppi 5 — kutsukerros ei muuttanut mallin tulosta, ja se on tulos

Sama gold-joukko (N=28, variantti B, päättely pois) ajettiin uudestaan kutsukerroksen läpi:
`oikein` 17, `unclear-oikein` 9, `puuttuu` 2 = **26/28**, mediaani 933 ms. T3b:n suora ajo
antoi saman 26/28 ja 0,8–1,2 s. Skeemavalidointi ja auditointi eivät siis maksa mitattavaa
aikaa eivätkä siirrä tuloksia luokasta toiseen.

Uusintayritys pidettiin mittausajossa pois päältä (`yritykset: 1`) tarkoituksella: retry
siirtäisi `ei-jasentynyt`-tapauksia hiljaa oikeiksi, ja kaksi ajoa lakkaisi vertautumasta.

*Yleistys:* kun infrapala lisätään mallin ympärille, aja sama mittausjoukko ennen ja jälkeen.
Jos luvut liikkuvat, infra muutti tehtävää — ja retry on tavallisin syy siihen että mittaus
paranee ilman että malli parani.

### Oppi 6 — skeeman valinnainen kenttä ei opeta mallille mitään

Vastausskeemassa on `kysymys`-kenttä `unclear`-tapauksia varten, ja §V10 vaatii että epävarmuus
johtaa tarkentavaan kysymykseen. Mitattu: variantti B tuotti **10 `unclear`-vastausta ja
0 kysymystä**. Syy on suoraan luettavissa roolitiedostosta — `roles/tunnista-henkilo-b.md`
näyttää mallin `unclear`-esimerkin muodossa `{"henkilot": [], "status": "unclear"}`, ilman
kysymyskenttää. Malli tuotti tarkalleen sen mitä sille näytettiin.

Huom: T3b:n probe (§R3) näki kysymyksen — mutta se ajettiin eri promptilla. Yhden probe-ajon
havainto ei siirry toiselle promptille.

*Yleistys:* kutsupaikan skeema ja mallin ohje ovat kaksi eri sopimusta. Valinnainen kenttä
skeemassa on lupa palauttaa se, ei ohje tuottaa se — kentän on näyttävä promptin
esimerkkimuodossa tai sitä ei tule. Ja kun kenttä on pakollinen tuotteen kannalta
(tarkentava kysymys on koko epävarmuuspolun arvo), sen puuttuminen on mitattava, ei oletettava.

## T5 — aika: koodi vs. malli

Mitattu 2026-08-18. N=14 (gold-viestit joissa tasan yksi tapahtuma), sama syöte ja sama
viitepäivä molemmille, malli 3 ajoa. `docs/mittaukset/t5-aika-vertailu.json`.

### Oppi 7 — malli ei tarvinnut poimintavaihetta, koodi tarvitsi

| | päivä oikein | kello oikein |
|---|---|---|
| koodi (regex-normalisointi, koko viesti syötteenä) | 14/14 | 12/14 |
| malli (`gemma4-26b`, 3 ajoa) | 13, 12, 12 | 13, 12, 12 |

Koodin molemmat kellovirheet syntyivät samasta syystä: se sai koko viestin, vaikka se on
kirjoitettu **yhdelle ajanilmaukselle**. Käsin rajatulla ilmauksella molemmat menevät oikein.
Malli luki saman viestin ilman rajausta ja osui yhtä usein.

Toinen puoli samasta luvusta: malli hajosi 12–13/14 välillä **samalla promptilla ja samalla
syötteellä**, kun koodi antaa aina saman tuloksen. Mallin virheet olivat viikonpäivälaskenta
("La klo 12" torstaina saapuneessa viestissä → valitsi saapumispäivän) ja menneisyyteen kirjattu
merkintä (2/3 ajossa väärin).

*Yleistys:* kun harkitset korvaavatko regexit mallin, mittaa **koko tehtävä**, älä sitä osaa
jonka regex tekee hyvin. Regex voittaa rajatulla syötteellä ja häviää sen rajaamisessa — ja
rajaus on se työ jota kukaan ei laske mukaan. Vastapaino: pieni malli tuottaa **eri tuloksen eri
ajoilla**, joten "yhtä hyvä keskimäärin" ei ole sama kuin "yhtä hyvä". Determinismi on oma
arvonsa siellä missä tulos kirjoitetaan kantaan.

### Oppi 8 — kuluva päivä promptiin riitti vuosipäättelyyn

§R5 mittasi että vuodeton päiväys ("Perjantaina 27.2.") osui menneisyyteen kun promptissa ei
ollut kuluvaa päivää. Kun prompti kertoo päivän, viikonpäivän ja viikkonumeron, sama malli osui
vuoteen jokaisessa ajossa — myös vuodenvaihteen yli. Jäljelle jäänyt virhe ei ollut vuosi vaan
viikonpäivän laskenta.

*Yleistys:* "malli ei osaa päivämääriä" on lähes aina "promptissa ei ollut tätä päivää". Anna
kalenterifaktat (päivä, viikonpäivä, viikkonumero) promptissa tai toolina — ne ovat dataa, eivät
päättelyä, eikä mallin kuulu johtaa niitä mistään.

## T6 — putki ja kevyt portti

Mitattu 2026-08-18, gold-joukko N=28, kolme ajoa. `docs/mittaukset/t6-putkirooli.json`.

### Oppi 9 — "ei jäsentynyt" on syytös harnessia vastaan, ei mallia vastaan

Uusi putkirooli sai 23/28, kaksi tapausta luokkaan `ei-jasentynyt`. Raakavastaus paljasti syyn:
monitapahtumaisessa viestissä malli oli tuottanut **neljä kelvollista JSON-lohkoa peräkkäin**,
yhden per tapahtuma — juuri niin kuin viesti edellytti. JSON-poimintamme otti uloimman
`{`:n ja viimeisen `}`:n väliltä, eli liitti neljä oliota yhdeksi rikkinäiseksi merkkijonoksi.

Poiminta korjattiin ottamaan ensimmäinen **tasapainoinen** lohko: 23/28 → 25/28 ilman että
promptiin koskettiin.

*Yleistys:* kun mittari näyttää mallin tuottavan roskaa, lue raakavastaus ennen kuin korjaat
prompttia. Jäsennysvirhe kertoo useimmiten että malli teki jotain oikein jota emme osanneet
ottaa vastaan. Pidä `ei-jasentynyt` omana luokkanaan juuri tästä syystä — jos se sulautuu
`unclear`iin, tämä vika on näkymätön.

### Oppi 10 — pakollinen kenttä promptin esimerkissä on ainoa tapa saada se

§R27 mittasi että malli ei tuottanut `kysymys`-kenttää kertaakaan (0/10), koska promptin
`unclear`-esimerkissä ei ollut sellaista. Kun esimerkki muutettiin muotoon
`{"otsikko": "", "henkilot": [], "status": "unclear", "kysymys": "…"}` ja viereen kirjoitettiin
yksi rivi ("kysymys on pakollinen aina kun status on unclear"), tulos oli **11/11 ja 10/10**
kolmessa ajossa. Sama koski otsikkoa: 17/17.

Hinta oli mitattavissa ja se kannattaa tietää: henkilötunnistus 26/28 → 25/28, ja yksi tapaus
siirtyi luokkaan `keksitty` — sama tapaus jonka few-shot-esimerkit toivat variantti C:hen
(oppi 2). Laajempi vastausmuoto vetää mallia sitoutumaan.

*Yleistys:* kentän saa mallilta kirjoittamalla sen **esimerkkivastaukseen**, ei skeemaan eikä
proosaohjeeseen. Ja kun vastausmuotoon lisätään kenttiä, mittaa samalla se kyky joka oli jo
mitattu — laajennus ei ole ilmainen, ja hinta näkyy sitoutumishalussa.

### Oppi 11 — kolme ajoa identtisellä jakaumalla on eri asia kuin yksi ajo

Putkirooli antoi kolmessa peräkkäisessä ajossa täsmälleen saman jakauman (17/8/1/1/1), myös
samat virheelliset viestit. T5:n aikatehtävässä sama malli heitti 12–13/14 välillä. Ero ei ole
mallissa vaan tehtävässä: kun vastausjoukko on annettu ja konteksti mahtuu prompttiin, tulos on
lähes deterministinen; kun tehtävä vaatii laskentaa (viikonpäivät, päivämäärät), se ei ole.

*Yleistys:* toistettavuus on tehtäväkohtainen ominaisuus, ei mallikohtainen. Mittaa se erikseen
jokaiselle vaiheelle jonka aiot laittaa kirjoituspolulle — ja jos vaihe heiluu, se tarvitsee
joko koodin rinnalleen tai ihmisen vahvistuksen, ei parempaa prompttia.

## T15/T16 — muutospolku (porras A5)

Mitattu 2026-08-18. Skenaariot `tests/fixtures/muutos-skenaariot.json` ajettuna oikean putken
läpi (12 skenaariota, 14 viestiä), gold-joukko rinnalla.

### Oppi 12 — sama data kahdesta lähteestä on bugi joka ei näy virheenä

Putkiagentti luki perheen ja kalenterin omalla kantayhteydellään, kun putki käytti omaa
kahvaansa. Testit (stub) menivät läpi, tyypit menivät läpi, malli vastasi kieliopillisesti
oikein — ja skenaariot antoivat **2/8**, koska malli katsoi tyhjää kalenteria ja kysyi aivan
oikein "mihin tapahtumaan tämä viittaa?". Kun data siirrettiin kulkemaan kutsujalta viestin
mukana, tulos oli **8/8** ilman promptimuutosta.

*Yleistys:* agentti ei saa hakea kontekstiaan itse, jos kutsujalla on jo se konteksti. Malli ei
voi kertoa katsovansa väärää dataa — se vastaa järkevästi sille annettuun. Kun mittari romahtaa
ilman että mikään kaatuu, epäile ensin **mitä malli näki**, älä sitä miten se päätteli. Halvin
tapa: tulosta prompt sellaisenaan yhdestä ajosta.

### Oppi 13 — "ensi viikolle" ja "kahden päivän päästä" lasketaan eri kellosta

Siirtoviestissä on kaksi mahdollista lähtökohtaa: siirrettävän tapahtuman aika ja viestin
lähetyshetki. "Ensi viikolle samaan aikaan" tarkoittaa tapahtuman viikonpäivää viikkoa
myöhemmin; "kahden päivän päästä" tarkoittaa kahta päivää tästä hetkestä. Yhden säännön prompti
sai vuorotellen toisen oikein ja toisen väärin — kumpaankin suuntaan, riippuen kumpi sääntö
kirjoitettiin. Kaksi nimettyä lokeroa ja **yksi esimerkkipari samasta tilanteesta** korjasi
molemmat: 12/12.

*Yleistys:* kun malli sekoittaa kaksi tapausta keskenään, älä vahvista sääntöä — **erota
tapaukset nimillä ja anna yksi esimerkki jossa molemmat esiintyvät samaan aikaan**. Vahvempi
yksi sääntö siirtää virheen toiseen suuntaan; erottelu poistaa sen.

### Oppi 14 — laajennettu vastausmuoto rikkoo vanhan mittarin, ei vain tuloksen

Kun rooliin lisättiin muutospäätös, gold-joukon henkilötarkkuus näytti putoavan 25/28 → 21/28.
Kolmasosa "virheistä" oli mittarin vika: muutosvastaus ei sisällä henkilölistaa lainkaan (otsikko
ja henkilöt periytyvät siirrettävältä riviltä), ja juuri gold-joukon aidot muutospyynnöt
kirjautuivat siksi puuttuviksi. Lokeroituna oikein luku oli 23/28.

*Yleistys:* kun vastausmuotoon lisätään toiminto, **mittari on päivitettävä samassa
committissa**. Muuten vanha mittari mittaa uutta tehtävää ja tuottaa regression joka ei ole
olemassa — ja pahempi tapaus on se jossa se piilottaa aidon regression kohinaan.

## T13 — malli sulkee silmukan itse (porras A6)

Asetelma: yksi agentti (`src/agents/silmukka.ts`), neljä toolia (`kysy_ihmiselta`,
`perhe_lisaa_piirre`, `perhe_lisaa_nimimuoto`, `luo_tapahtuma`), **ei koodin määräämää
järjestystä**. Kolme gold-viestiä (17, 16, 37), joista poistettiin kylvön jälkeen se piirre jonka
kautta viesti liittyy henkilöön — kysymyspakko on siis aito eikä lavastettu. Sama viesti ajetaan
kahdesti samaa kantaa vasten, 3 kierrosta per tapaus (N=9 paria, 18 live-ajoa).
Tulokset: `docs/mittaukset/t13.json`, päättely `plans/2026-08-18-t13-silmukka.md`.

Loppuluvut: **tallensi tarkennuksen 9/9 · loi oikean määrän tapahtumia 9/9 · toisella ajolla ei
kysynyt uudestaan 9/9**. Ei `usePersistentState`ä, ei subagentteja, ei koodiporttia — pysyvyys tuli
kannasta ja kolme korjausta olivat kaikki promptissa.

### Oppi 15 — malli kysyy mielellään, mutta ei tallenna vastausta ellei tallennus ole oma vaiheensa

Ensimmäinen ajo: malli kysyi (1/1), sai vastauksen, käytti sen oikein ja loi tapahtumat oikein —
mutta **tallensi tarkennuksen 0/1**. Ohje kyllä sanoi "tallenna vastaus heti … ennen kuin luot
tapahtuman". Se ei riittänyt, ja syy on ymmärrettävä: mallilla ei ole *tämän ajon sisällä* mitään
syytä tallentaa, koska se tietää vastauksen jo. Hyöty realisoituu vasta seuraavassa ajossa, jota se
ei näe.

Korjaus oli **sama ohje kolmessa paikassa** (`roles/silmukka.md` numeroituna pakollisena vaiheena
konkreettisin tool-kutsuesimerkein, `kysy_ihmiselta`-toolin kuvauksessa, ja backstoppina
`luo_tapahtuma`-toolin kuvauksessa). Sen jälkeen 9/9. Tämä toistaa peritty-osion havaintoa
päällekkäisistä ohjeista, mutta terävämmässä muodossa:

**Yleistyy:** kun toiminnon hyöty näkyy vasta *seuraavassa* ajossa, se ei tapahdu ilman että se on
kirjoitettu omaksi numeroiduksi vaiheeksi esimerkkikutsuineen. Malli optimoi näkyvää tehtävää, ja
"muista tämä ensi kerraksi" ei ole näkyvä tehtävä. Vastaava kohta missä tahansa agentissa: cachen
täyttö, opitun kirjaaminen, indeksin päivitys.

### Oppi 16 — mittari joka lukee lopputilaa mittaa myös kaikkea muuta mikä siihen valui

Ensimmäinen mittausversio näytti "toisella ajolla ei kysynyt uudestaan" **vihreänä silloinkin kun
mitään ei ollut tallennettu**. Syy: toisen ajon promptissa oli mukana kalenterin tila, ja
ensimmäisen ajon luoma tapahtumarivi kantoi henkilön nimen. Malli luki vastauksen edellisen ajon
*tapahtumasta*, ei perhetiedosta — eli mittari mittasi kahta eri muistikanavaa yhtenä.

Korjaus: kalenteri tyhjennetään ajojen välissä, jolloin ajojen välillä muuttuu **vain** se asia
jota mitataan. Sama vika kuin §B13:ssa: kaksi kykyä yhden luvun takana.

**Yleistyy:** kun mittaat "oppiko agentti X:n", poista ajojen väliltä kaikki muut kanavat joita
pitkin X voisi kulkeutua seuraavaan ajoon. Jos et voi poistaa niitä, et mittaa oppimista vaan
lopputilaa.

### Oppi 17 — jaettu piirre pysäyttää mallin, ellei prompti kerro mitä jakaminen tarkoittaa

Piirre-korjauksen jälkeen viestit 16 ja 37 kysyivät **edelleen** toisella ajolla, vaikka piirre oli
tallessa: kaksi lasta samassa päiväkodissa ⇒ malli kysyi "kumpaa tarkoitat" joka kerta. Se ei ole
tietopuute vaan tulkintasääntö jota kukaan ei ollut kertonut. Yksi promptirivi ("jos piirre osuu
useaan perheenjäseneen, tapahtuma koskee heitä kaikkia; kysy vain jos et saa viestiä liitettyä
keneenkään") vei mittarin 3/9 → 9/9.

Huomaa suunta: `henkilo_piirteet` on rakennettu nimenomaan niin että piirre **rajaa eikä tunnista**
(§R13), ja rakenne oli oikein koko ajan. Mallille se ei silti näy rakenteesta, vain promptista.

**Yleistyy:** datamallin semantiikka ei siirry mallille datan muodosta. Jos yksi rivi voi osua
moneen kohteeseen, prompin pitää sanoa mitä monta osumaa tarkoittaa — muuten malli tulkitsee sen
epävarmuudeksi ja jää kysymään.

### Oppi 18 — vanhan järjestelmän virhe toistui samasta syystä, ja sama yksi rivi korjasi sen

Viesti 16 ("… olisi hyvä että lapsellanne olisi 3-4 paria villasukkia … tee muistutus edelliselle
illalle sukista") tuotti agentilta 2–3 tapahtumaa: itse pihatapahtuman **ja** erillisiä
`Muistutus: Villasukat…`-rivejä, joskus tuplana. Tämä on täsmälleen sama virhe jonka vanha
WhatsApp-botti teki (§R15), eri toteutuksella ja eri mallilla.

Korjaus oli promptirivi ("valmisteluohje ei ole tapahtuma; luo vain ne asiat joilla on oma aika ja
paikka") → tapahtumamäärä 6/9 → 9/9 ja gold-osuma tarkalleen.

**Yleistyy:** edellisen järjestelmän vikalista on hyvä *promptin* tarkistuslista. Vika ei asunut
koodissa kummassakaan järjestelmässä, vaan siinä ettei kummallekaan ollut kerrottu mikä ei ole
tapahtuma.

### Sivuhavainto — malli voi olla goldia järkevämpi

Viesti 37 (päiväkodin **vanhemmille** suunnattu kahvitilaisuus) sai toisella ajolla henkilöksi
`Sanna` (vanhempi) eikä goldin `Aatos, Nelli`. Mittarissa se on 3/9 miinusta, mutta luettuna se on
puolustettava tulkinta: kahville menee vanhempi. Goldin oma `huom` myöntää tapauksen
kaksitulkintaisuuden. Kirjattu tähän eikä korjattu — promptin kiristäminen tässä vaihtaisi vain
virheen suuntaa (§R24).

## T17 — toistuvat tapahtumat ja loppuehdon kysyminen

Asetelma: sama silmukka-agentti kuin T13:ssa, viides tooli (`luo_toistuva_tapahtuma`) jonka
skeema **vaatii loppuehdon**. Kuusi rakennettua skenaariota
(`tests/fixtures/toisto-skenaariot.json`) × 3 kierrosta = 18 live-ajoa,
tulokset `docs/mittaukset/t17.json`.

Loppuluvut: **kysyi oikein 18/18 · tapahtumamäärä oikein 18/18 · toistuvuus oikein 18/18 ·
loppuehto oikein 18/18**. Ei yhtään promptikierrosta — ensimmäinen ajo oli 6/6.

### Oppi 19 — kun toiminnon esiehto on skeemassa pakollinen, malli hankkii sen itse

T13:ssa tallennusvaihe piti kirjoittaa kolmeen paikkaan ennen kuin se tapahtui (Oppi 15). T17:ssa
sama rakenne — "kysy ihmiseltä ennen kuin toimit" — onnistui **ensimmäisellä yrityksellä**. Ero ei
ole promptin laadussa vaan siinä mihin pakko on koodattu:

- Oppi 15:n tallennus oli *lisätyö jonka voi jättää tekemättä* ilman että mikään estyy.
- T17:n loppuehto on toolin **oma pakollinen syöte**: ilman sitä `luo_toistuva_tapahtuma` palauttaa
  `ok:false` ja syyn "kysy ihmiseltä mihin asti se jatkuu". Malli ei voi tehdä tehtävää ohittamalla
  kysymyksen, joten se kysyy.

**Yleistyy:** kun haluat että agentti hankkii tiedon ihmiseltä ennen toimintoa, tee tiedosta
toiminnon pakollinen argumentti äläkä erillistä vaihetta ohjeessa. Ohje kertoo *mitä pitäisi*,
skeema määrää *mikä on mahdollista* — ja mahdottomuus ei unohdu ajon puolivälissä. Sama pätee
kääntäen: jos jokin ei saa olla pakollista (§C4:n `unclear`), älä laita sitä skeemaan pakolliseksi.

### Oppi 20 — malli osaa muuntaa ihmisen vastauksen oikeaan kenttään, kun kentät ovat erillisiä

Sama kysymys ("Mihin asti tämä jatkuu?") sai kolme eri vastausmuotoa: `31.5. asti` →
`loppuu_pvm=2026-05-31`, `10 kertaa` → `loppuu_kertoja=10`, `puoli vuotta` → `loppuu_kuukausia=6`.
Kaikki 3/3 oikein kolmella kierroksella. Kentät ovat erillisiä ja koodi vaatii niistä tasan yhden;
malli ei kertaakaan yrittänyt normalisoida "puolta vuotta" päivämääräksi itse — se valitsi kentän
ja jätti laskennan koodille.

**Yleistyy:** anna vaihtoehtoiset syötemuodot omina kenttinään sen sijaan että pyytäisit mallia
normalisoimaan yhteen muotoon. Malli on hyvä valitsemaan (§ "luota: valinta valikosta") ja huono
aritmetiikassa — "puoli vuotta alkaen 14.3." on päivämääräaritmetiikkaa, ja se kuuluu koodille.

### Oppi 21 — rakenteellinen mahdottomuus on halvempi kuin sen vartiointi

"Ikuinen toistuva tapahtuma" estetään kolmella tasolla, ja jokainen taso maksoi muutaman rivin:
toolin skeema (malli näkee ehdon), koodin portti (`ok:false` + luettava syy), ja **kannan trigger**
(`migrations/002-toistuvat.sql`: toistuvalla rivillä on oltava tasan yksi loppuehto). Viimeinen on
se joka pätee myös sille kirjoituspolulle joka kirjoitetaan ensi vuonna.

Huomaa mitä *ei* tehty: mitään ei tarkisteta siitä, oliko loppuehto mielestämme järkevä. Kolmen
kuukauden tanssikausi ja kymmenen vuoden viikkopalaveri menevät molemmat läpi. Portti estää
mahdottoman, ei epätodennäköistä (§C3).

## T7 — yksi sisääntulo, ja mitä poisto maksaa

### Oppi 22 — ennen vanhan polun poistoa listaa mitä VAIN se osaa

Agenttipolku ja vanha koodipolku eivät ole sama joukko kykyjä, vaikka mittarit näyttäisivät
samalta. Tässä projektissa poistettava putki oli ainoa paikka joka osasi päättää "uusi tapahtuma
vai olemassa olevan siirto" — kyky joka oli mitattu vihreäksi omana portaanaan. Poisto olisi
peruuttanut sen hiljaa: mikään testi ei kaadu siitä että agentilta *puuttuu* tooli.

Korjaus ei ollut polun säästäminen vaan kyvyn siirtäminen mallille toolina (`siirra_tapahtuma`).
Sama pätee mihin tahansa Flue-projektiin jossa koodipolku korvataan agentilla: **kyky per polku
-lista ensin, sitten poisto.** Poisto joka vähentää koodia mutta ei kykyä on onnistunut; poisto
joka vähentää molempia on regressio jolla on siisti diff.

### Oppi 23 — kuivaharjoittelu ei saa valehdella mallille

`--dry` toteutettuna niin että toolit palauttavat "en kirjoittanut" muuttaa juuri sitä mitä ollaan
mittaamassa: malli näkee epäonnistuneen kirjoituksen ja alkaa yrittää uudelleen tai kysyä. Tässä
ajo tehdään SQLiten `VACUUM INTO`-tilannekopiota vasten — toolit kirjoittavat oikeasti ja
vastaavat `ok:true`, mutta oikea kanta ei muutu.

Yleistys: **kuivaharjoittelu kuuluu ajon ympärille, ei toolien sisään.** Vaihda se resurssi jota
toolit koskevat, älä toolien käytöstä. Poikkeus on tarkoituksella se mitä ajosta halutaan pitää:
auditointirivi menee silti oikeaan kantaan, koska kutsu todella tapahtui.

## §B8 — WoL-toipuminen: kehyksen läpi kulkeva virhe menettää tyyppinsä

### Oppi 24 — virheen luokittelu on luettava kehyksen rakenteisista kentistä, ei `message`+`cause`-ketjusta

Mitattu 2026-08-18 nukkuvaa isomankelia vasten (`scripts/wol-toipuminen.mjs`).

Kutsupolku oli kirjoitettu toipumaan nukkuvasta koneesta: yhteysvirhe → WoL-magic-paketti →
uusintayritys. Magic-paketin muoto oli yksikkötestattu ja virheen luokittelu oli yksikkötestattu
(`ECONNREFUSED`, `fetch failed`, `EHOSTUNREACH`). Ketju ei silti lauennut kertaakaan — se oli
**rikki**, ei vain todistamaton, ja vika näkyi vasta kun kone oikeasti nukkui:

```
OperationFailedError [FlueError]: dispatch(sub_…) failed: Connection error.
  message: "[flue] Agent run failed (submission sub_…)."
  type:    "operation_failed"
  cause:   undefined
  meta:    { operation: "dispatch(sub_…)", reason: "Connection error." }
```

Alkuperäinen `ECONNREFUSED` ei tule läpi missään muodossa. `cause` on tyhjä, joten `message` +
`cause`-ketjua kävelevä virhetekstin keruu tuotti `"[flue] Agent run failed (…) | [object
Object]"`. Luokittelu näki mallivirheen, herätystä ei yritetty, ja kutsu palautti `ok:false`
3,2 sekunnissa — nopeasti ja väärin. Korjattuna sama ajo: `ok:true`, `yritykset:2`, 22,5 s.

Yleistys mihin tahansa Flue-projektiin (ja mihin tahansa kehykseen joka kääriä virheensä):

- **Kehys ei säilytä virheen tyyppiä, se säilyttää sen kuvauksen** — ja usein muualla kuin
  `message`ssa. Kerää luokittelua varten myös `type`, `code`, `details`, `reason` ja `meta`,
  ja serialisoi tuntematon `cause`-olio JSONiksi äläkä `String()`illä (joka antaa
  `[object Object]`).
- **Yksikkötesti joka syöttää paljaan `ECONNREFUSED`in testaa polkua jota tuotannossa ei ole.**
  Testin syötteen pitää olla se muoto jonka kehys oikeasti tuottaa. Tämä testi oli vihreä koko
  ajan kun ominaisuus oli rikki.
- **Toipumispolkua ei voi todistaa hyvässä säässä.** Vikatilan on oltava aidosti päällä, ja ajo
  joka mittaa toipumista kannattaa saada **kieltäytymään** kun vikatilaa ei ole: vihreä tulos
  hereillä olevaa konetta vasten olisi valhe, ja juuri se valhe piti §B8:n auki kuukauden.

## T19 — toistuvan sarjan yksi kerta

### Oppi 25 — "sama asia eri aikaan" ei ole uusi tapahtuma, ja ero on rakenteessa eikä promptissa

Toistuvassa sarjassa on kaksi eri muutosta jotka näyttävät viestissä lähes samalta:

- *"tanssitunnit siirtyvät jatkossa klo 12"* — koko sarja,
- *"21.3. tanssi on poikkeuksellisesti sunnuntaina"* — yksi kerta.

Väärä valinta ei näy virheenä missään. Koko sarjan siirto yhden kerran sijaan muuttaa hiljaa
jokaisen tulevan kerran, ja ihminen huomaa sen vasta viikkoja myöhemmin väärään aikaan menneestä
kalenterimerkinnästä.

Ratkaisu ei ole tarkempi prompti yhdelle työkalulle vaan **kaksi työkalua joiden nimet ovat eri**
(`siirra_tapahtuma` vs. `siirra_yksi_kerta`/`peru_yksi_kerta`) — §R40 mittasi että malli valitsee
kahdesta kirjoitustyökalusta oikean ja antaa oikeat argumentit. Lippukenttä (`vain_tama_kerta:
true`) olisi ollut helppo jättää pois, ja poisjätetty lippu tarkoittaa hiljaa väärää operaatiota.
Yleistys: **kun kaksi operaatiota eroavat vaikutukseltaan ratkaisevasti, ne ovat kaksi työkalua,
eivät yksi työkalu ja boolean.**

Kannassa poikkeus on rivi joka **viittaa sarjaan** (`sarja_id` + `poikkeus_pvm`), ei irrallinen
tapahtuma. ICS:ssä se saa sarjan UID:n ja `RECURRENCE-ID`:n; oma UID näyttäisi asiakkaalle sekä
alkuperäisen että siirretyn kerran — täsmälleen se duplikaattivika joka kaatoi vanhan botin
(§R15), uudessa muodossa. Peruttu kerta on `EXDATE` eikä oma VEVENT, ja rivi säilyy silti
kannassa: "tämä kerta on peruttu" on tietoa, kun taas poistettu rivi olisi vain puuttuva tieto.

### Oppi 26 — portti ei saa laskea sarjaa uudestaan

Houkutus on tarkistaa että poikkeuksen kerta on *oikeasti* sarjan esiintymä laajentamalla RRULE.
Se olisi koodiin siirrettyä älyä: täysi laskenta hylkäisi myös rajatapaukset joissa malli on
oikeassa ja meidän RRULE-toteutuksemme puutteellinen.

Raja vedettiin **mahdottoman ja tulkintavirheen väliin**:

- portti estää: lauantaisarjasta ei voi poiketa tiistaina, sarja ei ala ennen omaa alkuaan eikä
  jatku loppuehdon yli, sama kerta ei voi olla poikkeus kahdesti (kannan uniikkirajoite),
- portti EI estä: `INTERVAL`. "Joka toinen lauantai" -sarjassa väärä lauantai on tulkintavirhe
  jonka ihminen näkee kalenterista, ei mahdottomuus.

Sääntö on sama kuin muuallakin tässä projektissa: portti tarkistaa ettei mahdoton mene läpi, se
ei arvostele mallin tulkintaa. Testi joka vartioi *poissaoloa* ("EI tarkista INTERVALia") on tässä
yhtä tärkeä kuin testi joka vartioi tarkistusta — muuten portti kasvaa huomaamatta.

## T9/T19 — mitä mittaus paljasti harnessista

### Oppi 27 — aikakatkaisu joka vain lopettaa odottamisen on pahempi kuin ei aikakatkaisua

Toolivetoinen agentti voi jäädä silmukkaan: jokainen yksittäinen mallikutsu onnistuu, joten
kutsukohtainen aikaraja ei laukea koskaan. Raja on siis asetettava **koko ajolle**.

Ensimmäinen toteutus oli `Promise.race([kahva.read(kuitti), aikaraja])`. Se lopetti odottamisen —
eikä ajoa. Hylätty agentti jatkoi taustalla, ja koska mittausajuri oli jo siirtynyt seuraavaan
tapaukseen ja vaihtanut kantakahvan, **sen toolikutsut kirjoittivat seuraavan tapauksen kantaan.**
Mittari näytti mallin siirtäneen väärän tapahtuman väärään aikaan; kirjoitus tuli edellisestä
ajosta. Sama arvo (`2026-03-21T12:00`) esiintyi kolmessa toisiinsa liittymättömässä skenaariossa —
se oli ainoa vihje.

Korjaus on `kahva.abort()` ennen virheen heittoa: Fluen abort on durable ja pysäyttää myös
keskeneräiset toolikutsut. Pelkkä keskeytyksen korjaaminen vei mittarin **9/18 → 15/18** ilman
yhtäkään promptimuutosta.

Yleistys: **hylätty agenttiajo ei ole hiljainen, se on hitaasti kirjoittava.** Jos ajo voi tehdä
sivuvaikutuksia, siitä luopuminen on peruutettava eksplisiittisesti — ja mittausajurissa, jossa
konteksti (kanta, kanava) vaihtuu tapausten välissä, vuotanut ajo naamioituu mallin virheeksi.

### Oppi 28 — päällekkäiset toolikuvaukset tuottavat sekä väärän valinnan että silmukan

`siirra_tapahtuma`n kuvaus lupasi hoitaa myös sen kun asia "peruuntuu toiseen aikaan". Peruminen
valui siis siirtotyökaluun, ja malli tuotti nollasiirron: `siirra_yksi_kerta(kerta=18.3.,
alku=18.3.)` — kerran siirtäminen omaan aikaansa. Sen jälkeen se yritti korjata itseään ja jäi
kiertämään.

Kaksi korjausta samaan juureen:

1. **Sana pois väärästä kuvauksesta** ja `peru_yksi_kerta`:lle eksplisiittiset laukaisusanat
   ("on peruttu", "ei ole", "jää väliin") + kielto käyttää siirtoa perumiseen.
2. **Portti tunnistaa nollasiirron mahdottomaksi** ja kertoo hylkäyksessä oikean työkalun nimen —
   portin verdikti on mallille luettava ohje, ei vain este.

Mittari **15/18 → 18/18 (3 kierrosta)**, ja ajokestot putosivat 120 sekunnin aikakatkaisusta
2–3 sekuntiin. **Silmukka ei ollut mallin ominaisuus vaan oire kahdesta työkalusta jotka
lupasivat saman asian.** Kun agentti jää kiertämään, epäile ensin toolijoukon rajoja — ei mallin
kärsivällisyyttä.

### Oppi 29 — normalisoi tunniste ennen kuin luotat uniikkirajoitteeseen

Malli antaa saman toistuvan esiintymän milloin päivänä (`2026-03-18`), milloin kellonajan kanssa
(`2026-03-18T17:00`). Kannan `UNIQUE(sarja_id, poikkeus_pvm)` ei näe niitä samana, joten sama kerta
päätyi yhtä aikaa **siirretyksi ja perutuksi** — tila jota ei ole olemassa, ja jonka ICS esittäisi
sekä `RECURRENCE-ID`:nä että `EXDATE`na samalle hetkelle.

Kun malli saa antaa tunnisteen vapaassa muodossa, rajoite suojaa vain sitä muotoa jossa tunniste
sattui tulemaan. Normalisointi kuuluu porttiin, kirjoituksen eteen — ja se on eri asia kuin
tulkinnan arvostelu: sarjan oma kellonaika on fakta kannassa, ei arvaus mallin tarkoituksesta.

### Oppi 30 — mittari ei saa vaatia saavuttamatonta

T9 ajaa jokaisen viestin tyhjää kalenteria vasten, jottei tila vuoda viestien välillä. Gold-joukossa
on kuitenkin kaksi viestiä joiden oikea vastaus on "älä luo mitään, tämä on jo kalenterissa" —
tieto jota tyhjää kantaa vasten ei voi olla. Ne lokeroitiin `ei-vertailukelpoinen`.

Saavuttamaton vaatimus mittarissa ei ole ankaruutta vaan kohinaa: se laskee lukua kertomatta mitään
korjattavaa, ja houkuttelee korjaamaan promptia asiasta joka ei ole promptin vika.

### Oppi 31 — "mittaus on hidasta" on oire, ei ominaisuus

T9:n kolmen kierroksen ajo eteni ensin ~105 sekuntia tapausta kohti, kun yhden kierroksen ajo oli
edennyt ~20 sekunnissa. Ensimmäinen selitys oli uskottava ja väärä: llama.cpp:n prefix-välimuistin
kylmeneminen kun peräkkäiset promptit vaihtelevat. Ajo keskeytettiin ja merkittiin blokkeriksi.

Todellinen syy oli sama toolikuvausten päällekkäisyys joka löytyi T19:stä (Oppi 28): malli kiersi
työkalujen välillä koko ajan, ei vain niissä tapauksissa jotka päätyivät aikakatkaisuun. Kun
kuvaukset korjattiin, sama 48 tapauksen ajo valmistui **alle 9 minuutissa** — ja tulosjakauma oli
identtinen yhden kierroksen ajon kanssa.

Yleistys: kun paikallinen mittaus on odottamattoman hidas, **älä selitä sitä infrastruktuurilla
ennen kuin olet lukenut mitä malli tekee sillä ajalla.** llama.cpp:n `/slots` kertoo sen yhdellä
kyselyllä: kasvava `n_prompt_tokens` on silmukka, ei välimuistihuti.

### Oppi 32 — ajon kulkua koskeva sääntö ei mene läpi promptilla; se tarvitsee lipun

Käyttäjä päätti, että kun aika ja asia ovat varmoja mutta henkilö jää auki, tapahtuma kirjataan
ilman henkilöä. Päätös oli oikea ja mitattavasti hyvä: T9:n tapahtumamäärä nousi 21/42 → 32/42
eikä `keksitty` noussut nollasta.

Se kuitenkin romahdutti oppimissilmukan. T13:n mittari putosi: kysyi **9/9 → 3/9**, tallensi
**9/9 → 6/9**. Syy on rakenteellinen eikä sanamuodollinen — henkilötön kirjaus oli malli**lle**
halvempi tapa päästä hyväksyttyyn lopputulokseen kuin kysyä. Sääntö "tämä on varasuunnitelma, ei
oikotie" on ajan kulkua koskeva järjestysvaatimus, ja sellainen ei ole promptissa todennettavissa:

- promptin kiristys ("kysy ensin, kirjaa henkilöttömänä vasta jos vastausta ei tule") → 3/9,
- toolikuvauksen kiristys ("tyhjä `henkilot` sallittu VAIN kun kysyit etkä saanut vastausta") → 3/9,
- **kolme ajoa, identtinen tulos** — vakaa käytös, ei kohinaa.

Vasta ajonlaajuinen lippu toimi: `kysy_ihmiselta` merkitsee vastaamattoman kysymyksen, ja
`luo_tapahtuma` hylkää tyhjän henkilölistan jos merkintää ei ole. Hylkäys kertoo mallille mitä
tehdä ("kutsu kysy_ihmiselta ensin"), joten se on ohje eikä pelkkä este.

Tulos parani **jokaisella akselilla** kumpaankin aiempaan tilaan verrattuna: T9:n tapahtumamäärä
34/42, kysyi 22/48, henkilö `oikein` 27, `vaara` **0**, `keksitty` **0**; T13:n tallennus takaisin
9/9:ään.

Kaksi yleistystä mihin tahansa Flue-projektiin:

1. **Erota "mitä saa tehdä" ja "missä järjestyksessä".** Sisältösäännöt menevät promptilla; ajon
   kulkua koskevat esiehdot eivät, koska malli ei näe omaa historiaansa vaatimuksena vaan
   kontekstina. Esiehto kuuluu sinne missä se on **todennettavissa**: ajon tilaan.
2. **Merkintä tehdään toolissa, ei mallin kertoman perusteella.** Malli voi väittää kysyneensä;
   lipun asettaa se tooli joka oikeasti kysyi.

Ja huomio portista: tämä ei ollut mallin tulkinnan arvostelua (§C3) vaan vaatimus että silmukka on
kuljettu. Portti sai luvan vasta kun prompti ja toolin muoto oli **mitattu** riittämättömiksi —
projektin oma järjestys piti, ja mittaus oli se joka antoi luvan.

## Kenttäkohtainen kysymyskielto on promptityötä (T20, gemma4-26b, 2026-08-19)

Kysyminen on hyvä lopputulos vain silloin kun vastaus ei ole syötteestä pääteltävissä. Tapahtuman
otsikko on pääteltävissä aina: se on nimilappu sille mistä viesti puhuu, ei tieto jota mallilla ei
voisi olla. Silti malli kysyi sitä ajoittain, koska "älä arvaa, kysy" -sääntö oli kirjoitettu
kentästä riippumattomaksi.

Korjaus oli yksi kappale roolipromptissa ja sama kahdessa toolikuvauksessa: **otsikkoa ei koskaan
kysytä, tiivistä se itse** — ja luettelo siitä mihin kysyminen on varattu (kuka, toiston loppu,
kumpi kalenterin rivi). Ei koodiporttia; kenttä pysyi pakollisena kannassa, portti ei arvostele
tiivistystä.

Mitattu gold-joukolla 3 kierrosta ennen/jälkeen (n=48): otsikkoa koskevat kysymykset 1 → 0,
`otsikko-järkevä` 32/34 → 35/35, kysyi ihmiseltä 22/48 → 21/48, `keksitty` 0 → 0.

Kaksi yleistystä mihin tahansa Flue-projektiin:

1. **Rajaa kysymysoikeus kentittäin, älä yleisesti.** Yleinen "kysy kun et tiedä" valuu kenttiin
   joiden arvo on aina pääteltävissä. Kerro promptissa mihin kysyminen on varattu — luettelo
   toimii paremmin kuin kielto yksin.
2. **Kysymisen rajaaminen yhdessä kentässä ei vaimenna kysymistä muissa.** Pelko oli että
   "älä kysy" siirtää mallia arvaamaan myös henkilössä (aiempi mittaus, §B24, oli nähnyt juuri
   sen). Mittaus ei näyttänyt sitä: henkilökysymykset pysyivät ja `keksitty` pysyi nollassa.
   Riski oli aito, ja siksi se mitattiin — mutta suunta ei ole automaattinen.

## T10 kierros 2 — jumin juurisyy ja kysymisen mittaaminen

Mitattu 2026-08-19. Kohteet: agenttiajo joka ei pääty (§B21) ja oppimissilmukan jäännös
(§B24). Mittaukset `docs/mittaukset/t9-b21-toolikorjaus.json`, `t9-paivaohje.json`,
`t9-varusteohje.json`, `t13-b24.json`; päättely `plans/2026-08-19-b21-viesti26.md` ja
`plans/2026-08-19-b24-t13-jaannos.md`.

### Oppi 29 — idempotentin kirjoituksen `false` on mallille epäonnistuminen, ja se on silmukka

Yksi gold-viesti jäi kolmesta ajosta kahdesti aikarajaan. Auditointi tallensi promptin ja
loppuvastauksen muttei toolikutsuja, joten syy ei näkynyt lopputuloksesta. `observe()`-pohjainen
aikajana (`tool_start` + `tool`) paljasti sen kerralla:

```
 1. → perhe_lisaa_nimimuoto({henkilo:"Eero", muoto:"Wilma", …}) ← {"lisattiin":true}
 2. → perhe_lisaa_nimimuoto({henkilo:"Eero", muoto:"Wilma", …}) ← {"lisattiin":false}
 3.–56. identtinen kutsu, identtinen {"lisattiin":false}
```

Ensimmäinen kirjoitus onnistui. Silmukan aiheutti **toisen kutsun vastaus**: paljas `false` on
mallille erottamaton epäonnistumisesta, joten se yritti uudestaan. Toolin *kuvauksessa* luki jo
"lisattiin=false tarkoittaa että tieto oli jo tallessa" — se ei auttanut, ja syy on ajoitus:
**kuvaus luetaan kerran ennen ajoa, tulos luetaan uudestaan joka kierroksella.**

Ensimmäinen korjaus oli vastausmuoto: `{lisattiin: boolean}` →
`{tila: "lisatty" | "oli-jo-tallessa", nimi, seuraavaksi}`, jossa `seuraavaksi` sanoo ääneen
että työ on tehty. Kirjoituspolun oma boolean jäi ennalleen — muutos on siinä mitä malli näkee.
Sama viesti korjauksen jälkeen: **aikakatkaisuja 2/3 → 0/3**, kestot 90–150 s → 9–24 s. Koko
gold-joukolla (n=48) kutsu onnistui 45 → 47, henkilö `puuttuu` 6 → 4, `keksitty` pysyi 0:ssa.

**Se ei kuitenkaan riittänyt, ja se on tämän opin tärkein osa.** Kun promptia myöhemmin
muutettiin, sama silmukka palasi eri muodossa: malli alkoi **varioida argumenttia** (`Wilma` →
`Wimma` → keksitty `uppin`) ja jäi toistamaan sitä — 4/4 ajoa aikarajaan, 134 kutsua. Nimetty
tila katkaisee identtisen toiston, muttei toistoa jossa argumentti muuttuu hiukan joka kerta.
Portaikko kuljettiin kokonaan läpi ja **jokainen askel mitattiin ennen seuraavaa**:

| askel | keino | tulos |
|---|---|---|
| 1 | toolikuvaus kertoi että `false` on onnistuminen | 56 identtistä kutsua |
| 2 | vastausmuoto nimetyksi tilaksi + `seuraavaksi`-ohje | identtinen toisto loppui, varioitu jäi: 4/4 aikarajaan |
| 3 | prompti + toolikuvaus kielsivät nimimuodon keksimisen | 3/4 puhdasta, neljäs jäi toistamaan keksittyä muotoa |
| 4 | **ajonlaajuinen toistoportti** (`kirjaaKutsu`, `src/konteksti.ts`) | 4/4 puhdasta, 10–12 s; gold-joukolla kutsu onnistui **45/45** |

Portti on kapea tarkoituksella: se sallii kaksi kutsua (toinen on kelvollinen
idempotenssitarkistus) ja torjuu **kolmannen kutsun samaan tooliin samoilla argumenteilla
samassa ajossa**. Se ei arvostele sitä oliko nimimuoto järkevä — se torjuu vain sen mikä on
rakenteellisesti hyödytöntä, ja hylkäyksen syy on mallille luettava ohje eikä pelkkä este.

**Yleistyy:** idempotentin toolin "ei tehty mitään, koska oli jo tehty" on **onnistuminen ja se
on nimettävä onnistumiseksi vastauksessa**. Boolean-`false`, tyhjä lista, `changes: 0` ja
`204 No Content` ovat kaikki mallille sama signaali kuin virhe. Sääntö: *jos toolin paluuarvo ei
kerro luettavana tekstinä että seuraava askel on eri kuin tämä, agentti voi jäädä toistamaan
sitä.* Tämä on §R56:n oppi (kaksi työkalua lupaa saman) uudessa muodossa — nyt **yksi työkalu
jonka onnistuminen näyttää epäonnistumiselta**. Ja koska syy näkyi vain toolikutsujen sarjasta,
jokaisessa toolivetoisessa projektissa kannattaa olla ajuri joka tulostaa sen aikajanan;
lopputulos ei kerro jumin syytä koskaan.

### Oppi 30 — luokitteluohje pitää rajata laukaisusanoilla, ei kategorialla

Sama viesti tuotti jumin poistuttua **kolme** tapahtumaa yhden sijasta: kokeen lisäksi
"Hiihtovarusteet mukaan" ja "Sisäliikunta". Ohjeessa oli jo Oppi 18:n sääntö "valmisteluohje ei
ole tapahtuma", eikä se pitänyt, koska varusteohjeella oli oma päivämäärä.

Kaksi promptivarianttia mitattiin kumpikin 3 kierrosta (n=48):

| | loi tapahtuman | tapahtumamäärä oikein | henkilö `oikein` | `puuttuu` |
|---|---|---|---|---|
| lähtötaso | 43/48 | 35/42 | 26 | 4 |
| **leveä**: kaksi lokeroa, päiväohjeeksi myös "mitä koulussa sinä päivänä tehdään" | 38/48 | 32/42 | 23 | 7 |
| **kapea**: vain varusteohje, laukaisusanoina + vastasuuntainen lause | **44/48** | **36/42** | 25 | 4 |

Leveä variantti oli regressio joka ei näkynyt kohdeviestissä vaan **muualla**: se pyyhki myös
*"Huomenna 10–15 makkaranpaistoa jäällä"* ja *"kahvikupposen äärelle"*. Kun mallille kertoo että
tavallisen päivän sisältö ei ole tapahtuma, se alkaa lukea tavallisen arjen menoja tavallisen
päivän sisällöksi — §R24 uudestaan: **sääntöä vahvistamalla virhe vaihtaa suuntaa.**

Kapea variantti eroaa kolmella asialla, ja ne ovat se yleistyvä resepti:

1. **Laukaisusanat, ei kategoria.** "hiihtovarusteet mukaan", "tarkistakaa että varusteet
   tulevat mukaan" — sanamuotoja jotka esiintyvät syötteessä, ei abstraktia luokkaa
   ("tavallisen päivän sisältö") jonka rajan malli joutuu itse vetämään.
2. **Yksi esimerkkipari jossa molemmat tapaukset ovat samassa viestissä** (Oppi 13:n muoto).
3. **Vastasuuntainen lause samassa kohdassa.** "Muu asia jolla on oma aika **on** tapahtuma,
   vaikka se olisi tavallista arkea" + kolme esimerkkiä. Ilman tätä poissulkusääntö kasvaa
   yli rajojensa; sen kanssa se pysyy siinä mihin se kirjoitettiin.

**Yleistyy:** poissulkevaa ohjetta ("X ei ole Y") ei kirjoiteta ilman että sen viereen
kirjoitetaan mikä lähellä oleva asia **on** Y. Poissulku yksin on mallille suunta, ei raja — ja
sen hinnan maksavat tapaukset joita et testannut, eivät se jonka takia ohjeen kirjoitit.

### Oppi 31 — "kysyikö agentti" ei ole mittari, jos kysymistä ei voi pakottaa

T13:n oppimissilmukan mittari `eka-ajo-kysyi` oli pudonnut 9/9 → 6/9 ja epäiltiin regressioksi.
Ajokohtainen luku paljasti että kaikki putoavat tapaukset olivat samoja: malli **päätteli**
henkilöt oikein sen sijaan että kysyi — ja tallensi silti puuttuvan piirteen, loi oikean
tapahtuman ja sai henkilöt oikein.

Hypoteesi oli että asetelma vuotaa: mittaus poistaa kylvöstä vain sen yhden piirteen jonka
kautta viesti liittyy henkilöön. Vuodon tukkiminen (poistetaan myös ryhmätieto) **mitattiin ja
se epäonnistui**: kysyminen ei noussut lainkaan, ja yksi tapaus huononi (tallensi 2/3 → 0/3).
Syy: neljän hengen perheessä **piirteettömyys on itsessään erotteleva tieto** — "ne kaksi lasta
jotka eivät ole koulussa" on päiväkotilapset. Datan poistaminen ei luo epävarmuutta, se vain
siirtää sen muotoa, ja tarpeeksi pitkälle vietynä poistaa myös oikean vastauksen. Fixture
palautettiin ja kokeilu jäi kommentiksi tiedostoon.

Mittari jaettiin sen sijaan kahtia. `toka-ajo-toisti-saman-kysymyksen` (kysyykö toinen ajo
*samaa asiaa* kuin ensimmäinen, sisältösanojen päällekkäisyydellä) = **0/9**, ja
`toka-ajo-EI-kysynyt` palasi **9/9**. Ainoassa tapauksessa jossa tieto on aidosti
saavuttamaton, kaikki viisi mittaria ovat 3/3.

**Yleistyy kaksi asiaa:**

- **Mittari joka laskee "kysyikö" rankaisee onnistunutta päättelyä.** Kun tavoite on siirtää
  työtä mallille, sama luku laskee sekä silloin kun malli laiskistuu että silloin kun se
  paranee. Erota "kysyi kun ei voinut tietää" ja "kysyi vaikka olisi voinut päätellä" — tai
  mittaa sen sijaan **lopputulosta** (tallensiko, osuiko, kysyikö samaa kahdesti).
- **Epävarmuutta ei voi lavastaa poistamalla dataa pienestä joukosta.** Jos jäljelle jäävien
  rivien rakenne kertoo saman asian, poisto tekee tehtävästä vaikeamman muttei epävarman.
  Testaa lavastus ennen kuin nojaat siihen: aja se kerran ja katso vastaako malli "en tiedä"
  vai vastaako se oikein.

### Oppi 32 — malli keksii nimimuotoja äänneasusta, ja keksintö ruokkii silmukkaa

Sama ajo paljasti generaattorin joka tuotti Oppi 29:n silmukan: viestissä esiintyi `Wilma`
(koulun järjestelmä), ja malli päätteli sen olevan kirjoitusvirhe perheenjäsenen nimestä
`Eero`. Suomessa se on foneettisesti puolustettava päätelmä (W ja V ovat sama äänne), mutta
asiallisesti väärä — ja se **kirjoitti perhetietoon pysyvän aliaksen**. Kolmannella yrityksellä
malli keksi aliaksen `uppin` sanasta "ympin".

Toolikuvauksessa oli jo kielto tallentaa kontekstisanoja ("päiväkoti", "koulu"); se ei kattanut
tätä, koska `Wilma` **näyttää ihmisen nimeltä**. Lisätty sääntö sekä prompttiin että
toolikuvaukseen: *tallenna nimimuoto vain kun ihminen on kertonut sen sinulle; älä päättele
sitä siitä että sana kuulostaa perheenjäsenen nimeltä — viesteissä esiintyy järjestelmien,
koulujen, opettajien ja muiden ihmisten nimiä jotka muistuttavat perheenjäsenen nimeä.*

Yksin se ei riittänyt (3/4 ajoa puhtaita, ks. Oppi 29:n taulukko), mutta se poisti syyn eikä
vain oiretta, ja mittari parani jokaisella akselilla.

**Yleistyy:** agentti joka saa kirjoittaa **identiteettidataa** (aliakset, synonyymit,
entiteettilinkitykset) kirjoittaa sitä myös silloin kun sillä ei ole lähdettä — se päättelee
linkin pinnallisesta samankaltaisuudesta. Kirjoitusoikeus sellaiseen tauluun tarvitsee säännön
**mistä tieto saa tulla**, ei vain sen mitä tieto on. Ja koska väärä identiteettirivi jää
kantaan pysyvästi, tämä on kalliimpi vikatyyppi kuin väärä yksittäinen tulos.

### Oppi 33 — jos tiedolle ei ole kenttää, malli tekee siitä oman rivin

Käyttäjän päätös 2026-08-19 muutti tavoitteen: kalenteriin kerätään **kaikki mitä tapahtuu**
(myös rutiini kuten hiihto tai sisäliikunta), mutta varusteohjeet eivät saa omaa riviä vaan
menevät sen tapahtuman sisään jota ne koskevat.

Ohjeen kiristäminen ei yksin riittänyt, ja syy oli rakenteellinen: `luo_tapahtuma`n skeemassa
oli vain `otsikko`, `alku`, `loppu` ja `henkilot`. Kannassa oli `kuvaus`-sarake mutta sitä ei
tarjottu mallille. Kun ohjeelle ei ole kenttää, sen ainoa tapa säilyttää tieto on oma
tapahtumarivi — **täsmälleen vanhan botin vika** (`Hiihtovarusteet mukaan` omana rivinä, §R15).

`kuvaus` lisättiin toolin syötteeseen ja ohjeeseen. Malli alkoi heti käyttää sitä oikein:

```
luo_tapahtuma(otsikko: "Hiihto", alku: "2026-03-11",
              kuvaus: "Sää on ennustuksen mukaan suotuisa hiihdolle, hiihtovarusteet mukaan!")
```

Mitattu gold-joukolla (n=45, 3 kierrosta): **ylimääräisiä tapahtumarivejä 0** — kaikki
jäljelle jääneet määrävirheet ovat "ei luonut", ei "loi liikaa". Henkilötarkkuus nousi samalla
parhaaseen mitattuun (`oikein` 27, `vaara` **0**, `keksitty` 0).

**Yleistyy:** ennen kuin kiellät agenttia tuottamasta jotain, katso onko sillä paikka mihin
panna se tieto jonka kielto jättää kodittomaksi. Kielto ilman kenttää ei poista tietoa vaan
siirtää sen väärään rakenteeseen — ja väärä rakenne on vaikeampi huomata kuin puuttuva tieto.
Sama kuvio missä tahansa ekstraktiossa: "älä keksi kenttiä" toimii vasta kun on `notes`- tai
`raw`-kenttä johon ylijäämä mahtuu.

### Oppi 34 — poissulkusääntö vuotaa naapurisääntöihin, ja se näkyy vain koko joukolla

Kolme peräkkäistä yritystä samaan sääntöön ("mikä on tapahtuma, mikä ei"), kukin mitattuna
3 kierrosta koko gold-joukolla:

| variantti | tapahtumamäärä oikein | mitä rikkoutui |
|---|---|---|
| leveä: "tavallisen päivän sisältö ei ole tapahtuma" | 32/42 | nieli myös *makkaranpaiston* ja *kahvitilaisuuden* |
| kapea: laukaisusanat + vastasuuntainen lause | 36/39 | kohdeviesti jäi puolitiehen |
| koonta: "kaikki talteen" + `kuvaus`-kenttä | 34/39 | malli alkoi kysyä **mitä tuntematon sana tarkoittaa** |

Kolmannen variantin sivuvaikutus on opettavin: uusi kappale sai mallin kysymään *"Mitä 'vasu'
tarkoittaa?"* — eli **otsikkoa**, jonka kysyminen oli erikseen kielletty ohjeen edellisessä
kohdassa ja mitattu vihreäksi (§R61). Yksi lisätty sääntö avasi uudestaan oven jonka toinen
sääntö oli sulkenut. Yhden lauseen lisäys ("tuntematon sana ei ole syy kysyä, käytä sitä
otsikkona sellaisenaan") palautti sen ja vei samalla henkilömittarin parhaaseen tilaansa.

**Yleistyy:** promptin kohdat eivät ole itsenäisiä. Kun lisäät säännön, aja **koko** mittausjoukko
äläkä sitä tapausta jonka takia sääntö kirjoitettiin — vuoto ilmestyy naapurisääntöön, ei siihen
kohtaan jota muokkasit. Ja jos jokin kyky on kerran mitattu vihreäksi, se kuuluu regressiolistalle
jokaiseen seuraavaan promptikierrokseen.

### Oppi 35 — aikamuoto on liipaisin, "muistiin" ei ole

Gold-viesti *"Eero aloitti 16.4 kirjan lukemisen, tämä muistiin että tietää milloin lukenut
loppuun"* tuotti **0 tapahtumaa kaikilla varianteilla ja kaikilla kierroksilla**, 0,7–2,4
sekunnissa. Nopeus oli vihje: malli ei kamppaillut, se päätti heti. Perustelu luettuna:

> "Kirjan lukeminen ei ole kalenteritapahtuma, vaan **muistiinpano, jota ei voi tallentaa
> kalenterityökaluilla**."

Sama rakenne kuin Oppi 33:ssa mutta toisin päin: siellä puuttuva *kenttä* sai mallin tekemään
ylimääräisen rivin, tässä puuttuva *käsite* sai sen tekemään tyhjää. Mallin oma määritelmä
"kalenteritapahtumasta" on tuleva meno, ja päivätty merkintä jo tapahtuneesta jää sen ulkopuolelle.

Ensimmäinen korjausyritys kirjoitti säännön **pyyntömuodon** ympärille: *"kun viesti pyytää
kirjaamaan jonkin asian muistiin ('tämä muistiin', 'merkitse ylös')…"*. Se korjasi kohdeviestin
3/3 — ja rikkoi naapurin pahasti. Toinen gold-viesti sisältää *"tee muistutus edelliselle
illalle sukista"*, ja se osui samaan liipaisimeen: tapahtumamäärä räjähti (yhdellä kierroksella
**19 tapahtumaa** yhdestä viestistä), mukaan tuli 3 aikakatkaisua ja 4 ylimääräistä riviä.
Se on täsmälleen vanhan botin muistutusrivivika (§R15) palautettuna promptilla.

Korjaus oli vaihtaa liipaisin **pyyntömuodosta aikamuotoon**: sääntö koskee vain sitä mikä on
*jo tapahtunut*, ja tulevaan liittyvä muistutuspyyntö nimettiin erikseen pois (se menee
`kuvaus`-kenttään, Oppi 33). Tulos koko gold-joukolla (n=45, 3 kierrosta) oli paras mitattu
tässä projektissa:

| mittari | ennen tätä kierrosta (§R61) | nyt |
|---|---|---|
| kutsu onnistui | 45/48 | **45/45** |
| loi tapahtuman | 41/48 | **45/45** |
| tapahtumamäärä oikein | 35/42 | **39/39** |
| otsikko järkevä | 35/35 | **39/39** |
| henkilö `oikein` | 25 | **27** |
| henkilö `puuttuu` | 6 | **0** |
| henkilö `keksitty` | 0 | **0** |
| henkilö `vaara` | 2 | 3 (kaikki sama tunnettu kaksitulkintainen viesti) |

**Yleistyy:** kun kirjoitat luokittelusäännön, valitse liipaisimeksi se piirre joka **erottaa**
tapaukset, älä sitä joka on niissä molemmissa näkyvin. "Muistiin"-tyyppinen pyyntö esiintyy sekä
menneen kirjaamisessa että tulevan muistuttamisessa, joten se on väärä liipaisin; aikamuoto
erottaa ne aina. Väärä liipaisin ei näy kohdetapauksessa — se toimii siellä — vaan viestissä
jota et katsonut, ja mittarissa se näkyy räjähtävänä määränä eikä väärinä yksityiskohtina.

### Oppi 36 — pehmeä hylkäys ei pysäytä agenttia joka on jo päättänyt

Oppi 29:n toistoportti (`kirjaaKutsu`) palauttaa hylkäyksen **onnistuneena toolivastauksena**
jossa on luettava ohje "älä kutsu tätä enää". Se riitti silloin kun se mitattiin. Kun prompti
myöhemmin kasvoi kolmella uudella kappaleella, sama viesti alkoi uudestaan silmukoida — ja
auditointi näytti että **portti laukesi 258 kertaa yhden ajon aikana ja malli jatkoi silti**:

```
101 × perhe_lisaa_nimimuoto   (muoto: "Wilma", sitten keksitty "ympin")
  3 × luo_tapahtuma
```

Portti esti kirjoitukset — kantaan ei mennyt roskaa — mutta ei ajon jumia. Kirjoitussuoja ja
lopetussuoja ovat eri asioita, ja tässä oli vain edellinen.

Toinen puoli havaintoa on promptin kasvu: sama alias-kielto oli **mitattu riittäväksi** (3/4
puhdasta ajoa) ennen kuin ohjeeseen lisättiin kolme uutta kappaletta muualle. Sääntö ei
muuttunut, sen ympäriltä kasvoi tekstiä.

**Yleistyy:** promptiin mitattu korjaus ei pysy voimassa itsestään — **jokainen myöhempi lisäys
ohjeen muihin kohtiin on regressioriski jo mitatulle säännölle**, koska kilpailu mallin
huomiosta muuttuu vaikka sääntö ei.

Ensimmäinen arvaus oli että pehmeä hylkäys on ongelma ja kova hylkäys korjaisi sen. **Se
mitattiin ja se oli väärin** — ks. Oppi 37.

### Oppi 37 — mikään toolin vastaus ei pysäytä mallia joka on jo päättänyt

Sama viesti, seitsemän mekanismia, jokainen mitattu 3–4 ajoa ennen seuraavaa:

| # | mekanismi | tulos |
|---|---|---|
| 1 | toolikuvaus: "`false` on onnistuminen" | 56 identtistä kutsua |
| 2 | nimetty tila `oli-jo-tallessa` + `seuraavaksi`-ohje | identtinen toisto loppui; **malli alkoi varioida argumenttia** → 134 kutsua |
| 3 | prompti + toolikuvaus kielsivät nimimuodon keksimisen | 3/4 ajoa puhtaita, neljäs silmukoi |
| 4 | argumenttikohtainen portti, **pehmeä** hylkäys | portti laukesi **258×**, malli jatkoi |
| 5 | sama portti, **heitto** (`isError`-toolitulos) | heitto päätyi mallille **85×**, malli jatkoi |
| 6 | työkalukohtainen katto (8 kutsua / ajo, argumenteista riippumatta) | katto laukesi **150×**, malli jatkoi |
| 7 | ehto: nimimuodon saa kirjoittaa vain vastatun kysymyksen jälkeen | hylkäsi **101×**, malli jatkoi |

Mekanismit 4–7 tekivät kaikki sen mihin ne oli tarkoitettu: **kirjoitussuoja on täydellinen**,
perhetietoon ei mene enää yhtään keksittyä nimimuotoa (mekanismi 7 esti kaikki 101). Yksikään ei
saanut ajoa päättymään. Ainoa asia joka lopetti ajon oli **ajonlaajuinen aikakatkaisu +
`kahva.abort()`** (Oppi 27).

> **Korjaus 2026-08-19 (Oppi 41).** Alla oleva väite *"lopetussuojaa ei voi rakentaa toolin
> vastauksesta"* on **väärä Fluessa** ja se on nyt mitattu. Fluen toolivastaus on envelooppi
> `{ output, terminate? }`, ja `terminate: true` ei ole mallille menevä vastaus vaan ajurille
> menevä ohje. Se pysäyttää ajon varmasti. Kaikki alla luetellut seitsemän mekanismia olivat
> *vastauksia* — se on niiden yhteinen vika, ei toolikerroksen. Lue tämä oppi muodossa
> **"mikään mallille menevä vastaus ei pysäytä mallia"**, ja jatka Oppi 41:een.

**Yleistyy — kaksi eri suojaa, älä sekoita niitä:**

- **Kirjoitussuoja** estää väärän sivuvaikutuksen. Se kuuluu toolin sisään, ja siihen tooli on
  oikea paikka: ehto, portti tai heitto toimii, ja mitattavissa on "montako väärää riviä syntyi".
- **Lopetussuoja** estää ajoa jumittumasta. **Sitä ei voi rakentaa toolin vastauksesta**, koska
  vastaus — onnistunut, hylkäävä tai virhe — on mallille aina vain uusi vuoro jonka se saa
  käyttää miten haluaa. Lopetussuoja kuuluu ajon tasolle: aikaraja joka **keskeyttää** (ei vain
  lakkaa odottamasta), kutsubudjetti koko ajolle, tai työkalun poisto agentilta.

Vika oli näkymätön niin kauan kuin mittari luki vain lopputulosta: kirjoitussuojan korjaukset
näyttivät auttavan, koska kanta pysyi puhtaana. Vasta toolikutsujen aikajana kertoi että ajo
teki 101 hylättyä kutsua matkalla aikarajaan.

**Käytännön seuraus tähän projektiin:** aikaraja on ainoa toimiva lopetussuoja, joten sen arvo
on suunnittelupäätös eikä varoventtiili — ja jokaisen toolivetoisen ajon pitää olla sellainen
että aikarajaan osuminen ei hukkaa jo tehtyä työtä.

## Aikaraja mittaa konetyötä, ei ihmisen miettimisaikaa (T28, 2026-08-19)

Toolivetoisella ajolla on oltava ajonlaajuinen aikaraja (Oppi: lopetussuoja). Kun samaan ajoon
lisätään **ihmiseltä kysyminen asynkronisen kanavan yli** — selain, chat, mikä tahansa jossa
vastaus tulee eri yhteydestä kuin kysymys — sama raja alkaa mitata väärää asiaa.

Mitattu: sivun kautta ajettu viesti kaatui `agenttiajo ylitti aikarajan 180000 ms` **sekunteja
sen jälkeen kun ihminen oli vastannut**. Malli oli tehnyt työnsä oikein; raja kului odottamiseen.
CLI ei paljastanut tätä koskaan, koska stdin-vastaus tulee sekunneissa.

**Yleistyy:** aikaraja on suoja *silmukkaa* vastaan, eli se mittaa koneen tekemää työtä. Kirjaa
ihmisen odotusaika erikseen ajon tilaan ja siirrä rajaa sen verran. Vaihtoehto "nosta raja
riittävän isoksi" hukkaa suojan: ihmisen miettimisaika on rajaton, silmukka ei saa olla.

Toinen puoli samasta asiasta: **budjetit on mitoitettava kanavakohtaisesti**. Sama ajo vei
kysymyksen kanssa 18,8 s konetyötä ja ilman kysymystä ~190 s (10 vuoroa) — eli kysyminen oli
*halvempi* polku kuin arvailu. Interaktiivisen käyttöliittymän raja asetettiin mitatun luvun
mukaan, ei varmuuden vuoksi.

## Mallin loppuselostus ei ole todiste lopputuloksesta (T28, 2026-08-19)

Malli vastasi *"Lisäsin tapahtuman: … (ilman henkilöä)"* vaikka kirjoitusportti oli hylännyt
kutsun. Se ei valehdellut tahallaan — se kertoi mitä yritti.

**Yleistyy:** kun agentin työ on sivuvaikutus, käyttöliittymä ja mittari on luettava
**tilamuutoksesta**, ei mallin tekstistä. Meillä sivu näyttää siksi erikseen "luotu N, siirretty
N" kannasta luettuna, ja evalajurit vertaavat kannan tilaa ennen/jälkeen. Jos tekstiä käyttää
mittarina, jokainen promptiparannus näyttää parantavan tulosta.

## Kalenterirvin henkilötunnistus: unclear on enemmistövastaus, ja se on oikein (T24, 2026-08-19)

41 tuotua kalenteritapahtumaa (otsikko + päivä, ei lauseyhteyttä) läpi mallin, 3 ajoa
identtisiä, 817 ms/rivi. Tulos: 30 riviä sai henkilön, 11 jäi `unclear`iksi, **0 keksittyä
nimeä** perheen ulkopuolelta.

Kaksi asiaa yleistyy:

1. **Vertailukohta voi olla rakenteeltaan vinoutunut.** Vanhan järjestelmän linkitys näytti
   käyttökelpoiselta vertailujoukolta, mutta *jokaisella* sen linkittämällä rivillä nimi luki
   otsikossa — se ei koskaan päätellyt mitään. Vertailu sitä vastaan olisi mitannut
   merkkijonoosumaa ja kutsunut sitä tarkkuudeksi. Jaa mittausjoukko sen mukaan **mikä vihje
   riville oli tarjolla**, muuten et tiedä mitä mittasit.
2. **Vähemmän kontekstia ⇒ enemmän `unclear`ia, ja prompti pitää kertoa se ääneen.** Rivi
   `Kauppatilausten hakuaika` ei koske ketään erikseen. Ilman eksplisiittistä lupaa olla
   valitsematta malli valitsee jonkun (§R23: ilman erottelevaa dataa se palautti koko perheen).
   Ohje "osa riveistä ei koske ketään — nekin ovat unclear" maksaa yhden rivin promptissa ja
   estää kokonaisen vikaluokan massa-ajossa.

## T10 kierros 3 — mittausjoukon vuoto, työkalun poisto, ja muistin mittaaminen väärästä paikasta

Mitattu 2026-08-19. Mittaukset `docs/mittaukset/t10k3-b21-ennen.json`,
`t10k3-b21-ehdollinen-mount.json`, `t13-k3-ehdollinen-mount.json`, `b31-pelkka-nimi.json`,
`b31-kalenterimuisti.json`; päättely `plans/2026-08-19-t10-k3-mittausjoukko.md`.

### Oppi 38 — mittausjoukko kutistui sen datan mukana jota se mittasi

Edellinen kierros raportoi parhaan mitatun tuloksen: *kutsu onnistui 45/45*. Sitä edeltävä
lähtötaso oli 45/48. Luvut eivät ole vertailukelpoisia, koska **n muuttui**: 16 viestiä → 15.

Ajuri valitsi joukkonsa ehdolla `gold.luokka === 'yksi-tapahtuma'`. Saman päivän aikana yhden
gold-viestin luokka muutettiin `monta-tapahtumaa`ksi — ja se viesti oli **juuri se jonka jumia
sillä kierroksella korjattiin**. Se putosi joukosta hiljaa, eikä mikään kertonut siitä: sekä
osoittaja että nimittäjä pienenivät, joten suhdeluku parani.

Ajettuna erikseen nykyisellä koodilla se viesti oli yhä rikki: 3/4 ajoa aikarajaan, 63–66 kutsua
samaan tooliin, 0 tapahtumaa.

**Yleistyy:** kun mittausjoukko on **johdettu** datasta (luokka, tagi, kansio, `WHERE`-ehto),
sen koko on osa mittaustulosta ja se on raportoitava jokaisessa ajossa. Ja saman datan
muokkaaminen jota mittari suodattaa on aina mittarin muokkaamista — myös silloin kun muutos
tehdään täysin oikein perustein. Käytännön sääntö: **vaikeimmat tapaukset ankkuroidaan id:llä**,
ei ominaisuudella jota joku voi myöhemmin muuttaa. Regressiovahdin katoaminen ei näy punaisena,
se näkyy parempana lukuna.

### Oppi 39 — työkalun poistaminen on ainoa toolitason keino joka pysäyttää fiksaation

Oppi 37 kokeili seitsemää mekanismia toolin **vastauksessa** (nimetty tila, pehmeä hylkäys,
heitto, kutsukatto, ehto) ja totesi että mikään niistä ei pysäytä mallia joka on jo päättänyt.
Se nimesi kolme keinoa joita ei ollut mitattu: aikaraja, kutsubudjetti, **työkalun poisto
agentilta**.

Flue: *"Mounts may be conditional; set changes are narrated to the model. An unmounted tool
cannot be called at all."* (`reference/agent-hooks-api`, `useTool`.) Toolin oma ehto — "tämän saa
kirjoittaa vain vastatun kysymyksen jälkeen" — siirrettiin toolin sisältä sen **mounttiin**:

```ts
if (onVastattuKysymys()) useTool(perheLisaaNimimuoto);
```

Sääntö ei muuttunut, vain sen taso. Tulos samalla viestillä, 4 ajoa: aikakatkaisuja **3/4 → 0/4**,
kestot 120 s → 24–54 s. Oppimissilmukan mittari (T13, 9 ajoa) ei kärsinyt vaan parani:
tallensi 7 → 8, loi tapahtuman 8 → 9, henkilöt oikein 7 → 8.

**Se ei poista fiksaatiota, se poistaa sen ikkunan jossa fiksaatio on mahdollinen.** Kahdella
neljästä kierroksesta malli kysyi ihmiseltä, sai vastauksen, tooli ilmestyi takaisin — ja se
kutsui sitä heti 6–7 kertaa. Ajo päättyi silti, koska loppu oli jo lähellä.

**Yleistyy:** agentin työkaluvalikoima on **tilallinen suunnittelupäätös**, ei staattinen lista.
Jos työkalulla on esiehto, esiehto kuuluu mountin ehdoksi eikä (vain) toolin sisään: tooli jonka
malli näkee mutta ei saa käyttää on kutsu joka *kannattaa yrittää*, ja epäonnistuva yritys on
uusi vuoro. Sama koskee mitä tahansa "tämä on käytettävissä vasta kun…" -toolia: maksullinen
toiminto ennen vahvistusta, kirjoitus ennen lukitusta, julkaisu ennen tarkistusta.

### Oppi 40 — kysy "mikä muisti tähän vastaa" ennen kuin korjaat sen ettei mitään tallennettu

Havainto tuotannosta: malli kysyi *"Ketä neuvola koskee?"*, sai vastauksen *"Nelli"*, liitti sen
tapahtumaan — muttei tallentanut perhetietoon mitään. Se näytti oppimissilmukan reiältä.

Toistettuna mittarilla 3/3 identtinen: tallensi 0 riviä, ja toinen ajo kysyi saman kysymyksen.
Sama tapaus **ilman kalenterin tyhjennystä ajojen välissä**: toinen ajo ei kysynyt 3/3, henkilö
oikein 3/3, ei duplikaattia.

Mittausasetelma tyhjensi kalenterin tarkoituksella — ilman sitä mittari lukisi edellisen ajon
tapahtumariviä eikä perhetietoa. Se on oikea päätös sille mitä T13 mittaa (*perhetiedon*
oppiminen) ja väärä tälle tapaukselle, jossa oikea muisti **on** tapahtumarivi.

Toinen puoli: kun ihmisen vastaus on **pelkkä nimi**, yleistettävää tietoa ei synny. "Neuvola
koskee Nelliä" ei ole tosi ensi kerralla — seuraava neuvola voi olla toisen lapsen. Vastaus joka
sisältää **syyn** ("molemmat ovat päiväkodissa") on yleistettävä ja kuuluu tallentaa; vastaus
joka sisältää vain **valinnan** kuuluu siihen riviin jota se koski.

**Yleistyy kaksi asiaa:**

- **Agentilla on useampi muisti, ja mittari saa nähdä vain yhden kerrallaan** — muuten et tiedä
  kumpi vastasi. Mutta silloin *puuttuva* tulos on luettava saman rajauksen kanssa: "ei
  tallentanut" tarkoittaa "ei tallentanut siihen muistiin jota tämä mittari katsoo".
- **Ennen kuin korjaat sen ettei agentti tallentanut jotain, kysy olisiko tallennettu tieto ollut
  tosi seuraavalla kerralla.** Yleistettävä havainto kuuluu pysyvään muistiin, yksittäinen
  valinta kuuluu siihen tietueeseen jota se koski. Väärään paikkaan tallennettu valinta on
  huonompi kuin tallentamatta jättäminen: se on väärä sääntö joka soveltuu joka kerta.


### Oppi 41 — `terminate` pysäyttää ajon varmasti, ja juuri siksi se on väärä ensimmäinen keino

Oppi 37 päätyi siihen ettei toolikerros voi lopettaa ajoa. Se oli väärin: `guide/tools` kertoo
että `run` palauttaa envelooppin `{ output, terminate? }`, ja *"`terminate: true` ends the agent's
turn once the current tool batch settles, the same contract `finish`/`give_up` use."* Kaikki
seitsemän aiemmin mitattua mekanismia olivat mallille meneviä **vastauksia**; `terminate` on
kenttä jota malli ei näe.

Mitattu samalla jumiviestillä, kolme ajoa per asetelma, jumi palautettu tarkoituksella
(`docs/mittaukset/t10k3-terminate-*.json`):

| asetelma | ajo päättyi | kesto | tapahtumia |
|---|---|---|---|
| A: jumi, ei `terminate` (kontrolli) | 0/3 | 90 s (aikaraja) | 0, 0, 1 |
| C: `terminate` heti ensimmäisestä hylkäyksestä | **3/3** | **1,1–2,6 s** | **0, 0, 0** |
| D: ehdollinen mount + `terminate` vasta kun työkalu on kulutettu loppuun | **3/3** | 24–40 s | **3, 3, 3** |

Asetelma C on se joka opettaa. Se onnistui täydellisesti siinä mitä siltä pyydettiin — ajo
päättyi joka kerta, sekunnissa — ja tuotti **nolla** tapahtumaa. Aikaraja tuotti nollan 90
sekunnissa; `terminate` tuotti nollan sekunnissa. Halvempi, ei parempi.

**Yleistyy:**

- **Lopettaminen ei ole tavoite, työn valmistuminen on.** "Ajo ei jää jumiin" on mittari joka voi
  mennä vihreäksi ilman että mikään paranee. Mittaa aina lopputulos sen rinnalla — meillä
  `ok`-lippu ja tapahtumien määrä ovat eri saraketta samassa taulukossa juuri tästä syystä.
- **Kill switch kuuluu sinne missä jumi on todistettu, ei sinne missä se ensin näkyy.** Yksi
  hylätty kutsu ei ole jumi; kulutettu työkalubudjetti on. Meillä `terminate` laukeaa vain kun
  sama työkalu on kutsuttu 8 kertaa yhdessä ajossa argumenteista riippumatta — saman kutsun
  toistosta malli voi vielä toipua ja tehdä oikean työn.
- **Ehkäisy voittaa katkaisun.** Paras luku tuli siitä että työkalua **ei ollut** silloin kun se
  houkutti (ehdollinen mount, Oppi 39), ei siitä että ajo katkaistiin siististi. Katkaisu on
  varaventtiili jonka pitää olla olemassa ja jonka toivoo laukeavan harvoin.

### Oppi 42 — kehyksen dokumentaatio kannattaa lukea oireen sanalla, ei ominaisuuden nimellä

Tämän kierroksen kaksi ratkaisua — ehdollinen mount ja `terminate` — olivat kumpikin kehyksen
dokumentaatiossa koko ajan, `guide/tools`-sivulla, otsikoina. Niitä ei löydetty neljän
mittauskierroksen aikana, ja syy on haun sanavalinta: etsittiin *"miten estän mallia
tallentamasta väärää nimimuotoa"*, ja doksin otsikot ovat *"Conditional tools"* ja *"Output"*.

Sama koski omaa skilliämme: ehdollinen `useTool` oli kirjattu `kalenteri-fluetools`-skilliin
yhtenä sivulauseena — mutta **saatavuutena**, ei pysäytysmekanismina. Tieto oli tallessa siinä
muodossa jossa sitä ei haettu.

**Yleistyy:**

- **Hae dokumentaatiosta oireella** ("agentti ei lopeta", "tooli kutsutaan liikaa"), ja jos haku
  ei osu, selaa kohdesivun **otsikkolista** läpi. Kehyksen kirjoittaja nimeää asiat
  ominaisuuksina, sinä kohtaat ne oireina.
- **Kaksi tuloksetonta korjausta samalla tasolla = vaihda tasoa.** Kolmas prompti- tai
  toolivastausviritys on melkein aina huonompi käyttö ajasta kuin yksi dokumentaatiohaku.
- **Kun kirjaat opin omaan skilliin, kirjaa se sillä sanalla jolla sitä tullaan etsimään.**
  "Ehdollinen saatavuus" ei löydy kun etsitään "miten ajo saadaan loppumaan".

## T10 kierros 4 — mittari oli väärä, ja se piilotti sekä onnistumisen että virheen

Mitattu 2026-08-20, `gemma4-26b`, gold-joukon 10 monitapahtumaista tekstiviestiä, kolme ajoa
(A lähtötaso, B promptimuutos, C toisto). Data: `docs/mittaukset/t10-k4-monitapahtuma.json`,
päättely: `plans/2026-08-20-t10-k4-monitapahtuma.md`.

### Oppi 43 — kiinteä odotusarvo mittarissa mittaa mittaria, ei mallia

Evalajurissa luki `tapahtumamaara_oikein: rivit.length === 1`, vaikka mitattava joukko oli
nimenomaan **monitapahtumaiset** viestit (gold 2–6 tapahtumaa). Mittari antoi siis pisteen
alipoiminnasta ja virheen täydellisestä poiminnasta. Aiempi lähtötaso ("24/48") oli tämän
mittarin tuottama luku, ei mallin kyky. Korjattuna sama malli, sama prompti: **6/10 viestiä
oikea tapahtumamäärä ja 23/26 gold-alkuaikaa löytyi kannasta.**

Yleistettävä: kun mittari sisältää **vakion** siitä mitä oikea vastaus on (`=== 1`, `.length > 0`,
`[0]`-vertailu), se on tosi vain sille tapausluokalle jota varten se kirjoitettiin. Ensimmäinen
kysymys huonolle luvulle ei ole "mikä mallissa on vialla" vaan **"mitä tämä mittari vertaa mihin"**
— ja se kysymys on halpa: se on yksi rivi koodia luettuna. Sama koskee `[0]`-vertailua: jos
odotettuja on N ja mittari lukee vain ensimmäisen, N−1 tulosta on mittaamatta eikä puuttuminen
näy missään.

### Oppi 44 — aggregaatti voi olla vakaa vaikka yksikään tapaus ei ole

Kolme ajoa samalla joukolla: summa 6/10, 5/10, 6/10 — näyttää vakaalta. Viestikohtaisesti sama
data: id 19 tuotti 7, 6 ja 0 riviä; id 7 tuotti 4, 5 ja 2. Vakaa summa syntyi siitä että eri
viestit epäonnistuivat eri ajoilla.

Yleistettävä: **aggregaatin vakaus ei ole tapauskohtaisen vakauden todiste.** Jos päätös
("korjasiko muutos tämän tapauksen") tehdään aggregaatista, se tehdään kohinasta. Raportoi
tapauskohtainen jakauma ajojen yli, tai älä väitä korjanneesi yksittäistapausta. Tämän kierroksen
promptimuutos (nimetty jakso = yksi tapahtuma) tuotti 5/10 vs 6/10 — ero on kohinan sisällä,
joten muutos **peruttiin**: mittaamaton hyöty ei jää promptiin, koska jokainen sääntö promptissa
maksaa huomiota myöhemmille säännöille.

### Oppi 45 — vastaamaton kysymys on mittarin tulos, ei mallin

Yksi viesti tuotti kaikilla kolmella ajolla 0 tapahtumaa. Syy ei ollut mallissa: agentti kysyi
"mihin asti tämä toistuu?", ja evalin kanava on rakennettu vastaamaan **vain henkilökysymykseen**
(gold-kentästä). Vastausta ei tullut, ja prompti sanoo — oikein — että vastaamattomaan toistoon ei
luoda tapahtumaa. Mittari kirjasi tämän mallin epäonnistumiseksi.

Yleistettävä: **agentti joka saa kysyä, mittaa myös vastaajaa.** Jos testikanava osaa vastata vain
yhteen kysymystyyppiin, kaikki muut kysymykset muuttuvat hiljaisesti "ei tulosta" -riveiksi.
Luokittele vastaamattomat kysymykset omaksi lokerokseen ennen kuin luet mitään yield-lukua.

### Oppi 46 — jaksona esitetty aikataulu laajenee riveiksi, ja se on ainoa toistuva virhe

Vakaa virhe kaikilla ajoilla: viesti jossa on nimetty monipäiväinen jakso ("uintiviikko 16.–20.2.")
ja sen sisäinen päiväohjelma tuotti 7–9 tapahtumaa gold-odotuksen 3 sijaan — jokainen päivä ja
tunti omaksi rivikseen. Yksi promptisääntö ei riittänyt (ks. Oppi 44). Tämä on sama ilmiö kuin
Oppi 33 (jos tiedolle ei ole kenttää, malli tekee siitä oman rivin) — nyt käänteisenä: kun
tapahtumamallissa ei ole "jakso jolla on sisäinen ohjelma", malli purkaa jakson riveiksi.
Seuraava askel on siksi **tapahtumamallin** puolella (monipäiväinen tapahtuma jolla on
ohjelmakenttä), ei promptin — ja se on mitattava erikseen.

### Oppi 47 — vision maksaa VRAM:ia jota säädetty offload ei ole jättänyt

Kuvasyötteen kytkeminen paikalliseen llama.cpp-palvelimeen ei ole pelkkä `--mmproj`-rivi. Palvelin
oli viritetty maksimiin (eksperttilayerit GPU:lle sen verran kuin mahtuu, mitattu raja), ja
projektorin lataus kaatoi koko palvelimen `cudaMalloc failed: out of memory` -virheeseen —
`restart: always` teki siitä käynnistyssilmukan, ei yhtä virhettä. Korjaus oli
`--no-mmproj-offload`: vision-enkooderi CPU:lle, painot GPU:lle entiseen tapaan.

Yleistettävä kolmeen kohtaan: (1) **multimodaalisuus on erillinen muistivaraus**, joka kilpailee
juuri sen viimeisen offload-layerin kanssa jonka joku on aiemmin mitannut maksimiksi; (2)
enkooderin voi ajaa CPU:lla ilman että tekstipolku muuttuu — kuvan enkoodaus on kertaluontoinen
kustannus per kuva eikä per token; (3) **kytke uusi kyky aina niin että vanha polku on erikseen
todistettu ehjäksi jälkikäteen** — sama palvelin palvelee yhä tekstikutsut, ja "vision toimii"
ei ole todiste siitä että teksti toimii.

### Oppi 48 — malli lukee julisteen, mutta kirjoittaa erisnimet väärin

Ensimmäinen oikea kuvakutsu (juliste → nimi, päivä, kello, paikka) osui kaikkiin kenttiin: nimi,
`26.9.2026`, `15.30`, koko osoiterivi. Ainoa virhe oli **paikannimen kirjoitusasu** — yksi
ylimääräinen kirjain keskellä. Se on merkityksetön ihmiselle ja kohtalokas koneelle: kaikki
tunnistus joka nojaa nimen täsmäämiseen (paikkataulu, pseudonymisointi, duplikaatintunnistus)
ohittaa väärin kirjoitetun nimen hiljaa. Erisnimen kohdalla kuvasyöte ei siis ole "sama kuin
teksti, vain toisesta lähteestä": **täsmäävyys ei ole enää oletus, se on mitattava kenttä.**

### Oppi 49 — kuva voittaa OCR:n siinä mitä pitää *ymmärtää*, häviää siinä mitä pitää *kopioida*

7 julistekuvaa, 24 gold-tapahtumaa, sama prompti molemmille, 3 ajoa kumpaakin
(`docs/mittaukset/t54-kuva-vs-ocr.json`). Polku A = kuva suoraan monimodaaliselle mallille,
polku B = paikallinen OCR (tesseract, `fin`) → sama malli tekstinä. Vaiheittain, 72 gold-tapahtumaa
per polku:

| vaihe | A (kuva) | B (OCR) |
|---|---|---|
| oikea määrä tapahtumia | 19/21 kuvasta | 10/21 |
| alku (päivä) osui | 65/72 | 45/72 |
| kellonaika osui | 57/72 | 37/72 |
| otsikko osui | 54/72 | 10/72 |
| paikka osui | 29/62 | 35/45 |
| kesto per kuva (mediaani) | 17,9 s | 3,7 s (+0,4 s OCR) |

Ero ei ole tasainen vaan **jakautuu sen mukaan mitä tehtävä vaatii**. Otsikko on julisteissa
tyyliteltyä tekstiä (logo, käsiala, kaareva ladonta): OCR pudottaa sen kokonaan (10/72), malli
lukee sen kuvasta (54/72). Sama koskee taittoa: kahden sarakkeen tuntilista tuotti OCR:llä joka
ajolla 5 ylimääräistä tapahtumaa, koska sarakkeet valuivat riveiksi — kuvasta luettuna sarakkeet
pysyivät erillään. Huonoimmalla kuvalla (vino kuvakulma, teksti taustakuvan päällä) OCR tuotti
1/4 tapahtumaa joka ajolla ja kuva 4/4.

Käänteinen tulos on opettavaisin: **paikka meni useammin oikein OCR:llä.** Syy ei ole
kirjoitusvirhe vaan **granulariteetti** — kuvasta lukiessa malli tiivistää paikan siksi nimeksi
joka on julisteella isoimmalla (kaupunki), kun taas tekstistä lukiessa se kopioi paikkarivin
sellaisenaan. Kuvasyötteessä malli siis *tulkitsee* kentän, tekstisyötteessä se *poimii* sen.
Tiivistäminen on oikea käytös väärässä kentässä, ja korjaus kuuluu promptiin ("paikka on se rivi
jolla juliste kertoo missä"), ei koodiin.

Kolme yleistyvää sääntöä mille tahansa kuvasyötteelle:

1. **OCR ei ole halvempi sama asia.** Se on eri syöte, joka säilyttää merkkijonot ja hävittää
   rakenteen (taitto, korostus, tyylitelty teksti). Jos tehtävä nojaa rakenteeseen, OCR ei ole
   varamies vaan eri tulos.
2. **Nopeusero (5×) on hinta jonka voi maksaa kerran per kuva**, koska kuvia tulee kymmeniä
   päivässä eikä tuhansia sekunnissa. Latenssi ei ratkaise valintaa silloin kun tarkkuusero on
   kaksinkertainen.
3. **Hybridi on houkutus jonka mittaus perusteli mutta jota ei kannata rakentaa ensin:** OCR:n
   vahvuus (kirjaimellinen rivi) on korjattavissa promptilla polulla A, mutta A:n vahvuus
   (tyylitelty otsikko, taitto) ei ole korjattavissa OCR:llä millään promptilla. Epäsymmetria
   ratkaisee suunnan: paranna A:ta, älä liimaa B:tä siihen kiinni.

### Oppi 50 — "kysyikö kun ei tiennyt" on oma vaiheensa, ja se on molempien polkujen heikoin

Goldissa on 6 avointa kysymystä (puuttuva loppuaika, puuttuva paikka, toiston loppupäivä).
Kumpikaan polku ei kysynyt luotettavasti: A 7/12, B 6/12 niistä kuvista joissa gold odottaa
kysymystä — ja molemmat kysyivät joskus turhaan (A 4/9, B 3/9). Sama malli, sama prompti, sama
kysymyskenttä: **kysymyskäytös ei periydy syötteen tarkkuudesta.** Kuva 5 (helpoin, yksi
tapahtuma) tuotti kysymyksen joka ajolla A:lla ja ei yhtäkään B:llä, vaikka molemmat lukivat
saman puuttuvan loppuajan oikein.

Yksi asia meni kuitenkin oikein 100 %:sti molemmilla: **yksikään ajo ei keksinyt toistuvalle
sarjalle loppupäivää** (0/72), vaikka goldissa on 8 sarjaa joilla loppua ei ole. Malli jättää
kentän mieluummin pois kuin täyttää sen — eli epävarmuus *näkyy datassa* vaikka se ei aina
*muotoudu kysymykseksi*. Tästä seuraa mittausohje: älä mittaa kysymistä yhtenä bittinä
("kysyikö"), vaan erikseen (a) jäikö kenttä täyttämättä ja (b) päätyikö se kysymyslistalle.
Ensimmäinen on mallin rehellisyys, toinen on promptin muoto — ja vain jälkimmäinen on rikki.

### Oppi 51 — poisjätetty avain on näkymätön: `null` on se mitä malli osaa kysyä

Oppi 50 jätti auki mistä (b) hajoaa. T57 mittasi sen: 4 promptivarianttia × 3 ajoa, sama
7 kuvan gold, kysyminen kahtena suureena (§V43). Baseline kysyi puuttuvasta kentästä
**11/15**, voittanut variantti **15/15** — ja tapauskohtaisesti, ei aggregaattina: se osui
3/3 jokaisella kuvalla, kun baseline horjui juuri niissä kahdessa jotka olivat rikki.

Vika oli yhdessä sanamuodossa. Baseline sanoi puuttuvasta kentästä *"kirjoitetaan vain jos
juliste kertoo sen"* — ja malli teki juuri niin: **jätti avaimen kokonaan pois.** Kun sitten
pyydettiin kysymään jokaisesta tyhjäksi jääneestä kentästä, mallilla ei ollut mitään mihin
osoittaa. Poisjätetty avain ei ole tyhjä kenttä; se ei ole kenttä lainkaan. Kun sama kenttä
vaadittiin kirjoittamaan `null`:iksi, kysymys syntyi joka kerta. Sama syy selittää Oppi 50:n
mittarin: "0/72 keksittyä loppupäivää" ei ollutkaan pelkkää rehellisyyttä — kenttä puuttui.

Kaksi sudenkuoppaa matkan varrella, molemmat mitattuja eikä arvattuja:

1. **"Tyhjä kenttä on virhe" ajaa mallin hävittämään rakennetta, ei täydentämään sitä.**
   Kaksisuuntainen sääntö ("tyhjä kenttä ilman kysymystä on virhe") sai mallin pudottamaan
   koko `toistuu`-kentän ja purkamaan toistuvan sarjan yksittäisiksi kerroiksi — tyhjää ei
   enää ollut, koska kenttää ei enää ollut. Sääntö pitää muotoilla `null`:in **puolesta**
   ("`null` on oikea vastaus, se on se merkki jonka perusteella osataan kysyä"), ei sitä vastaan.
2. **Liian leveä pakko vuotaa naapurikenttiin.** "Jokainen kenttä kirjoitetaan aina" tuotti
   `toistuu: null` kertaluontoisiin tapahtumiin — toistuvuus muuttui tuntemattomaksi. `null`-pakko
   kuuluu vain kentille jotka voivat aidosti puuttua, ei kentille jotka *päätellään*.

Sivutuotteena kaksi asiaa parani ilman että niitä tavoiteltiin: turhat kysymykset **17 → 4**
ja tapahtuman sisään upotetut kysymykset **13 → 0**. Kun mallille kertoo mistä kysytään, se
lakkaa myös kysymästä mistä ei pidä. "Kysy kun et tiedä" tuottaa hälyä; "kysy jokaisesta
`null`-kentästä, älä muusta" tuottaa listan.

Kolme yleistyvää sääntöä mille tahansa rakenteista JSONia tuottavalle agentille:

1. **Epävarmuus tarvitsee osoitteen.** Jos haluat mallin *raportoivan* puutteen, puutteella on
   oltava paikka vastauksessa. Valinnainen kenttä ei ole puutteen paikka — se on puutteen
   piilopaikka. Tee siitä pakollinen ja salli `null`.
2. **Kysymyslista johdetaan vastauksesta, ei muistista.** Ohje "käy läpi mitkä kentät jäivät
   `null`:iksi" toimii, koska malli lukee oman tuotoksensa; ohje "kysy jos jokin jäi epäselväksi"
   ei toimi, koska se vetoaa muistikuvaan päättelystä.
3. **Kiellä kieltämättä.** Rajoite joka nimeää tyhjyyden virheeksi optimoidaan pois väärästä
   päästä: malli poistaa tyhjyyden, ei sen syytä. Kehystä sallittu arvo oikeaksi vastaukseksi.

Mitattu `gemma4-26b`:llä (llama.cpp, vision `--mmproj`), `docs/mittaukset/t57-kysyminen.json`.

### Oppi 52 — "toimii" ja "vastaa vanhaa" ovat eri väite: kutsukerros on oma muuttujansa

Mittausasetelma rakennettiin suoralla HTTP-kutsulla, tuotanto ajaa agenttikehyksen läpi. Kun
kuvasyöte siirrettiin kehyksen polulle, yksittäinen kutsu näytti täydelliseltä: oikea tapahtuma,
oikea kellonaika, puuttuva kenttä `null`:ina, kysymys mukana, auditrivi kannassa. Sama gold
mitattuna (3 ajoa kumpaakin, sama prompti, sama pisteytys) kertoi toista: **poimintavaiheet
putosivat 66/72 → 54/72**, ja koko ero oli yhdessä kuvassa jossa toistuva sarja muuttui
yksittäisiksi tapahtumiksi väärillä päivämäärillä.

Se mitä kehys lisää promptiin, on mitattavissa proxylla ja oli tässä ~255 tokenia: tooli jota
agentti ei mounttaa, sen rinnalla lohko joka *kieltää* kutsumasta sitä, kehyksen oma päiväysrivi
ja liitteiden kuvausblokki — sekä `developer`-rooli `system`in sijaan. Houkutus on syyttää näitä.
**Kukin niistä testattiin erikseen (3 ajoa vaikeimmalla kuvalla) eikä yksikään toistanut vikaa**,
eikä myöskään proxyn näkemästä rungosta rekonstruoitu kopio. Syy jäi auki — ja se kirjattiin
avoimeksi blokkeriksi eikä selitetty parhaalla arvauksella.

Kolme yleistyvää sääntöä mille tahansa agenttikehyksen päälle rakennetulle projektille:

1. **Kutsukerros on muuttuja, ei kuljetusputki.** Kehys kirjoittaa systempromptiin, valitsee
   viestiroolin, lisää tooleja ja kehystää liitteet. Jos mittarisi ajaa kehyksen ohi, mittaat eri
   järjestelmää kuin ajat. Aja sama gold molemmilla kerroksilla ennen kuin vaihdat.
2. **Yksi onnistunut live-kutsu ei ole vastaavuustodiste.** Se todistaa että putki on kytketty —
   arvokas asia, ja eri asia. Vastaavuus on jakauma, ja jakauman näkee vain toistamalla.
3. **Kun eliminointi ei löydä syytä, kirjaa eliminoidut.** Lista "nämä viisi eivät sitä olleet,
   näin ne testattiin" on seuraavalle kaivajalle arvokkaampi kuin uskottava selitys jota ei
   koeteltu. Väärä syy suljetaan kalliimmin kuin avoin kysymys.

Sivutuotteena kaksi kestävää sääntöä: **binääri ei mene auditointitauluun** (liite esitetään
`tiedostonimi + sha256 + koko`, muuten auditointia ei jaksa kukaan lukea), ja **invarianttia ei
löysennetä muutoksen tieltä** — kun kuvanluku rikkoi säännön "kutsukerros ei lue tiedostoja",
oikea korjaus oli siirtää koodi omaan moduuliinsa, ei väljentää testiä.

Mitattu `gemma4-26b`:llä (llama.cpp, vision `--mmproj`), `docs/mittaukset/t58-flue-vs-http.json`.

### Oppi 53 — mittaa samplaus lukittuna, tai mittaat kolikonheittoa

T58 jätti auki miksi Flue-kutsukerros häviää suoralle HTTP-kutsulle samalla promptilla. Ennen
syyn etsimistä kysyttiin onko eroa olemassa: llama-serverin `GET /props` kertoi oletusten olevan
`temperature 1.0, top_k 64, top_p 0.95, seed -1`. **Kaikki siihenastiset mittaukset oli siis ajettu
täysin samplattuina** — ja T58:n viisi eliminointia oli tehty kolmella ajolla yhtä kuvaa kohti.

Fluessa ei ole asiakaspuolen samplauskahvaa (`useModel`-optiot ovat `thinkingLevel` ja
`compaction`, muu heittää), joten ainoa paikka jossa samplauksen voi lukita **yhtäläisesti**
molemmille kerroksille on kutsun ja palvelimen väli. Proxy injektoi `temperature 0, top_k 1,
seed 42` jokaiseen runkoon. Tulos (`docs/mittaukset/t59-kutsukerros.json`):

| kerros | determ. | alku /24 | kuva 7 |
|---|---|---|---|
| http | **kyllä** (3/3 identtistä) | 19/19/19 | 2/5 joka kierros |
| flue | **ei** (3 eri tulosta) | 19/16/19 | 0/5 joka kierros |

Ero on aito ja deterministinen — mutta se olisi voinut yhtä hyvin olla kohinaa, eikä sitä tiennyt
kukaan ennen kuin samplaus lukittiin. **Kolmen ajon eliminointi täydellä samplauksella ei ole
todiste**, ja se oli tässä projektissa jo ehditty kirjata todisteeksi viisi kertaa.

Flue-polun oma epädeterminismi selvisi rungosta: liitemanifesti renderöityy muotoon
`<image id="att_dispatch_sub_01M0NA1M361QBAECR5NBCRS9S5_0" …/>`, jossa **submission-ULID on
satunnainen ja menee promptiin mukaan** — 22 kutsua tuotti 21 uniikkia id:tä. Promptin tavut
vaihtuvat joka kutsulla, joten greedy-dekoodauskaan ei toistu. Vakioidulla id:llä kierrokset
olivat identtisiä.

Kolme yleistyvää sääntöä:

1. **Lukitse samplaus ennen kuin eliminoit mitään.** Muuten "ei toistanut vikaa" tarkoittaa
   "ei toistanut vikaa niillä kolmella arvalla jotka satuin nostamaan".
2. **Kehyksen generoimat tunnisteet promptissa ovat mittausmyrkkyä.** Etsi rungosta jokainen
   kenttä joka vaihtuu ajojen välillä (id, aikaleima, istuntotunnus) ennen kuin uskot mihinkään
   ajojen väliseen eroon.
3. **Determinismi on halpaa ja se maksaa itsensä takaisin heti.** Kun ajo toistuu, yksi ajo
   riittää siihen mihin ennen tarvittiin kolme — ja kolmen ajon epävarmuus katoaa kokonaan.

Sivuhavainto joka menee intuitiota vastaan: `cache_prompt=false` **rikkoi** determinismin
(täysi uudelleenprosessointi tuotti eri tuloksen kuin välimuistista jatkaminen), eli
prompt-cache päällä on toistettavampi kuin pois.

Mitattu `gemma4-26b`:llä (llama.cpp, vision `--mmproj`), `docs/mittaukset/t59-kutsukerros.json`.

### Oppi 54 — kehyksen päiväysrivi on lokaali, ja lokaali on mitattava muuttuja

Flue liittää systempromptin loppuun rivin jota mikään dokumentaatio ei mainitse:

```js
// composeSystemPrompt(), @flue/runtime 2.0.3
pushSection(`Date: ${new Date().toLocaleDateString("en-US", {
    weekday: "short", year: "numeric", month: "short", day: "numeric"
})}`);
```

Lokaali on kirjaimellinen `"en-US"` — prosessin `LANG` ei vaikuta — eikä riville ole optiota,
env-kytkintä tai ehtoa. Se on systempromptin **viimeinen** rivi, siis lähimpänä user-viestiä.

Suomenkielisessä tehtävässä (suomenkielinen prompti, suomalaiset julisteet, `24.8. alkaen`)
tämä tarkoittaa kahta päiväyskonventiota samassa promptissa. Mitattiin erikseen — molemmissa
varianteissa **sama päivä**, ainoa ero on kirjoitusasu:

| Date-rivi | alku /24 | kuva 9 |
|---|---|---|
| `Date: Fri, Aug 21, 2026` | 16/24 | 1/4 |
| `Date: perjantai 21.8.2026` | **19/24** | **4/4** |

Ratkaiseva ei siis ollut päivän *oikeellisuus* vaan **konventio**. Suomalaisessa muodossa
flue-polku nousi http-baselinen tasolle ja kuva 9 osui täydellisesti — paremmin kuin http
(2/4) koskaan osui.

Ohje ei korvaa tavuja: variantti joka **kertoi mallille** että alla oleva englanninkielinen
`Date:`-rivi on kehyksen lisäämä ja että päiväykset luetaan suomalaisittain, tuotti 16–17/24 ja
menetti determinismin — huonommin kuin koskematon lähtötaso. Sama kuvio kuin Oppi 51:n sääntö 3
(*kiellä kieltämättä*): rajoite joka nimeää häiriön optimoidaan pois väärästä päästä.

Kaksi yleistyvää sääntöä:

1. **Kehyksen lisäämä teksti on osa promptiasi, myös se jota et kirjoittanut.** Lue runko
   proxyllä ja tarkista jokaisen rivin kieli ja muoto — ei vain sisältöä.
2. **Seinäkello jäädytetyssä systempromptissa rikkoo toistettavuuden vuorokausirajalla.**
   Rivi on `new Date()`, ja systemprompti jäädytetään initissä; sama komento eri päivänä ajaa
   eri promptilla ilman että repossa muuttui mikään. Vertaa flue-polun lukuja vain saman
   vuorokauden sisällä, tai vakioi rivi.

Mitattu `gemma4-26b`:llä, `docs/mittaukset/t59-kutsukerros.json`.

### Oppi 55 — kun konteksti tulee ihmiseltä, malli linkittää tarkasti mutta vain kysyttäessä

Kuvasyötteeseen lisättiin ihmisen **saateteksti** ("tämä on ison lapsen juttu") ja mallille
työkalu jolla se näkee perheen. Kysymys oli kaksisuuntainen: osuuko henkilö kun saate nimeää
jonkun, ja **jääkö kenttä tyhjäksi kun se ei nimeä**. Ylilinkitys on pahempi vika kuin tyhjä,
koska väärä henkilö näyttää kuittausnäkymässä oikealta.

7 kuvaa × 3 saatetyyppiä × 3 ajoa, `gemma4-26b`:

| saate | henkilö täytetty | oikein | väärin/ylimääräinen | kysyi henkilöstä |
|---|---|---|---|---|
| nimeää perheenjäsenen | 46/62 tapahtumaa | **46/46** | **0** | 0/20 kuvaa |
| nimeää tuntemattoman | 1/60 | — | 1 | **20/20 kuvaa** |
| ei saatetta | **0/66** | — | 0 | 0/20 |

Kolme yleistyvää havaintoa:

1. **Malli ei linkitä omasta aloitteestaan.** Ilman saatetta henkilökenttä jäi tyhjäksi 66/66
   eikä työkalua kutsuttu kertaakaan — vaikka työkalu oli koko ajan tarjolla ja kenttä oli
   skeemassa. Pelko ylilinkityksestä oli aiheeton, ja se olisi maksanut koodiportin jota ei
   tarvittu (§C2: portti jota ei ole mitattu tarpeelliseksi).
2. **"Älä valitse lähintä" toimii, kun sille annetaan tilalle teko.** Tuntematon nimi tuotti
   kysymyksen 20/20 kuvassa ja arvauksen 1/60 tapahtumassa. Sääntö oli muodossa *kirjoita `null`
   **ja** lisää kysymys* — pelkkä kielto ("älä arvaa") oli aiemmin tuottanut kentän
   pudottamisen kokonaan (Oppi 51, sääntö 3).
3. **Alilinkitys on hinta jonka malli maksaa varovaisuudesta.** Nimetyssä saatteessa 16/62
   tapahtumaa jäi ilman henkilöä — ei väärin, vaan tyhjänä. Se on oikea suunta erehtyä, mutta
   se tarkoittaa että kuittausnäkymän pitää sallia henkilön lisääminen käsin.

Mittausmenetelmästä yksi oppi lisää: **varianttia ei voi mitata kutsukerroksen läpi jos agentti
rakentaa promptin itse.** Ensimmäinen ajo mittasi tuotantopromptia varianttina (0/20 kenttää),
koska `--rooli` vaikutti vain suoraan HTTP-polkuun; agentti luki oman tiedostonsa. Ja kun
kysymismittari näytti heikommalta kuin T57:ssä, syy ei ollut prompti vaan kerros: sama
tuotantoprompti samalla kerroksella tuotti saman luvun (11/15 vs 10/14). **Kontrolliajo samalla
kerroksella on ainoa tapa erottaa promptin vaikutus kutsukerroksen vaikutuksesta.**

Mitattu `gemma4-26b`:llä, `docs/mittaukset/t68-henkilo.json`.

### Oppi 56 — "en saanut tästä irti" on rehellinen: malli ei keksi riviä, se lukee tai vaikenee

Kuvasyötteen kolmas näkyvä luokka on `tyhja` (*"en saanut tästä kuvasta yhtään tapahtumaa irti"*).
Riski on kaksisuuntainen: kuva josta **ei ole** saatavissa tapahtumaa ei saa tuottaa keksittyä
riviä, ja juliste josta **on** ei saa päätyä laiskaan tyhjään. 5 ei-julistekuvaa + 2 gold-julistetta,
3 ajoa, tuotantopolun läpi (`gemma4-26b`):

| suunta | tulos |
|---|---|
| keksittyjä rivejä ei-julistekuvista | **0/15 ajoa** |
| gold-juliste tuotti tapahtuman | **6/6 ajoa**, ehdotuksia 6, gold 6 |
| aidosti lukukelvoton kuva → `tyhja` | 3/3 |
| tekstitön / abstrakti kuva → `tyhja` | 6/6 |

Kolme yleistyvää havaintoa:

1. **Hallusinaatiopelko oli väärä pelko tässä vaiheessa.** Yksikään ajo ei tuottanut riviä
   kuvasta jossa ei ollut tapahtumaa. Koodiportti joka olisi vaatinut "vähintään päivämäärä
   ennen kuin rivi hyväksytään" olisi ollut portti ilmiölle jota ei mitattu olevan (§C2). Sama
   kuvio kuin Oppi 55:ssä henkilön ylilinkityksellä.
2. **Sumennus ei ole lukukelvottomuuden mitta.** Gaussin sumennus `sigma=18` näytti ihmisestä
   lukukelvottomalta, mutta malli luki julisteen sen läpi oikein 2/3 (kolmas ajo tuotti
   jäsentymättömän vastauksen). Vasta 14× alasskaalaus — jossa teksti on **tavuina poissa**
   eikä vain epätarkka — tuotti `tyhja`n 3/3. Kun testijoukkoon rakennetaan "huono kuva",
   huonous pitää todentaa mallilla eikä silmällä: odotus oli väärä, ei malli.
3. **Rajaus on eri asia kuin sumennus.** Julisteen alanurkka ilman tapahtumatietoa tuotti
   `tyhja`n 3/3 vaikka kuva oli terävä ja siinä oli tekstiä. Malli erottaa "en näe tätä" ja
   "tässä ei ole tapahtumaa" — ja jälkimmäinen on juuri se, joka ilman `tyhja`-luokkaa olisi
   valunut hiljaiseksi tyhjäksi virraksi.

Yksi jäsentymätön vastaus 21 ajosta (`ei-jasentynyt`, sumennettu kuva) — se päätyi `virhe`-
luokkaan eikä `tyhja`ksi, kuten pitääkin: harnessin vika ei saa näyttää mallin rehellisyydeltä.

Mitattu `gemma4-26b`:llä, `docs/mittaukset/t63-tyhja.json`.

### Oppi 57 — ehdoton kutsuehto saa toolin kutsutuksi, ja muistin kieltäminen saa mallin kirjoittamaan siitä

Sama juliste kuvataan kahdesti. Ratkaisu annettiin mallille: tooli joka listaa raakana
kalenterin tapahtumat ja kuittaamattomat ehdotukset, ja skeemakenttä `duplikaatti` johon malli
merkitsee mihin riviin tämä on jo kirjattu. Riski on kaksisuuntainen kuten Opeissa 55–56:
duplikaatin pitää osua, ja **eri tapahtuma ei saa kadota duplikaattina** — väärä merkintä
piilottaa rivin ihmisen näkemättä.

7 tapausta × 3 ajoa tuotantopolun läpi, muisti kylvetty ajamalla lähdekuva ensin (`gemma4-26b`):

| suure | tuotantoprompti | variantti *"muisti ei ole lähde"* |
|---|---|---|
| kutsui muistitoolin | **21/21 ajoa** | 14/14 ajoa |
| duplikaatti merkitty oikein (muistissa vastine) | **8/9 riviä** | 4/6 |
| keksittyjä duplikaatteja (muistissa ei vastinetta) | **0/36 riviä** | 3/16 |
| muistista kopioituja rivejä vastauksessa | **0** | 3 (yksi ajo: 8 riviä, gold 5) |

Neljä yleistyvää havaintoa:

1. **Ehdoton kutsuehto kutsutaan, ehdollinen ei.** Muistitooli kutsuttiin 21/21 ajossa;
   perhetoolia (Oppi 55) ei kutsuttu kertaakaan ilman saatetta. Ero ei ole toolissa vaan
   ehdossa: *"kun olet poiminut tapahtumat, katso muistista"* pätee aina, *"kun saate viittaa
   johonkuhun"* ei pädä useimmiten. Tool-katvetta ei siis korjata kuvausta kiillottamalla vaan
   kysymällä onko sen kutsuehto voimassa siinä ajossa jota mitataan.
2. **Muistin nimeäminen kielletyksi lähteeksi saa mallin kirjoittamaan siitä.** Variantti lisäsi
   yhden kappaleen: *"muisti ei ole lähde, jokainen kenttä luetaan kuvasta"*. Sillä promptilla
   yksi ajo palautti kolme riviä jotka olivat **muistilistalta** eivätkä kuvasta — ja merkitsi
   ne duplikaateiksi. Sama kuvio kuin Oppi 51:ssä (*"tyhjä kenttä on virhe"* → kentän
   pudottaminen): kielto nostaa kielletyn asian mallin työmuistiin, ja ilman tilalle annettua
   tekoa se päätyy vastaukseen. Variantti hylättiin mittauksella.
3. **Duplikaatti on yhtä helppo molemmista muistin lähteistä.** Kuittaamaton ehdotus ja
   kuitattu kalenteritapahtuma osuivat kumpikin 3/3 — yhden toolin kaksi listaa riittää, eikä
   lähteen erottelu tarvinnut omaa sääntöä promptissa.
4. **Vaikea negatiivi ei ollut vaikea.** Muistissa viisi tanssikurssia samasta salista samoina
   viikonpäivinä, kohteena viisi *eri* kurssia samasta salista: 0 väärää merkintää 15/15
   rivissä. Rakenteellinen vertailu (sama päivä + sama paikka) olisi merkinnyt niistä 7 —
   eli koodiportti olisi tehnyt juuri sen virheen jonka malli välttää.

Ainoa väärä merkintä tuli kuvasta jossa on **kahden eri julisteen paloja** (§R135): malli lukee
siitä yhden tapahtuman, ja duplikaattimerkintä seuraa sitä kumman julisteen se luki — vika on
lukemisessa, ei muistivertailussa.

Mittausmenetelmästä yksi oppi lisää: **kuvamittauksen tiedostoon ei kirjoiteta mallin tekstiä
edes pseudonymisoituna.** Ensimmäinen kirjoitus vuoti oikean tapahtuman nimen julkaisurajan yli,
koska malli kirjoitti erisnimen väärin (Oppi 48) eikä väärin kirjoitettu nimi osu karttaan —
mutta se on yhä oikea nimi. Vertailu tehdään skrubatusta tekstistä muistissa, tiedostoon menee
luokka.

Mitattu `gemma4-26b`:llä, `docs/mittaukset/t71-duplikaatti.json`.

## Oppi 58 — "älä anna X:ää" toimii, "X:ää ei tarvita" ei

**Mitattu** (2026-08-25, `gemma4-26b`, silmukka-agentti tooleineen, 3 ajoa/variantti, tuore
kannan kopio joka ajolle): monialainen viesti jossa on sekä tapahtumapäivä että määräpäivä
("kuvaus 18.9., ilmoittaudu 16.9. klo 23:59 mennessä"). Tehtävä: molemmista oma rivi.

| promptin sanamuoto | tulos |
|---|---|
| *"Kellonaikaa ei tarvita, vaikka viesti antaisi sellaisen"* | 2/3 oikein — kolmas ajo teki määräpäivästä `ajallinen`-rivin klo 23:59 |
| *"**Älä anna sille kellonaikaa** … 'klo 23:59' kirjoitetaan `kuvaus`-kenttään, ei `alku`-kenttään"* | 3/3 oikein |

Ainoa ero on se, että jälkimmäinen **kieltää teon ja nimeää sille toisen paikan**. Ensimmäinen
kertoo mitä ohje ei vaadi, ja malli lukee sen luvaksi tehdä silti — kun syötteessä on kellonaika,
se on tarjolla oleva tieto ja tarjolla oleva tieto halutaan käyttää.

**Yleistyy:** ohjeen kieltomuoto ei riitä olemaan sallivuuden puutetta. *"Ei tarvita"*, *"ei ole
pakollinen"*, *"voi jättää pois"* ovat mallille valinnaisuutta; deterministisen käytöksen saa
vain käskyllä (*älä anna*) **johon on liitetty vaihtoehtoinen kohde** (*se menee tähän toiseen
kenttään*). Pelkkä kielto ilman kohdetta jättää tiedon kodittomaksi, ja koditon tieto ohjautuu
takaisin sinne mistä se kiellettiin.

Sama kuvio kuin peritty oppi *"pieni malli ei kompensoi epätarkkaa ohjeistusta arvaamalla
oikein"*, mutta tarkemmin: **epätarkkuus ei ole vain väljyyttä sanoissa vaan sitä, että ohje
kuvailee sen mitä ei vaadita.**

## Oppi 59 — uusi sääntö mitataan sitä vastaan mitä se voisi rikkoa, ei vain sitä mitä se korjaa

Sama mittaus, samat 3 ajoa: uusi *"määräpäivä saa oman rivin"* -sääntö ajettiin heti niitä
esimerkkejä vastaan jotka roolipromptissa jo opettavat **päinvastaista** (varusteohje ja
säätieto pysyvät `kuvaus`-kentässä).

- kohdetapaus (määräpäivä → oma rivi): **3/3**
- regressio "sää suosii luistelua, luistimet ja kypärä mukaan" → 2 riviä, **0 varusteriviä**: 3/3
- regressio "kevätjuhla klo 17, juhlavaatteet päälle" → 1 rivi, ohje kuvauksessa: 3/3

Sääntö *"tee tästä oma rivi"* ja sääntö *"älä tee tästä omaa riviä"* elävät samassa promptissa
kymmenen rivin päässä toisistaan, ja ne erottaa vain päättely (*kuka tekee mitä ja milloin*).
Ilman vastakkaista mittausjoukkoa ei tiedä kumpi voitti — ja voittaja voi vaihtua promptin
seuraavalla lisäyksellä.

**Yleistyy:** jokaisella promptisäännöllä on olemassa lähin sääntö jonka se voi syödä. Mittaa se
samassa ajossa. Kohdetapauksen 3/3 yksinään ei kerro onko malli oppinut erottelun vai vain
siirtynyt tekemään aina omia rivejä.
