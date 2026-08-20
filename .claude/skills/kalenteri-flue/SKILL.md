---
name: kalenteri-flue
description: >
  Flue-kehyksen omistaja tässä repossa: pitää paikallisen asennuksen ajan tasalla ja vastaa
  "miten Fluessa tehdään X" kehyksen omista dokeista, ei muistista. Käytä kun käyttäjä sanoo
  "päivitä flue", "onko flue ajan tasalla", "miten flue tekee X", "flue docs", "onko
  esimerkkiä", tai kun jokin vika saattaa olla kehyksen mekaniikkaa (compaction, subagentit,
  usePersistentState, useModel-optiot) eikä promptin tai toolin bugi. Pari: kalenteri-fluetools
  (toolien rakentaminen) ja kalenteri-flueagents (agenttien luotettavuus) — tämä on kehys itse.
---

# kalenteri-flue

Kaksi tehtävää: pidä Flue-asennus tuoreena, ja vastaa Flue-kysymyksiin kehyksen omista dokeista.
Flue liikkuu nopeasti (2.x, tiheät julkaisut) — muistista arvattu API vanhenee.

## Tila tässä repossa

**Flue on asennettu ja se on tämän projektin ajotapa** (SPEC §C5, T0 2026-08-18).
`@flue/cli` + `@flue/runtime` **2.0.3**, asennettuna **repon juureen** — ei `flue/`-alihakemistoa,
joten kaikki `npx flue …` ajetaan juuresta. Ei `flue.config.ts`:ää. Agentit `src/agents/`,
provider `src/provider.ts`. Runtime on **node + Vite**; Bun poistettiin (§C5), joten
`bun:sqlite`-runtime-rajaa ei enää ole — kanta on `node:sqlite` `src/kanta.ts`:ssä.

**Fluea ei vältellä.** Aiempi ohje "kapeat luokittelut suoralla HTTP-kutsulla, Flue vasta kun
tarvitaan tooleja" on **kumottu 2026-08-18**. Projektin tarkoitus on selvittää miten pitkälle
`gemma4-26b` pystyy itsenäisesti ja laajentaa sen päättelyä pala palalta — Fluen omat keinot
(toolit, subagentit, state) ovat juuri ne palat. Opit kirjataan `docs/gemma-opit.md`:hen niin
että ne kelpaavat mihin tahansa Flue-projektiin (CLAUDE.md).

Kun tulos on väärä, korjausjärjestys on **prompti → toolin muoto → Fluen mekanismi → vasta
lopuksi koodiportti**. Tämän skillin rooli portaissa (VISION: autonomiaportaat A1–A7) on vastata
kysymykseen *"onko Fluessa tähän valmis mekanismi"* **ennen kuin sellainen kirjoitetaan itse** —
useimmiten on. Porras avataan Fluen mekanismilla, ei omalla kehikolla.

## Päivittäminen

1. Asennettu vs. uusin (repon juuresta):
   ```bash
   npm list @flue/cli @flue/runtime --depth=0 && npm view @flue/cli version
   ```
2. `@flue/cli` ja `@flue/runtime` julkaistaan lukkoaskelissa (sama versionumero) — **päivitä aina
   molemmat yhdessä**, ei koskaan toista yksin.
3. Jos major vaihtui, lue migraatio-opas ennen kuin oletat mitään toimivaksi:
   `npx flue docs read guide/migration`. Tiivistä käyttäjälle mikä koskee meidän agenttejamme
   ennen kuin kosket koodiin.
4. Savutesti: `npm run ping -- "ping"` (= `flue run src/agents/ping.ts --message`).

## Dokien haku

Asennettu `@flue/cli` kantaa koko dokkarisivuston, versioituna asennuksen mukaan — käytä tätä
ennen websearchia, koska se ei voi ajautua erilleen paikallisesta asennuksesta:

```bash
npx flue docs search "<aihe>"      # palauttaa JSONia: path, title, excerpt, score
npx flue docs read <polku>
```

