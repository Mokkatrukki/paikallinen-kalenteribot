---
name: kalenteri-fluetools
description: >
  Rakentaa, testaa ja järjestää Flue-toolit (defineTool/useTool) paikalliselle Gemma-agentille
  tässä repossa. Käytä kun käyttäjä haluaa antaa Gemmalle uuden kyvyn — "tee flue-tooli joka…",
  "lisää Gemmalle työkalu", "anna Gemman hakea kalenterista", "anna Gemman lähettää viesti" —
  tai haluaa olemassa olevan toolin testattua tai tarkistettua että "osaako gemma käyttää sitä".
  Pari: kalenteri-flueagents omistaa monivaiheisen agenttivirran luotettavuuden, kalenteri-flue
  kehyksen dokit, tämä yhden toolin toimivuuden oikeaa rajapintaa vasten.
---

# kalenteri-fluetools

Rakentaa toolin päästä päähän ja **todistaa että se oikeasti toimii** — ei vain että se
tyyppitarkastuu, vaan että Gemma kutsuu sitä oikein ja saa oikean vastauksen. Live-mallivaiheen
skippaaminen on yleisin tapa saada "toimiva" tool joka on kuollutta painoa: valibot menee läpi,
tsc menee läpi, ja Gemma ei kutsu sitä koskaan koska kuvaus oli ympäripyöreä.

## Kuolleen toolin varoitus (mitattu naapurirepossa)

Yhdessä repossa oli **28 `defineTool`-kääreen** hakemisto jota tuotantoketju ei koskenut kertaakaan
— ketju importtasi alla olevat funktiot suoraan. `grep -rn "agents/" src/*.ts` → nolla osumaa.
Toolikerros oli olemassa eikä mikään päässyt siihen. **Tool jota yksikään agentti ei mounttaa ei ole
tool, se on funktio seremonialla.** Valmis tarkoittaa: agentti mounttasi sen ja live-ajo näyttää
mallin kutsuvan sitä (vaihe 4), ei että tiedosto on olemassa ja yksikkötesti on vihreä.

## Toolin muoto

Kaksi tiedostoa, ei koskaan yhtä:

- **`flue/src/lib/<palvelu>.ts`** — raaka klientti. Auth, fetch-käärö, rate limit, virheiden
  normalisointi. Ei mitään tietoa "tooleista" — tämä tiedosto näyttäisi samalta ilman Fluea.
- **`flue/src/tools/<palvelu>.ts`** — Flue-toolit. Ohuita käärteitä klientin ympärille,
  `defineTool` `@flue/runtime`:sta ja `valibot` skeemoihin.

Jako on olennainen koska bugit asuvat klientissä (väärä kysely, väärä otsikko, väärä bodyn muoto)
ja juuri sen mockattu yksikkötesti nappaa ilman mallia. Toolikerroksen pitää olla liian yksinkertainen
ollakseen buginen.

**Tämän repon toolit ovat useimmiten sisäisiä**, eivät ulkoisia API-klientteja: hae tapahtuma
kannasta, siirrä tapahtuma, listaa henkilöt, kysy tarkennus chatista. Sama jako pätee silti:
`src/lib/`-kerros (kanta- ja domain-operaatiot, samat joita CLI käyttää) ja sen päällä ohut
toolikäärö. **Älä koskaan kirjoita toolin sisään toista kirjoituspolkua kantaan** — SPEC.md §V1:n
mukaan tapahtumien kirjoitus kulkee yhden moduulin ja yhden koodiportin läpi. Tool kutsuu sitä.

```ts
export const someAction = defineTool({
  name: 'kalenteri_hae_tapahtumat',       // snake_case, domain-prefix — estää törmäykset
  description:
    'Mitä tekee, yhdellä-kahdella lauseella. Milloin käytetään. Mitä palauttaa. Jokainen kova ' +
    'rajoite jonka malli tarvitsee ENNEN kutsua (ei kokeilemalla löydettäväksi).',
  input: v.object({ /* valibot */ }),
  output: v.object({ /* valibot — julista aina, ei vain inputia */ }),
  async run({ data }) {
    const result = await tapahtumat.hae(data.henkiloId, data.alkaen);
    // Vastausenvelooppi, ei paljas arvo: `{ output, terminate? }`. Ks. "Tooli saa lopettaa ajon".
    return { output: result };
  },
});
```

