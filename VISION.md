# Visio — kalenteri-ja-huomio-app

## §G Tavoite (yksi rivi)

Muistan tehdä lasten hoito-, koulu- ja palaveriasiat ajallaan, koska kaikki tieto valuu yhteen
paikalliseen kalenteriin ja muistuttaa itse itsestään oikeaan aikaan.

Tavoite EI ole "chatbotti" eikä "Gemma-parseri" — ne ovat keinoja. Jos jokin muu keino hoitaa
saman muistamisen paremmin, keino saa vaihtua.

## Mitä sisään, mitä ulos

**Sisään** (kaikki päätyy samaan tapahtumavirtaan):
- vapaamuotoinen teksti chatista: `"Nellillä neuvola 9.9 8.15-9.15"`
- muutos olemassa olevaan: `"nellin neuvola siirtyy 16.9 12-13"` → löydä oikea tapahtuma, siirrä
- kuva/screenshot: Wilma-viesti, päiväkodin lappu, harjoitusvuorolista
- integraatiot: Wilma (koulu), eVaka (varhaiskasvatus)
- käsin admin-sivulta

**Ulos:**
- kalenteritapahtuma (ajallinen / koko päivä / monipäiväinen / toistuva)
- muistutus klo 18 seuraavan päivän asioista: *"muista laittaa Eerolle sukset huomista hiihtoa
  varten"*, *"Eerolla viikkopelit huomenna"*
- tarkentava kysymys takaisin chattiin, kun tunnistus on epävarma (`unclear` ei ole virhe —
  se on kysymys)

## §C Kovat reunaehdot

1. **Kaikki paikallista.** Ytimenä Gemma llama.cpp:llä isomankelissa
   (`http://10.0.0.26:8080/v1`, `gemma4-26b`). Ei pilvi-LLM:ää. Ei pilvikalenteria totuutena.
2. **Kalenterin totuus on oma SQLite.** Ulos tarjotaan ICS/CalDAV-feed jonka puhelin tilaa.
   Google/Apple ovat *adaptereita*, eivät lähde. (Päätös 2026-08-18.)
3. **Gemma päättää, koodi tarjoilee datan oikeassa muodossa.** (Päätös 2026-08-18.) Malli osaa
   tehdä nämä päätökset itse — kenen tapahtuma, mikä päivä, uusi vai muutos, riittääkö tieto.
   Tehtävämme ei ole korvata sen päättelyä koodilla vaan **mahdollistaa ja parantaa sitä**: data,
   toolit, subagentit ja state oikeassa muodossa, prompti tarkkana. Ei sumeaa hakua eikä
   taivutustauluja ennen kuin mittaus näyttää ne tarpeellisiksi. Kevyt portti jää vain
   mahdottoman estoon (indeksi on listalla, päivä on kelvollinen) — se ei arvostele mallin
   tulkintaa. Epäselvä → malli kysyy ihmiseltä, ei arvaa — ja **epäonnistumispolku kirjoitetaan
   promptiin näkyväksi**, ei jätetä hiljaiseksi.
4. **Skilli per asia.** Jokainen domain on oma `kalenteri-*`-skilli joka tietää miten *meidän*
   toteutus toimii, osaa testata sen, ja osaa vaihtaa sen ("Google → Apple") koska se tietää mitä
   Googlessa piti tehdä.
5. **Pieni erä kerrallaan.** Eka putki toimimaan → helpot caset testattu → chat päälle → toimii
   silti → integraatio päälle → toimii silti. Jokainen vaihe on erikseen ajettava ja testattava.
6. **Testi-isolaatio.** Testit eivät koske prod-kantaan eivätkä lähetä oikeita viestejä.
   Gemma-kutsut stubattavissa (`GEMMA_STUB=true`).
7. **Perhe on dataa, ei koodia.** Nimet, lempinimet, päiväkoti/koulu, harrastukset → RAG-kanta
   jota voi päivittää chatista. Ei kovakoodattuja lapsia lähdekoodiin.
