---
name: kalenteri-db
description: >
  Kannan omistaja kalenteri-ja-huomio-appissa: SQLite-skeema, migraatiot, testi-isolaatio ja
  auditointitaulut. Käytä kun tarvitaan uusi taulu tai sarake, migraatio, "lisää kenttä X",
  "mistä tapahtumat luetaan", "miksi testi kirjoitti prod-kantaan", kannan avaus/yhteys, tai
  datan poiminta vanhasta botin kannasta fixtureiksi. Omistaa myös vastauksen "mitä pitäisi
  tehdä jos SQLite vaihdetaan" ja sen ettei mikään muu moduuli avaa kantaa itse.
---

# kalenteri-db

Kanta on tämän sovelluksen **totuus** (VISION §C2). ICS, chat ja admin ovat näkymiä. Jos jokin
tieto ei ole kannassa, sitä ei ole olemassa.

**Skeeman tehtävä tässä projektissa:** antaa Gemmalle data oikeassa muodossa. Tulkinta on mallin
työ, ei kannan — mutta malli voi tulkita vain sen minkä se saa rakenteisena. Vanha botti hävisi
juuri tässä: perhetieto oli `notes`-proosaa ja alias-taulu pakotti 1:1-mappauksen.

## Toteutus tässä repossa

- **Binding: `node:sqlite`** (`DatabaseSync`), ei `better-sqlite3`, ei `bun:sqlite`. Mitattu
  T0:ssa: node v22.23.1, toimii, heittää `ExperimentalWarning` — warning on odotettu, älä
  vaienna sitä paikkaamalla globaaleja.
- **Nimi on `src/kanta.ts`, EI `src/db.ts`.** `db.ts` on Fluen varattu entry-moduuli (Flue etsii
  sieltä `PersistenceAdapter`in, ks. `npx flue docs read guide/database`). Törmäys kaatoi
  `flue run`in virheeseen *"src/db.ts must provide a PersistenceAdapter with a connect() method"*
  2026-08-18. Fluen keskustelukanta ja meidän tapahtumakantamme ovat eri kannat.
- **Yksi avauspiste: `src/kanta.ts`.** Se ainoa moduuli joka kutsuu `new DatabaseSync(...)`.
  Kaikki muu ottaa kahvan siltä. Tämä on invariantti, ei tyylivalinta — ks. §V alla.
- **Polku `KALENTERI_DB_PATH`-envistä**, oletus `data/kalenteri.db` (repon `.gitignore`ssa on
  `data/` ja `*.db`). Vitest asettaa sen arvoon `:memory:` (`vitest.config.ts`), joten testi ei
  voi vahingossa osua prod-kantaan edes jos se unohtaa asettaa polun.
- **PRAGMAt avauksessa**: `journal_mode=WAL` (ei `:memory:`-kannalle), `foreign_keys=ON`,
  `busy_timeout`. Vieraat avaimet ovat SQLitessä oletuksena POIS — jos unohdat tämän, viittaukset
  näyttävät toimivan ja rikkoutuvat hiljaa.
- Kirjoitukset menevät `src/kanta.ts`:n tarjoamien funktioiden kautta; raakaa SQL:ää ei kirjoiteta
  kutsupaikoissa.

## Migraatiot

- `migrations/NNN-nimi.sql`, numerojärjestys, **vain lisääviä** (uusi taulu / uusi sarake /
  uusi indeksi). Vanhaa migraatiotiedostoa ei muokata jälkikäteen — se on jo ajettu jossain.
- Ajotila taulussa `schema_migrations(versio INTEGER PRIMARY KEY, ajettu_at TEXT)`. Ajuri lukee
  sen, ajaa puuttuvat nousevassa järjestyksessä, **kukin oma transaktionsa**.
- **Idempotenssi on testattu vaatimus**, ei toive: kahdesti ajettu migraatio ei saa muuttaa
  mitään eikä heittää. Testi ajaa migraation tyhjään kantaan kahdesti ja vertaa
  `sqlite_master`-tilaa.
- Migraatio ajetaan automaattisesti kannan avauksessa. Sovellus ei koskaan käynnisty vanhaa
  skeemaa vasten.

## Skeema (V1)

Suomenkieliset taulunimet ja sarakkeet — sama kieli kuin SPEC ja domain. Aikaleimat ISO-8601
tekstinä (`TEXT`), aikavyöhyke Europe/Helsinki hoidetaan esitysrajalla, ei kannassa.