Aja **search ensin**, älä arvaa dokin polkua muistista. Ajettavat esimerkit ovat "blueprintejä":
`npx flue add` listaa, `npx flue add <kind> <name>` hakee yhden.

Todennetut polut 2026-08-18 (näistä lähdetään, mutta tarkista silti searchilla):

| aihe | polku |
|---|---|
| hookit yleisesti | `guide/agent-hooks` |
| hookien täysi API | `reference/agent-hooks-api` |
| subagentit (`useSubagent`, `defineSubagent`) | `guide/subagents` |
| toolit (`defineTool`, `useTool`) | `guide/tools` |
| agentin API | `reference/agent-api` |
| MCP | `guide/mcp` |
| ajon rajat, sisäänrakennetut toolit | `reference/agent-behavior` |
| evalien asetelma (oma vitest-config, `init()`) | `guide/evals` |
| tapahtumavirta, `observe()`, `tool_start`/`tool` | `guide/observability`, `reference/events` |

**Lue `reference/*` eikä vain `guide/*`.** Guide kertoo miten asia tehdään, reference kertoo
**mitkä rajat ja koukut on olemassa** — ja juuri sitä listaa vasten kannattaa tarkistaa oma
keksitty mekanismi. Reference-sivut ovat pitkiä; grepataan kysymyskohtaisesti
(`npx flue docs read reference/agent-hooks-api | grep -A 20 "useAgentFinish"`).

### Mekanismit jotka meillä on jo kerran keksitty itse (2026-08-19 retro)

Nämä olivat doksissa koko ajan, ja ne löydettiin vasta mittauskierrosten jälkeen. Tarkista tästä
listasta ennen kuin kirjoitat oman:

| tarve | Fluen mekanismi | mistä |
|---|---|---|
| tooli saa olla käytettävissä vasta kun ehto täyttyy | **ehdollinen `useTool`** — agentti renderöidään uudestaan ennen jokaista mallikutsua, mountti on ohjelmalogiikkaa. *"an unmounted tool can't be called, a stronger guarantee than an instruction not to use it"* | `guide/tools#conditional-tools` |
| tooli haluaa **lopettaa ajon** | `run` palauttaa `{ output, terminate: true }` — päättää vuoron kun toolierä on settlannut, sama sopimus kuin `finish`/`give_up` | `guide/tools` (How a tool call works → Output) |
| "montako kertaa tätä toolia on kutsuttu tässä ajossa" | `useAgentFinish` → `response.toolCalls` (koko vastauksen kutsut durable recordeista) + `append` jolla mallin voi lähettää takaisin töihin; framework-katto 32 sykliä | `reference/agent-hooks-api#useagentfinish` |
| toolikutsujen aikajana debuggaukseen | `observe()` + `tool_start`/`tool`, kentät `args`, `effectiveResult`, `origin` | `guide/observability`, `reference/events` |

Jos asennettu CLI ei kata asiaa (uudempi kuin asennus, tai sivusto-only aihe), fallback WebFetch:
`https://flueframework.com/docs/<polku>/index.md` tarjoilee raakamarkdownin.

## Repokohtaiset muistiinpanot

- **Ajattelu pois — `reasoning: false` on ansa.** Se ei sammuta päättelyä vaan **estää
  sammutuskäskyn lähtemisen**: Pi lisää `chat_template_kwargs`-kentän vain kun `model.reasoning`
  on tosi (`node_modules/@earendil-works/pi-ai/dist/api/openai-completions.js:586`). Toimiva muoto
  on `src/provider.ts`:ssä: `reasoning: true` + `compat: { thinkingFormat: 'chat-template',
  chatTemplateKwargs: { enable_thinking: false } }`. Mitattu proxyllä 2026-08-18, ks.
  `docs/gemma-opit.md`. Lue `reasoning` merkityksessä *"tämä malli osaa ajatella"*, ei
  *"ajattele nyt"*.
  **Ajattelu ei silti ole kielletty** — se on mitattava muuttuja (`GEMMA_THINKING`), ja
  eskaloivassa testiloopissa (§T10) ajetaan molemmat.
