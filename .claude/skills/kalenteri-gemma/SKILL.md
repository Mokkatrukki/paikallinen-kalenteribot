---
name: kalenteri-gemma
description: >-
  Promptien, evalien ja mallikyvykkyyden omistaja kalenteri-ja-huomio-appissa: roolipromptit
  `roles/*.md`, promptivarianttien mittaus, "gate vai luota" -päätös ja Gemma-kutsujen
  auditointi. Käytä kun kysytään "osaako Gemma X", "mikä prompti toimii parhaiten", "mittaa
  tämä", "kannattaako tähän koodiportti", "miksi malli vastasi väärin", "aja eval", tai kun
  jokin vaihe pitää todistaa mittauksella ennen kuin siihen luotetaan. Ei omista agenttien
  monivaiheista luotettavuutta (kalenteri-flueagents) eikä yksittäisen toolin toimivuutta
  (kalenteri-fluetools) — omistaa promptin, mittarin ja sen mitä luvut tarkoittavat.
---

# kalenteri-gemma

Tämän projektin tarkoitus on selvittää **miten pitkälle paikallinen Gemma pystyy itsenäisesti**.
Tämä skilli omistaa sen mittarin. Malli on paikallinen, joten testaaminen on ilmaista ja
rajatonta — siksi mitataan paljon ja arvaillaan vähän.

Sääntö joka kumoaa kaikki muut: **oppi ilman mittausta ei ole oppi.** "Kokeilin ja se toimi"
ei ole tulos. Yksi ajo yhdellä syötteellä ei ole tulos.

## Promptit

- Roolipromptit asuvat `roles/*.md`:ssä, **yhdessä paikassa** (SPEC §C7). Prompttia ei kirjoiteta
  koodiin, ei edes "väliaikaisesti".
- Perhe- ja esimerkkidata **injektoidaan datasta** (`{{PERHE}}`, `{{ESIMERKIT}}`), ei kirjoiteta
  prompttiin käsin. Nimi promptissa vanhenee heti kun perhe muuttuu, ja rikkoo VISION §C7:n.
- Varianttia ei valita maun perusteella. Kun promptista on kaksi mielipidettä, ne ovat kaksi
  roolitiedostoa ja mittaus ratkaisee.

## Mittarin muoto — yksi luku ei riitä

Vanhan botin "52,2 % success rate" ei kertonut mitä korjata (SPEC §R8). Siksi tulos luokitellaan
vikatyypeittäin, ja **jokainen luokka vaatii eri korjauksen**:

| luokka | mitä tapahtui | mitä se tarkoittaa |
|---|---|---|
| `oikein` | vastaus täsmää goldiin | — |
| `unclear-oikein` | malli sanoi `unclear`, gold oli `unclear` | tämä on onnistuminen, ei epäonnistuminen |
| `puuttuu` | malli sanoi `unclear`, gold nimesi henkilön | liian varovainen: promptista puuttuu lupa päätellä |
| `keksitty` | malli nimesi henkilön, gold oli `unclear` | vaarallisin: arvaa vaikka pitäisi kysyä |
| `vaara` | molemmat nimesivät, eri henkilön | tunnistus pieleen: piirre puuttuu tai prompti johtaa harhaan |
| `ei-jasentynyt` | vastauksesta ei saatu JSONia | harnessin tai muotoilun vika, EI mallin |
| `virhe` | kutsu kaatui | isomankeli nukkuu tai verkko |

`ei-jasentynyt` ei koskaan saa valua `unclear`-lokeroon. Jos tyhjä vastaus lasketaan
`unclear`iksi, mittaus näyttää parhaalta juuri silloin kun se on rikki.

`keksitty` ja `puuttuu` ovat eri vikoja vastakkaisiin suuntiin. Prompti joka poistaa `keksityn`
tuottaa helposti `puuttuvia` — siksi molemmat raportoidaan aina, ei niiden summaa.

## Miten mitataan

- **Gold-joukko on `tests/fixtures/vanhat-viestit.json`** (T2): 37 aitoa viestiä käsin
  luokiteltuna. Kuvaviestit rajataan pois kunnes vision-malli on olemassa (§B3).
- Yksi (variantti × asetus) -yhdistelmä = **yksi prosessi**. Sekä roolivariantti että
  `GEMMA_THINKING` luetaan moduulien latautuessa (provider rekisteröityy importissa), joten
  niitä ei voi vaihtaa lennossa. Sama tapa kuin tuotannossa.
- Yhdistelmät ajetaan **peräkkäin**: isomankelissa on yksi llama.cpp, ja rinnakkaiset kutsut
  pilaisivat kestomittauksen.