| taulu | mitä | huom |
|---|---|---|
| `henkilot` | perhe: nimi, rooli (`lapsi`/`aikuinen`), synt.aika, aktiivinen | **Perhe on dataa, ei koodia** (VISION §C7). Ei kovakoodattuja lapsia lähdekoodiin |
| `henkilo_aliakset` | **vain nimimuodot**: lempinimet, taivutukset, kirjoitusvirheet | osuma = vahva ehdokas |
| `henkilo_piirteet` | päiväkoti, koulu, ryhmä, luokka, harrastus, joukkue, hoitopaikka + `lahde` (siemen/tarkennus/korjaus) | **ei globaalia uniikkiutta arvon yli.** Piirre *rajaa* ehdokasjoukkoa, ei tunnista: "päiväkoti" → {Aatos, Nelli} |
| `paikat` | neuvola, hammashoitola, päiväkoti, koulu, halli + aliakset | |
| `tapahtumat` | ajallinen / koko päivä / monipäiväinen, henkilölinkitys, otsikko, alku, loppu, paikka | ainoa kirjoituspolku kulkee koodiportin läpi (SPEC §V1) |
| `syotteet` | raaka sisääntullut teksti sellaisenaan + lähde + saapumisaika | alkuperäistä ei koskaan yliajeta normalisoidulla — evalit ja korjausmuisti tarvitsevat raakaa |
| `gemma_kutsut` | rooli, prompt, vastaus, prompt/completion-tokenit, kesto ms, yritykset, ok/fail, virhe | **jokainen** Gemma-kutsu (CLAUDE.md kova sääntö, SPEC §C8) |
| `korjaukset` | `syöte → väärä tulkinta → oikea tulkinta` + milloin | arvokkain yksittäinen datapiste (VISION). Ei saa hukkua lokiin |

Linkitys `tapahtumat` ↔ `henkilot`: oma liitostaulu, ei `henkilo_id`-saraketta tapahtumassa —
yksi tapahtuma voi koskea useaa lasta ("Aatos ja Nelli hammashoitolaan").

Jokainen tunnistuksesta syntynyt rivi kantaa viitteen syötteeseen ja Gemma-kutsuun, jotta
"miksi tämä tapahtuma on tässä" on vastattavissa kannasta ilman lokien kaivamista.

## Vanhan botin kanta (lähde, ei riippuvuus)

`10.0.0.128:/mnt/fast-storage/whatsapp-data/bot.db` (LXC 102, vanha WhatsApp-botti). Sieltä
**poimitaan** evalmateriaalia fixtureiksi (`tests/fixtures/`) — sitä ei kysellä ajon aikana eikä
mikään koodipolku saa riippua siitä. Taulut: `messages`, `events`, `persons`, `person_aliases`,
`ai_calls`, `trace_steps` — viesti → ai_call → trace_step -ketju, josta gold-luokitus johdetaan.

## Verifiointi (tämän skillin oma)

Testit `tests/db.test.ts`, ajo `npm test`. Ilman verkkoa, ilman prod-kantaa.

1. Skeema syntyy **tyhjästä**: uusi kanta → migraatiot → kaikki taulut olemassa.
2. Migraatio on **idempotentti**: sama ajo kahdesti, `sqlite_master` identtinen, ei heittoa.
3. **Isolaatio**: testin aikana kirjoitettu data ei päädy `data/kalenteri.db`:hen. Tiedostokantaa
   vaativat testit tekevät oman tmp-polkunsa ja siivoavat sen.
4. **Piirre rajaa, ei tunnista**: sama `arvo_norm` kahdella henkilöllä palauttaa molemmat. Tämä
   testi vartioi vanhan botin rakennebugia (`UNIQUE(alias)` → Nelli 0 tapahtumaa 54:stä).
5. **Vieraat avaimet purevat**: viittaus olemattomaan henkilöön heittää (todistaa että
   `foreign_keys=ON` on oikeasti päällä).
6. `grep -rl "DatabaseSync" src/` → vain `src/kanta.ts`.

## Jos backend vaihdetaan

SQLite riittää yhden perheen mittakaavassa pitkälle; vaihto tulee kyseeseen vasta jos kanta
pitää jakaa useammalle koneelle. Mitä silloin pitää hoitaa:

- **Nämä ovat SQLite-spesifisiä** ja kaipaavat vastineen: `DatabaseSync` synkroninen API (Postgres
  on async → jokainen kutsupaikka muuttuu), `AUTOINCREMENT`, `journal_mode=WAL`, `PRAGMA
  foreign_keys` (Postgresissa aina päällä), aikaleimat `TEXT`inä (`timestamptz` olisi oikea),
  `INSERT OR IGNORE` / `ON CONFLICT DO NOTHING` -murre, `sqlite_master`-kyselyt testeissä.
- **Nämä eivät muutu**: taulurakenne, migraatioiden numerointi ja idempotenssivaatimus,
  `KALENTERI_DB_PATH`-tyylinen env-isolaatio (→ `KALENTERI_DB_URL`), yksi avauspiste `src/kanta.ts`.
- Yksi avauspiste on koko syy siihen että vaihto on tehtävissä. Jos `DatabaseSync` alkaa esiintyä
  muualla, vaihdon hinta nousee moduulien määrällä — siksi §V-tarkistus yllä.

## Self-trigger

"lisää taulu", "uusi sarake", "migraatio", "kannan skeema", "mistä X luetaan kannasta",
"testi kirjoitti prod-kantaan", "poimi vanhasta kannasta", "gemma_kutsut", "korjaukset".