8. **Jokainen Gemma-kutsu auditoidaan** (prompt, vastaus, tokenit, kesto, onnistuiko) — admin-sivu
   lukee tätä taulua. "Miten hyvin Gemma osaa" on mitattava luku, ei fiilis.

## Arkkitehtuuri (tavoitetila)

```
Telegram ─┐
WhatsApp ─┼→ vastaanotto ─→ Gemma-agentti ──→ toolit: perhe, piirteet,  ─→ päätös
Wilma    ─┤   (webhook)     (teksti/kuva)     tapahtumat, tämä päivä    create/update/ask
eVaka    ─┤                       ▲                    │                      │
admin    ─┘                       └────────────────────┘                      ▼
                                                                          tapahtumakanta (SQLite)
                                                                                  │
                                              ┌───────────────────────────────────┤
                                              ▼                                   ▼
                                       ICS/CalDAV-feed                    muistutusajastin
                                       (puhelimen kalenteri)              (klo 18 huominen)
                                                                                  │
                                                                                  ▼
                                                                          chat-muistutus
```

**Herätys:** isomankeli (Gemma-kone) nukkuu. Viestin tullessa kevyt vastaanotto (kotiserverin
LXC, aina päällä) puskee viestin jonoon, herättää isomankelin WoL:lla, ajaa Gemma-vaiheen ja antaa
koneen nukahtaa takaisin. Vastaanotto ei koskaan vaadi Gemmaa ollakseen hengissä.

**Flue** on agenttikehys (`@flue/cli` + `@flue/runtime`), jolla Gemma-agentit ja toolit ajetaan.
Rakenteinen yksittäiskutsu ilman tooleja on **aloituspiste, ei kattopiste**: se on portaan A1
mitta-asetelma, ja agentti tooleineen otetaan käyttöön heti kun porras A2 avataan.

## Tunnistus ja RAG — sovelluksen ydin

Tämä on se osa jonka pitää **kehittyä ja tarkentua ajan myötä**, joten se speksataan tarkemmin kuin
muut. Vanhassa botissa henkilötieto tungettiin promptiin proosana ja rakenne pakotti yhden aliaksen
yhdelle henkilölle — Nelli jäi tunnistumatta kokonaan (0 tapahtumaa 54:stä). Vika oli datan
muodossa, ei mallin kyvyssä. Tässä sama tieto tarjoillaan **rakenteisena toolina**; päätös on
Gemman, ja se mitataan.

### Tietokannat (ei yksi möykky)

1. **Perhe & entiteetit** — henkilöt, lempinimet ja taivutusmuodot (`Nelli / Nellillä / Nellin /
   Nelli`), rooli (lapsi/aikuinen), syntymäaika, päiväkoti/koulu/luokka, harrastukset, joukkueet,
   terveydenhuollon paikat. Tämä on **pieni, käsin ja chatista päivitettävä** taulu.
2. **Paikat & toimijat** — neuvola, hammashoitola, päiväkoti, jäähalli, koulu — nimi, osoite,
   aliakset ("neuvola" = "Nellin neuvola" = "lastenneuvola Kaarina").
3. **Tapahtumamuisti** — kaikki aiemmat tapahtumat. Tämä on tärkein tunnistusapu: *"neuvola"*
   yksinään ratkeaa katsomalla kenellä on aiemmin ollut neuvola.
4. **Korjausmuisti** — jokainen kerta kun ihminen korjasi tunnistuksen chatissa, tallennetaan
   `syöte → väärä tulkinta → oikea tulkinta`. Tästä syntyy tarkentuminen. Korjaus on arvokkain
   yksittäinen datapiste sovelluksessa; se ei saa hukkua lokiin.

### Miten haku toimii (Gemma päättää, koodi tarjoilee)

```
teksti → Gemma agenttina, tooleilla:
       → tooli: perhe + piirteet raakana kannasta
       → tooli: lähitapahtumat / aiemmat samannimiset (create-vs-update-aineisto)
       → tooli: tämä päivä ja viikkonumero (kalenterifakta, ei päättelyä)
       → malli päättää: kuka, mikä päivä ja aika, create|update|unclear, perustelu 1 rivi
       → kevyt portti: viittaako valinta oikeasti olemassa olevaan riviin, onko päivä kelvollinen
       → unclear → malli muotoilee tarkentavan kysymyksen (ei hiljaista arvausta)
```