- **Todista pyyntökentät proxylla, älä lue niitä koodista.** Kun epäilet ettei jokin asetus mene
  llama.cpp:lle asti, laita väliin logittava proxy ja aja `LLAMA_URL=http://127.0.0.1:8099/v1
  npx flue run …`. Tämä paljasti yllä olevan ansan kolmessa minuutissa sen jälkeen kun kaksi
  koodinlukukierrosta oli päätynyt väärään johtopäätökseen.
- **Provider omana moduulinaan** (`src/provider.ts`): `setProvider()` + `createProvider()`,
  `baseUrl` `LLAMA_URL`-envistä, `id: 'llamacpp'`, malli `gemma4-26b`. `flue run` lataa **vain**
  kohdeagenttimoduulin, ei `app.ts`:ää — siksi jokainen agentti importtaa providerin itse.
  Muista tämä myös kun dokit puhuvat asioiden rekisteröinnistä `app.ts`:ssä.
- **`flue run` ei lataa repon juuren `.env`:iä** (mitattu naapurirepossa) — env annetaan
  eksplisiittisesti komentorivillä.
- **Fluen oma keskustelukanta (`db.ts`, oletuksena in-memory SQLite) ei ole meidän
  tapahtumakantamme.** Meidän totuus on `src/kanta.ts` + `migrations/`. Älä sekoita näitä kahta
  äläkä tallenna tapahtumia Fluen kantaan.
- **Promptit `roles/*.md`:ssä** (CLAUDE.md kova sääntö) — yksi lähde, ei koskaan kopiona koodissa.
- **Älä lisää koneistoa ennen mitattua tarvetta.** Subagentit ja `usePersistentState` ovat
  olemassa ja niitä käytetään kun mittaus näyttää tarpeen — ei ennakoivasti. Naapurirepossa
  aliagentit otettiin vasta kun 15 kohdetta ei mahtunut 65 536 tokenin kontekstiin; siihen asti
  yksi agentti sarjassa toimi 1→10 kohteeseen ilman hukkaa (`docs/gemma-opit.md`).
- Ennen live-ajoa varmista Gemma: `curl -m 5 http://10.0.0.26:8080/v1/models`. Ei vastaa →
  herätä (WoL, MAC `aa:bb:cc:dd:ee:ff`) — **nukkuva isomankeli ei heitä virhettä vaan degradoi
  hiljaa**, joten ajo näyttää onnistuneen ja tulos on huonompi.

## Milloin tämä skilli kutsutaan kesken toisen työn

**Kaksi tuloksetonta mekanismia samaan oireeseen = kehyskysymys.** Kun `kalenteri-flueagents` tai
`kalenteri-fluetools` on kokeillut kaksi eri korjausta samaan oireeseen eikä mittari liikahda,
kolmas yritys ei kuulu samalle tasolle — kysy tästä skillistä *"onko Fluessa tähän mekanismi"*.
Mitattu tapaus: §B21:n jumia yritettiin **seitsemällä** toolitason mekanismilla (Oppi 37), ja
ratkaisu oli `guide/tools`in oma otsikko `#conditional-tools`. Neljä mittauskierrosta olisi
korvautunut yhdellä hakukomennolla.

**Oman globaalin tilan kirjoittaminen on toinen liipaisin.** Jos korjaus vaatii moduulitason
muuttujaa joka seuraa ajon kulkua (kutsulaskuri, lippu, "onko jo tehty"), kehyksellä on
todennäköisesti sitä varten seam — meillä `src/konteksti.ts`:n `kirjaaKutsu` on tällainen, ja
`useAgentFinish` tarjoaa saman tiedon ajon omista recordeista.

## Self-trigger

"päivitä flue", "onko flue ajan tasalla", "miten flue tekee X", "flue docs", "onko esimerkkiä",
"katso flue dokumentaatiosta", tai kysymys Flue-mekaniikasta (compaction, subagentit,
`usePersistentState`, `useModel`-optiot).