### Yksi tool per toiminto, ei action-enumia

Kolme pientä toolia (`kalenteri_luo_tapahtuma`, `kalenteri_siirra_tapahtuma`,
`kalenteri_poista_tapahtuma`) voittaa yhden `kalenteri_toiminto`-toolin jossa on
`action`-enum. Mitattu: tool-valinta ja -järjestys **4/4 oikein** live-ajoissa kun toolit ovat
erillisiä. Pieni paikallinen malli valitsee hyvin nimetyn toolin listasta luotettavammin kuin
oikean enum-arvon argumentin sisältä. Kuvauskenttäkin on kolmeen jaettuna hyödyllisempi. Tämä on
pieni-malli-sääntö, ei Flue-sääntö.

### Kuvaus on ainoa dokumentaatio jonka malli saa

Se ei näe koodiasi, kommenttejasi eikä tätä skilliä. Jos jokin kyky puuttuu (esim. mennyttä
tapahtumaa ei voi siirtää, tai toistuvan sarjan yksittäistä esiintymää ei voi poistaa), **sano se
sen toolin kuvauksessa joka houkuttelisi mallia yrittämään** — halvempaa kuin antaa kutsun epäonnistua
ja toivoa siistiä toipumista.

### Virheet näkyvät mallille — käytä sitä

`run`-funktiosta heittäminen näkyy mallille tool-virheenä johon se voi reagoida. **Älä koskaan
niele virhettä ja palauta valeonnistumista** — niin tool tekee hiljaa ei-mitään väittäen onnistuneensa.

### Palauta raaka data, anna mallin tulkita — mutta anna KOODIN päättää

Tool joka palauttaa evidenssiä (ehdokastapahtumat kenttineen) on hyvä. Tool joka pyytää mallia
antamaan **verdiktin** ("onko tämä sama tapahtuma", "riittääkö tämä") on bugi — verdiktit menevät
koodille, myös thinking päällä (mitattu toistuvasti). Tämä on sama sääntö kuin SPEC.md §C3.

## Mounttaus

Toolit mountataan `useTool(...)`-kutsulla agentin `'use agent'`-moduulissa
(`flue/src/agents/*.ts`), ei koskaan määritellä siellä inline — importoi
`flue/src/tools/<palvelu>.ts`:stä.

### Toolin esiehto kuuluu mounttiin, ei (vain) toolin sisään

**Jos toolilla on ehto "tämän saa tehdä vasta kun…", ehto kuuluu `useTool`-kutsun eteen.**
Agentti renderöidään uudestaan ennen jokaista mallikutsua, joten mountti on ohjelmalogiikkaa;
muutos narratoidaan mallille `resources`-signaalina. `guide/tools#conditional-tools`:

> *"an unmounted tool can't be called, a stronger guarantee than an instruction not to use it"*

```ts
if (onVastattuKysymys()) useTool(perheLisaaNimimuoto);   // src/agents/silmukka.ts
```

**Miksi tämä on oma otsikkonsa eikä sivulause** (mitattu 2026-08-19, §B21): sama ehto toolin
*sisällä* hylkäsi 101 kutsua yhden ajon aikana — kirjoitussuoja oli täydellinen, mutta ajo jäi
silmukkaan ja päättyi aikarajaan 3/4 kertaa, 0 tapahtumaa kantaan. Ehto mounttina: 0/4
aikakatkaisua, 24–54 s, oikeat tapahtumat. **Tooli jonka malli näkee muttei saa käyttää on kutsu
joka kannattaa yrittää, ja epäonnistuva yritys on uusi vuoro.**

Sama koskee jokaista "vasta kun" -toolia: kirjoitus ennen lukitusta, lähetys ennen vahvistusta,
poisto ennen varmistusta.

### Tooli saa lopettaa ajon: `terminate: true`

`run` palauttaa `{ output, terminate? }`. `terminate: true` päättää mallin vuoron kun toolierä on
settlannut — sama sopimus jota `finish`/`give_up` käyttävät (`guide/tools`, How a tool call
works → Output). Tämä on **ainoa toolitason lopetuskeino**: nimetty tila, pehmeä hylkäys, heitto
ja kutsukatto ovat kaikki *vastauksia*, ja mallille vastaus on vain uusi vuoro (`docs/gemma-opit.md`
Oppi 37 — mitattu seitsemällä mekanismilla).