Koodi ei esipäätä mallin puolesta. Normalisointi, ehdokkaiden karsinta ja järjestyksen
päättäminen ovat työtä jota **siirretään mallille porras portaalta** (ks. autonomiaportaat) —
koodin jäljelle jäävä osa on datan tarjoilu ja mahdottoman esto. Kun tulos on väärä, korjataan
prompti tai toolin muoto ensin; koodiportti on viimeinen keino, ei ensimmäinen.

### Päättely jota tarvitaan (ei vain nimen tunnistus)

- *"neuvola"* → kenen? → tapahtumamuisti + ikä (neuvola koskee alle kouluikäistä).
- *"viikkopelit"* → kenen harrastus? → harrastustaulu.
- *"muista sukset huomista hiihtoa varten"* → tapahtumaan liittyvä **varuste-/valmistelusääntö**,
  ei oma tapahtuma. Nämä säännöt ovat omaa dataansa (tapahtumatyyppi → mitä mukaan).
- *"siirtyy 16.9 12-13"* → update-polku: mikä tapahtuma, ja mitä jos ehdokkaita on monta.

### Mitattavuus

Jokainen tunnistus kirjaa: ehdokasjoukko, Gemman valinta, portin verdikti, lopputulos,
korjattiinko myöhemmin. Onnistumisprosentti lasketaan **vaiheittain** (normalisointi / henkilö /
create-vs-update), ei yhtenä lukuna — 52 % ei kerro mitä korjata.

## Autonomiaportaat — mitä Gemma saa hoitaa

Rinnakkainen akseli V-vaiheiden kanssa. V-vaiheet kertovat *mitä sovellus osaa*, portaat
kertovat *kuinka paljon siitä on mallin vastuulla*. Porras avataan vasta kun edellinen on
mitattu, ja jokainen porras kirjaa oppinsa `docs/gemma-opit.md`:hen.

| porras | mitä koodi teki ennen | mitä Gemma saa hoitaa |
|---|---|---|
| A1 | kaikki | yksi rakenteinen kutsu: valitse henkilö listasta, palauta kentät tai `unclear` |
| A2 | koodi haki datan valmiiksi | **toolit**: Gemma hakee itse perheen, piirteet ja lähitapahtumat kannasta |
| A3 | koodi päätti järjestyksen | **monivaiheinen ketju**: hae → tulkitse → tarkista → kirjoita, mallin valitsemassa järjestyksessä |
| A4 | koodi normalisoi päivät ja ajat | **ajan päättely** mallille: "ensi torstai", viikkonumerot, vuodeton päiväys (R5 sanoo tämän hajoavan nyt — porras avataan vasta kun prompti on yritetty) |
| A5 | koodi erotti create/update | **muutospolku**: löydä oikea olemassa oleva tapahtuma monen ehdokkaan joukosta, päätä siirto vs. uusi |
| A6 | — | **konteksti yli ajon**: `usePersistentState`, monivaiheinen keskustelu, tarkennuskysymys ja vastaus samassa säikeessä |
| A7 | — | **aliagentit**: monta viestiä tai monta tapahtumaa rinnakkain omissa konteksteissaan |

Sääntö: hajonnut porras **perutaan yhdellä askeleella**, ei hylätä koko suuntaa. Ja hajoamisen
korjausjärjestys on aina prompti → toolin muoto → Fluen mekanismi → vasta lopuksi koodiportti.

## Vaiheet (rakennusjärjestys)

- **V1 — Eka putki.** SQLite-skeema (tapahtumat, henkilöt, viestit, gemma-kutsut). CLI:
  `teksti sisään → tapahtuma kantaan`. Gemma parsii yhden tapahtuman. ICS-feed ulos.
  **Silmukka sulkeutuu:** epävarmana malli kysyy ihmiseltä ja tallentaa vastauksen perhetietoon
  itse (porras A6), joten samaa ei kysytä kahdesti. Kysymyskanava on V1:ssä CLI, V4:ssä Telegram —
  sama toolirajapinta, eri adapteri.