- Tulos talteen `docs/mittaukset/`-hakemistoon, jotta seuraava ajo vertautuu. Vertailukelvoton
  mittaus on melkein yhtä paha kuin mittaamaton oletus.
- Ajurit: `scripts/t3b-ajo.mjs` (yksi yhdistelmä) ja `scripts/t3b.mjs` (kokoaja).

## Päättely päälle vai pois

`GEMMA_THINKING=on` on ainoa tapa saada päättely päälle (SPEC §V4); oletus on pois.
Kytkin on `src/provider.ts`:n `resolveThinking()` — **yksi paikka**, jotta invariantti on
tarkistettavissa grepillä eikä hajoa kutsupaikkoihin.

Sudenkuoppa joka on jo kerran maksanut: `reasoning: false` EI sammuta päättelyä Flue-polulla.
Pi lähettää `chat_template_kwargs`-kentän vain kun `model.reasoning` on tosi, joten oikea
yhdistelmä on `reasoning: true` + `chatTemplateKwargs: { enable_thinking: <boolean> }`
(SPEC §R11). `reasoning: true` tarkoittaa "tämä malli osaa ajatella", ei "ajattele nyt".

## Gate vai luota

Kysymys tulee eteen joka kerta kun uutta vaihetta annetaan mallille. Vastaus **ei** ole
mielipide vaan mittaus, ja järjestys on kiinteä:

1. **Prompti** — tarkempi ohje, eksplisiittinen epäonnistumispolku, esimerkit.
2. **Toolin muoto** — antaako tooli datan siinä muodossa jossa päätöksen voi tehdä.
3. **Fluen mekanismi** — subagentti, `usePersistentState`, useampi vaihe.
4. **Koodiportti** — vasta kun 1–3 on mitattu riittämättömiksi.

Portti pysyy kevyenä myös silloin kun se tulee: se estää mahdottoman (viittaus osoittaa
olemassa olevaan riviin, päivä on kelvollinen) eikä arvostele mallin tulkintaa. Portti joka
päättää mallin puolesta on koodiin siirretty äly, ja se on tässä projektissa väärä suunta.

`unclear` on aina kelvollinen lopputulos (SPEC §C4, §V5). Vaihe joka ei voi olla epävarma on
väärin speksattu.

## Auditointi

Jokainen Gemma-kutsu kirjataan `gemma_kutsut`-tauluun: rooli, prompt, vastaus, tokenit, kesto,
yritykset, ok/fail (SPEC §C8, CLAUDE.md kova sääntö). "Miten hyvin Gemma osaa" on mitattava luku,
ei fiilis — ja se luku luetaan kannasta, ei lokeista.

## Verifiointi (tämän skillin oma)

1. Prompteissa ei ole perheenjäsenten nimiä: `grep -rniE "aatos|eero|nelli|sanna" roles/` → tyhjä.
2. Mittausajo on toistettavissa: sama komento tuottaa saman muotoisen JSONin
   `docs/mittaukset/`-hakemistoon.
3. Testit eivät kutsu Gemmaa ilman lupaa (`GEMMA_STUB=true`, SPEC §C6). Mittausajot ovat
   erikseen ajettavia skriptejä, eivät osa `npm test`iä.
4. `resolveThinking()` on ainoa paikka joka lukee `GEMMA_THINKING`:
   `grep -rn "GEMMA_THINKING" src/` → vain `src/provider.ts`.

## Jos malli vaihdetaan

Vaihto tulee eteen kun isomankeliin ilmestyy isompi tai uudempi malli, tai kun kuvasyöte
vaatii vision-mallin (§B3).

- **Nämä ovat `gemma4-26b`:n varassa**: `chat_template_kwargs`-tapa sammuttaa päättely (muu malli
  voi käyttää eri kenttää tai olla sammuttamaton), `input: ['text']` (ei kuvia),
  `contextWindow: 65536` — koko perhe promptiin mahtuu tämän varassa, JSON-aidan muoto (§R4),
  ja kaikki `docs/gemma-opit.md`:n luvut.
- **Nämä eivät muutu**: gold-joukko, luokittelu vikatyypeittäin, "prompti ennen koodiporttia"
  -järjestys, `unclear`in kelvollisuus, se että promptit asuvat `roles/`-hakemistossa.
- **Vaihdon jälkeen mitataan uudestaan ennen kuin mitään luvataan.** Vanhat luvut eivät siirry
  uudelle mallille, ja `docs/gemma-opit.md`:hen merkitään millä mallilla kukin luku on mitattu.

## Self-trigger

"aja eval", "mittaa gemma", "osaako gemma", "mikä prompti toimii", "gate vai luota",
"kannattaako koodiportti", "miksi malli vastasi väärin", "promptivariantti", "roles/".