Käyttökohta meillä: kun toistoportti (`kirjaaKutsu`, `src/konteksti.ts`) toteaa kutsun
hyödyttömäksi toistoksi, hylkäys **ja** `terminate` on eri asia kuin pelkkä hylkäys.

## Salaisuudet ja paikallinen tila

- Tunnukset (Telegram bot token yms.) `flue/.env`:iin (gitignore) ja vastaava `.env.example`
  jokaisesta muuttujasta — ei oikeita arvoja esimerkkiin.
- Avaintiedostot saavat oman gitignore-rivin; `.env` yksin ei riitä.
- Token-cachet ja auth-tila `data/`-hakemistoon, ei käyttäjän kotihakemistoon.
- Kertaluontoinen interaktiivinen setup `scripts/`-hakemistoon, ajetaan `bun scripts/<nimi>.ts`.

## Testaus — neljä vaihetta järjestyksessä, älä skippaa viimeistä

**1. Tyyppitarkistus.** Joka muutoksen jälkeen. Ei nappaa mitään kiinnostavaa yksin, nappaa kaiken
triviaalin nopeasti.

**2. Mockatut yksikkötestit** `flue/tests/<palvelu>.test.ts`, `bun:test`. Ulkoiset kutsut mockiin
(`globalThis.fetch`), kanta `:memory:` tai `*_test.db`. Testaa kaksi kerrosta: lib-kerros
(kyselyt, virheenkäsittely, retry) ja toolit itse (kutsu `tool.run({ data, signal, log,
toolCallId })` suoraan, assertoi `result.output` ja se mitä stubille meni).
**Testi-isolaatio on kova sääntö** (SPEC.md §C6, §V3): testi ei koske prod-kantaan eikä lähetä
oikeaa viestiä.

**3. Yksi manuaalinen live-tarkistus oikeaa rajapintaa vasten**, kertakäyttöisenä
`flue/scripts/live-*.ts`. Ei osaksi committoitua suitea. Tämä on olemassa koska dokit ja
foorumivastaukset valehtelevat tai vanhenevat, ja mockatut testit todistavat vain että koodi tekee
sen mitä *sinä* oletit rajapinnan tekevän. Naapurirepon konkreettinen tapaus: dokit lupasivat että
soittolistan kappaleita voi poistaa, live-testi näytti bare 401:n — alustan rajoite jota mikään
mockattu testi ei olisi napannut.

Ennen live-tarkistusta varmista Gemma: `curl -m 5 http://10.0.0.26:8080/v1/models`. Ei vastaa →
herätä (WoL, MAC `aa:bb:cc:dd:ee:ff`) — älä retryile sokkona. Nukkuva mankeli degradoi hiljaa.

**4. Hyväksymistesti — tämä on se joka ratkaisee.**
```bash
cd flue && npx flue run src/agents/<agentti>.ts --message "<realistinen pyyntö joka vaatii toolia>"
```
Lue transcript. Varmista että Gemma **valitsi oikean toolin** (ei toista, ei ei-mitään), **antoi
järkevät argumentit** (ei teknisesti validia mutta väärää — esim. väärän tapahtuman id
hakutuloksesta), ja päätyi oikeaan lopputulokseen. Jos se valitsee väärin, terävöitä `description`
tai kiristä `input`-skeema — se on toolin bugi, ei Gemman.

Jos live-ajo tekee oikeita ulospäin näkyviä kirjoituksia (lähettää Telegram-viestin, kirjoittaa
prod-kalenteriin), **kysy käyttäjältä ensin** ja raportoi jälkeenpäin selvästi mitä jäi jäljelle.

## Pidä dokit ajan tasalla

Kun tool on rakennettu ja todistettu, päivitä `flue/AGENTS.md`: mitä kukin
`flue/src/tools/*.ts` tarjoaa ja mikä kova ulkoinen rajoite testauksessa löytyi. Kestävät
mallikäyttäytymishavainnot menevät `docs/gemma-opit.md`:iin `kalenteri-flueagents`in kautta, ei tänne.

## Self-trigger

"tee flue-tooli", "lisää Gemmalle työkalu", "anna Gemman käyttää X", "testaa tooli", "osaako gemma
käyttää sitä", tai kalenteri-pm:n §T-taski joka rakentaa Flue-toolin.