- **V2 — Helpot casetit todistettu.** Testijoukko oikeita lauseita + odotettu tulos, ajettavissa
  yhdellä komennolla. Onnistumisprosentti mitattu luku.
- **V3 — Muistutukset.** Klo 18 huomisen yhteenveto + "muista ottaa mukaan" -päättely.
- **V4 — Chat.** Telegram sisään/ulos: kuvat, tarkentavat kysymykset, muutokset olemassa oleviin.
- **V5 — Admin.** Onnistumiset, virheet, tokenit, Gemma-kutsun koko jälki, käsin korjaus.
- **V6 — Integraatiot.** Wilma, eVaka.
- **V7 — Herätysketju.** WoL + nukahdus, jotta isomankeli ei pyöri turhaan.

Vaiheen valmistuminen = edellisten vaiheiden testit yhä vihreitä.

## Skilliperhe (`kalenteri-*`)

| Skilli | Omistaa |
|---|---|
| `kalenteri-pm` ✅ | SPEC.md, looppi, taskien reititys, retro. **Ihmisen ainoa sisäänkäynti.** |
| `kalenteri-kalenteri` | Tapahtumamalli, ICS/CalDAV-feed, toistot, koko päivän tapahtumat, backend-vaihto |
| `kalenteri-muistutus` | Muistutussäännöt, klo 18 -ajo, "ota mukaan" -päättely, testaus |
| `kalenteri-chat` | Telegram/WhatsApp: viestit, kuvat, tarkentavat kysymykset, sessiotila |
| `kalenteri-rag` ✅ | Henkilöt, lempinimet, koulut/päiväkodit, ehdokkaiden esilaskenta |
| `kalenteri-db` ✅ | Skeema, migraatiot, auditointitaulut |
| `kalenteri-flue` ✅ | Flue-kehys: päivitys, docs-haku, provider-asetus, runtime-raja |
| `kalenteri-flueagents` ✅ | Agenttien luotettavuus, eskaloiva testilooppi, `docs/gemma-opit.md` |
| `kalenteri-fluetools` ✅ | Toolien rakentaminen ja testaus (4 vaihetta, hyväksymistesti pakollinen) |
| `kalenteri-gemma` ✅ | Promptit, evalit, "gate vai luota" -päätös, Gemma-kyvykkyyskartta |
| `kalenteri-admin` ✅ | Admin-UI ja mittarit |
| `kalenteri-ajo` ✅ | systemd-yksiköt, portit, env repon ulkopuolella, 24/7-ajo |
| `kalenteri-parsinta` ✅ | Ajan ja tekstin deterministinen normalisointi (suunniteltu poistettavaksi, A4) |
| `kalenteri-julkaisu` ✅ | Julkaisuraja: pseudonyymikartta, skanneri, mikä on julkista |
| `kalenteri-integraatiot` | Wilma, eVaka |

✅ = olemassa. Muut luodaan **vasta kun ensimmäinen taski niitä tarvitsee** — ei tyhjiä kuoria etukäteen.

## Mitä vanhasta WhatsApp-botista otetaan

Ks. `docs/vanha-botti.md`. Vanha botti on **ideapankki, ei referenssitoteutus** — sen rakenteissa
ja tavoissa on ongelmia, joten featuret otetaan suolan kanssa ja toteutetaan itsenäisesti fiksummin.
Otetaan *mitä se yritti tehdä* (monitapahtumaparsinta, viikkonumerot, create-vs-update, putken
näyttävä admin, kuvasyöte) ja jätetään *miten se sen teki* (pilvi-Gemini, ngrok + Meta-API, Google
Calendar totuutena, henkilökonteksti promptiin ruiskutettuna, 20 ristiriitaista .md-tiedostoa).
Vanhan kannan viestit ja testitapaukset kannattaa poimia talteen evaljoukoksi ennen kuopan
lapiointia.
