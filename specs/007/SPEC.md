# SPEC — V7: määräpäivä on oma tapahtuma (monialainen viesti)

Status: **valmis 2026-08-26** · arkistoitu · kaikki `x` paitsi T10 (kulkee seuraavaan speksiin)

## §G

Viestissä mainittu **määräpäivä johon ihmisen pitää ehtiä toimimaan** päätyy kalenteriin omana
rivinään, ei vain toisen tapahtuman kuvauksena — niin ettei ilmoittautuminen jää huomaamatta
siksi että sen ainoa jälki on 18.9. tapahtuman sisällä.

## §C

- C1 **Gemma päättää, koodi tarjoilee** (VISION §C3). Korjaus on `roles/silmukka.md`, ei
  if-lause `src/putki.ts`:ssä. Määräpäivän tunnistaminen on päättelyä ("mihin mennessä"), ei
  regexiä ("mennessä"-sana).
- C2 **Kaksisuuntainen riski.** Sääntö ei saa purkaa jo mitattua käytöstä: varusteohje
  ("luistimet mukaan"), säätieto ja "tee muistutus edelliselle illalle" pysyvät `kuvaus`-kentässä
  (`roles/silmukka.md` kohta 6, mitattu V1–V5). Väärä uusi rivi on yhtä paha kuin puuttuva.
- C3 **Mitattu, ei kokeiltu kerran.** 3 ajoa (§V39-henki), vaiheittain raportoituna: syntyikö
  rivi, oikealla päivällä, oikealle henkilölle, ja säilyikö kuvauksen sisältö.
- C4 **Aito viesti pseudonymisoidaan ennen `git add`:ia** (CLAUDE.md, omistaja
  `kalenteri-julkaisu`). Wilma-viesti sisältää opettajan nimen, kuvausfirman domainin,
  tilauskoodin ja puhelinnumeron.
- C5 **Testi-isolaatio**: mittaus ei kirjoita prod-kantaan (`KALENTERI_DB_PATH`).

## §R

| id | havainto | lähde |
|---|---|---|
| R207 | Monialainen Wilma-viesti (kouluvalokuvaus) tuotti **1 tapahtuman**: `Kouluvalokuvaus`, `koko_paiva`, 2026-09-18, henkilö Eero oikein, `kuvaus` = "Muista ilmoittautua 16.09. klo 23:59 mennessä. Ilmoittautumissivun koodi: … Linkki: …" (koodi ja domain jätetty pois, §C4). 16.9. määräpäivä **ei** saanut omaa riviä | ajo 2026-08-25, kutsu 169/170, 25 339 prompt-tokenia, 7,3–20,3 s |
| R208 | Malli toimi **ohjeen mukaan**: `roles/silmukka.md` kohta 6 sanoo eksplisiittisesti *"Tulevaan tapahtumaan liittyvä muistutuspyyntö … ei ole oma tapahtumansa — se on ohje ja menee `kuvaus`-kenttään"*. Kyse ei ole mallin virheestä vaan speksin puutteesta | `roles/silmukka.md:106-109` |
| R209 | Malli **poimi olennaisen tiivistelmän itse**: 1 786 merkin viestistä kuvaukseen jäivät määräpäivä, koodi ja linkki, ei markkinointitekstiä. Tämä on §G:n toinen puoli ja se toimii jo | R207:n `kuvaus` |
| R210 | Malli tallensi Eerolle piirteen `koulu = Havukallion koulu` (oli jo siemenessä) ja liitti tapahtuman henkilöön ilman kysymystä — piirreosuma "Havukallion yksikkö" → koulu toimi | `tapahtuma_henkilot` (testikanta) |
| R211 | Sovelluksen oma WoL oli **kuollut**: `.env`:stä puuttui `ISOMANKELI_MAC`, joten `lahetaWol()` oli no-op eikä yhteysvirhe koskaan johtanut herätykseen. Herätys onnistui vasta käsin lähetetyllä magic-paketilla | `src/gemma.ts:224`, `.env` ennen 2026-08-25 |
| R213 | **Korjaus mitattu vihreäksi**: uusi määräpäiväsääntö `roles/silmukka.md`:ssä → kohdetapaus **3/3** (kaksi riviä: 2026-09-16 `koko_paiva` *"Ilmoittautuminen koulukuvaukseen päättyy"* koodi+linkki kuvauksessa, ja 2026-09-18 `koko_paiva` *"Koulukuvaus"*), henkilö oikein 3/3, 9,4–24,0 s | 2026-08-25, scratchpad `t74-tulos-kuvaus.json` |
| R214 | **Regressio ei syntynyt** (§C2): "sää suosii luistelua, luistimet ja kypärä mukaan" → 2 riviä, 0 varusteriviä, **3/3**; "kevätjuhla klo 17, juhlavaatteet päälle" → 1 rivi, ohje kuvauksessa, **3/3** | sama ajo |
| R215 | Ensimmäinen sanamuoto *"Kellonaikaa ei tarvita"* antoi **2/3** — kolmas ajo teki määräpäivästä `ajallinen`-rivin klo 23:59. Sanamuoto *"**älä anna** sille kellonaikaa … klo 23:59 kirjoitetaan `kuvaus`-kenttään"* antoi 3/3. Ero on kiellon **kohteen nimeäminen** (Oppi 58) | sama ajo, 2 varianttia × 3 |
| R216 | Synteettisessä tapauksessa ("Muistakaa varata aika hyvissä ajoin ja ilmoittautua pian", ei omaa päivää) malli **ei keksinyt määräpäivärivi** — mutta 2/3 ajossa se ei luonut mitään lainkaan: kysyi henkilöä, ei saanut vastausta (ei-interaktiivinen ajuri) ja **hylkäsi koko tapahtuman** vaikka `roles/silmukka.md` käskee kirjata sen tyhjällä henkilölistalla | sama ajo → §B79 |
| R217 | Julkaisuportti löysi **aidon vuodon SPEC.md:stä itsestään**: §B77 kirjoitti naapuriyksikön oikean nimen auki. SPEC.md oli yhä untracked, joten se ei ehtinyt git-historiaan. Speksi on yhtä lailla julkaistavaa tekstiä kuin fixture — vuoto ei synny vain datatiedostoihin | 2026-08-26, `npm run tarkista` |
| R218 | Portti oli **punainen `.env`:stä** (§B78) ja sen oma korjausohje olisi rikkonut konfiguraation. Juuri: portti skannasi gitignoratut tiedostot. Korjaus `julkaisutarkistus.mjs` + `skrubbaa.mjs`: `git check-ignore` suodattaa, ei omaa listaa. Vihreä ei tullut vaimentamalla vaan poistamalla rajan ulkopuolinen kohde | 2026-08-26 |
| R219 | Portin koettelu istutuksella toimi: kaikki 4 uutta vartaloa (opettaja, naapuriyksikkö, domain, tilauskoodi) löytyivät istutetusta tiedostosta, ja ignoretun `.env`:n sisältö ohitettiin samalla kun sama sisältö seuratussa tiedostossa oli yhä löytö | 2026-08-26, `tests/julkaisu.test.ts` |
| R220 | Konfiguroimaton herätys ei ollut vain hiljainen vaan **hidas**: `lahetaWol()` palasi heti, mutta `odotaGemmaa()` jäi silti odottamaan koko 180 s timeoutin konetta jota kukaan ei ollut herättämässä. Jokainen yhteysvirhe maksoi kolme minuuttia tyhjää ennen uudelleenyritystä. Korjattu: ilman kohdetta ei odoteta | 2026-08-26, `src/gemma.ts` |
| R221 | **`npm run v23` on väärä koti env-tarkistukselle.** Se on §V23:n *lähdekoodi-invariantti* (jokainen catch-haara kirjaa), ja ympäristömuuttujan olemassaolo on *käyttöönoton* fakta. Yhdistettynä `npm run v23` olisi punainen jokaisella kehityskoneella jolla ei ole isomankelia — ja tarkistus joka on rutiinisti punainen opetetaan ohittamaan. Erillinen `npm run valmius`: kova ääni + exit 0 oletuksena, `--vaadi` on käyttöönoton portti | 2026-08-26 → §B81 |
| R222 | Sama vikamuoto on osunut **kahdesti**: vientijono kasvoi kuukauden ilman `GOOGLE_TARGET_CALENDAR_ID`:tä (§B36) ja WoL oli kuollut kuukauden ilman `ISOMANKELI_MAC`:ia (R211). Kummassakaan ei ollut virhettä, kaatunutta yksikköä eikä punaista testiä. Ilmiö on **hiljainen no-op**, ei WoL — siksi tarkistus on taulukko johon uusi muuttuja lisätään, ei if-lause | 2026-08-26 |
| R223 | `npm run valmius` löysi heti **oikean puutteen tältä koneelta**: `GOOGLE_TARGET_CALENDAR_ID` puuttuu, eli kalenterivienti on juuri nyt pois päältä (§B36:n vikamuoto elossa). Tarkistus maksoi itsensä ensimmäisellä ajolla | 2026-08-26 → §B82 |
| R224 | **Valmiustarkistus luki väärää tiedostoa.** Ensimmäinen versio ajoi `--env-file-if-exists=.env`, joten käyttöönottokontissa (jossa on *sekä* repon `.env` että `/etc/kalenteri/env`) se auditoi kehitysympäristön ja raportoi kalenteriviennin puuttuvaksi vaikka systemdin syöttämässä tiedostossa se oli asetettu — §B82 oli tämän tuottama väärä hälytys, ei oikea vika. Korjattu: `/etc/kalenteri/env` → `.env`, `--env <polku>` ohittaa, ja **käytetty lähde tulostetaan aina**. Väärää tiedostoa lukeva tarkistus on väärässä yhtä lailla vihreänä kuin punaisena | 2026-08-26 |
| R225 | Kotiserverin tila mitattuna: `/etc/kalenteri/env` 9 avainta, valmius `--vaadi` exit 0, `kalenteri-sivu` ja `kalenteri-ics` active + enabled, `kalenteri_synkka` 42/42 viety (0 jonossa, 0 virhettä, viimeisin 2026-08-19). Vienti ja herätys ovat molemmat oikeasti päällä, eivät vain konfiguroituja | 2026-08-26, paja |
| R212 | CLAUDE.md:n mallipalvelinosoite on **pseudonyymi** (CLAUDE.md/VISION.md); oikea `LLAMA_URL` elää `.env`:ssä. Pseudonyymiä vasten curlaaminen näyttää nukkuvalta koneelta vaikka kone on ylhäällä — sama ansa kuin §B58 | 2026-08-25 |

## §T

| id | status | skill | task |
|---|---|---|---|
| T72 | x | kalenteri-julkaisu | Kouluvalokuvausviesti fixtureksi: pseudonymisoi opettajan nimi, kuvausfirman domain, tilauskoodi ja puhelinnumero (kaikki kolmannen osapuolen tunnisteita); lisää kartta-alkiot jos puuttuvat. Lähde `scratchpad/viesti.txt` (ei repossa). Tulos `tests/fixtures/vanhat-viestit.json`-muotoinen gold-tapaus: odotus **kaksi** tapahtumaa (16.9. määräpäivä + 18.9. kuvaus), henkilö Eero, kuvauksessa koodi ja linkki. `npm run tarkista` vihreä uusista tiedostoista | **Valmis 2026-08-26**: `tests/fixtures/maarapaiva-viestit.json` (4 tapausta, 6 gold-tapahtumaa), mittaukset `docs/mittaukset/t74-maarapaiva-variantti-{a,b}.json`, uusi `scripts/vie-mittaus.mjs`, kartta-alkiot lisätty. Portti koeteltu istutuksella. Suite 510 vihreää, typecheck puhdas, `npm run tarkista` vihreä |
| T73 | x | kalenteri-gemma | `roles/silmukka.md`: sääntö joka erottaa **määräpäivän** (ihmisen on toimittava ennen päivää X: ilmoittautuminen, palautus, maksu, varaus) **varusteohjeesta ja muistutuspyynnöstä** (jotka pysyvät `kuvaus`-kentässä, C2). Määräpäivä saa oman `koko_paiva`-rivin sille päivälle jolloin aika umpeutuu, otsikko kertoo mitä on tehtävä, ja **toimintaohje (koodi, linkki) menee sen omaan kuvaukseen** — ei vain varsinaisen tapahtuman kuvaukseen. Yksi prompti, ei koodiporttia (§C1) | **Valmis 2026-08-25**: `roles/silmukka.md` kohta 6, sääntö + vastaesimerkki + rajaus ("jos määräpäivälle ei ole omaa päivää, älä keksi sellaista"). Suite 502 vihreää, typecheck puhdas |
| T74 | x | kalenteri-gemma | Mittaa T73 goldilla: 3 ajoa uudella tapauksella **ja** regressio C2:n tapauksiin (luistelu/villasukat/kevätjuhla `roles/silmukka.md`:n omista esimerkeistä + `vanhat-viestit.json`). Raportoi vaiheittain (§C3), tulos `docs/mittaukset/`, oppi `docs/gemma-opit.md`. Jos varusteohje alkaa tuottaa omia rivejä → peru yksi askel (§C1: prompti uusiksi, ei portti) | **Valmis 2026-08-25** (R213–R216, Opit 58–59): kohdetapaus 3/3, molemmat regressiot 3/3, koodiporttia ei tarvittu. Mittaustiedosto **ei ole repossa** — se sisältää kolmannen osapuolen tunnisteet ja odottaa T72:ta (§C4) |
| T75 | x | kalenteri-ajo | `.env`:n `ISOMANKELI_MAC` + `WOL_BROADCAST` (R211) käyttöönottodokumentaatioon ja `npm run v23` -tarkistukseen: puuttuva MAC on hiljainen katkos, ei virhe. Lisää tarkistus joka kertoo sen ääneen | **Valmis 2026-08-26** (R220–R222): `heratäIsomankeli()` palauttaa `{yritettiin, herasi}` ja `heratäJaKirjaa()` kirjaa varoituksen kun MAC puuttuu; uusi `npm run valmius` (`scripts/tarkista-valmius.mjs`, `--vaadi` käyttöönottoon); `docs/deploy/env.esimerkki` ja `kalenteri-ajo`-skilli päivitetty. **Poikkeama taskitekstistä:** tarkistus ei mennyt `npm run v23`:een — perustelu R221. Suite 526 vihreää, typecheck ja `npm run tarkista` puhtaat. **Jälkikorjaus R224**: tarkistus luki repon `.env`:iä käyttöönoton tiedoston sijaan |
| T10 | ~ | kalenteri-flueagents | **Jatkuu spec 001–006:sta.** Eskaloiva Gemma-testilooppi. Monialainen tekstiviesti (R207) on kierros 6 |

## §V

- V52 **∀ viesti jossa on määräpäivä ja tapahtumapäivä: molemmat päätyvät kalenteriin.** Ei
  riitä että toinen on toisen kuvauksessa — kuvaus ei muistuta, rivi muistuttaa.
- V53 **∀ varusteohje / säätieto / muistutuspyyntö: ei omaa riviä.** Koneellinen tarkistus:
  `roles/silmukka.md`:n omat esimerkit ajetaan mittauksessa mukana (T74), eivät vain lue
  promptissa.
- V54 **∀ luotu tapahtuma: kuvaus kantaa sen toimintaohjeen jota *tämä* rivi tarvitsee.**
  Määräpäivärivin kuvauksessa on koodi ja linkki; ei oleteta että ihminen avaa toisen rivin.
- V55 **∀ Gemma-kutsupolku: herätys on joko toiminnassa tai näkyvästi pois.** Puuttuva
  `ISOMANKELI_MAC` ei saa näyttää samalta kuin nukkuva kone (R211, vrt. §B58).

- V62 **∀ ympäristömuuttuja joka kytkee ominaisuuden päälle: sen puuttuminen on kuuluva, ei
  hiljainen.** Koneellinen kuluttajalista on `scripts/tarkista-valmius.mjs`:n taulukko; uusi
  muuttuja lisätään siihen samalla committilla kuin se otetaan käyttöön. Tarkistus nimeää
  **seurauksen** ("nukkuva mallipalvelin ei herää"), ei muuttujaa. Käyttöönotossa
  `npm run valmius -- --vaadi`.

## §B

| id | pvm | note |
|---|---|---|
| B74 | 2026-08-25 | **Ratkaistu 2026-08-25** (R211): `.env`:iin `ISOMANKELI_MAC` + `WOL_BROADCAST`, todennettu sovelluksen omalta polulta (`lahetaWol()` lähti). Jäljelle jää näkyvyys → T75 |
| B75 | 2026-08-25 | **Ratkaistu 2026-08-25** (R212): `wake-isomankeli`-skilliin lisätty llama.cpp-valmiustarkistus ja varoitus siitä että `10.0.0.26` on pseudonyymi. Skilli itse ei ollut rikki — WoL toimi ensimmäisellä paketilla, väärä oli valmiuden tarkistusosoite |
| B76 | 2026-08-25 | Avoin, omistaja `kalenteri-gemma`: prompti on **25 339 tokenia** yhdelle viestille (R207). Kasvu tulee kalenterilistasta ja perhetiedosta. Ei estä mitään nyt, mutta B67 mittasi jo että pitkä prompti maksaa sekä aikaa että tarkkuutta — mitattava milloin raja tulee vastaan |
| B77 | 2026-08-25 | Avoin, omistaja `kalenteri-rag`: viesti nimeää **kaksi yksikköä** (Havukallio = meidän, Tuulimäki = ei) ja pyytää huomioimaan vain oman. Malli osui oikein, mutta *"tämä osa viestistä ei koske meitä"* on oma päättelyvaiheensa jota ei ole mitattu erikseen |
| B78 | 2026-08-25 | **Ratkaistu 2026-08-26** (R218) — alkuperäinen huomio: sama juuri kuin B71/B60, mutta terävämpi: `scripts/skrubbaa.mjs --kirjoita` **kirjoittaisi `.env`:n yli** ja korvaisi `LLAMA_URL`:n, MAC:in ja broadcastin pseudonyymeillä. Se ei ole väärä hälytys vaan **konfiguraation rikkova operaatio**: pseudonymisoitu `.env` tarkoittaa ettei mikään ajo enää tavoita Gemmaa. Sekä `tarkista` että `skrubbaa` pitäisi ohittaa gitignoratut tiedostot — git ei voi julkaista niitä, joten niissä ei ole julkaisurajaa suojattavana | **Korjaus**: sekä `julkaisutarkistus.mjs` että `skrubbaa.mjs` kysyvät `git check-ignore`lta ja ohittavat ignoretut tiedostot — julkaisurajaa ei ole siellä minne git ei voi julkaista. Testi `tests/julkaisu.test.ts` varmistaa ettei ohitus vaimenna vartaloa seuratuista tiedostoista.
| B79 | 2026-08-25 | **Avoin, omistaja `kalenteri-gemma`** (R216): kun `kysy_ihmiselta` palautti `vastattiin: false`, malli hylkäsi koko tapahtuman 2/3 ajossa — `roles/silmukka.md`:n loppuohje sanoo päinvastoin (*"kirjaa tapahtuma silti tyhjällä henkilölistalla … tapahtuman menettäminen on pahempi kuin puuttuva henkilö"*). Havainto on synteettisestä tapauksesta eikä goldista, ja ajuri oli ei-interaktiivinen — mutta juuri se on tuotannon tilanne kun ihminen ei vastaa. Mitattava omana tapauksenaan |
| B80 | 2026-08-25 | **Ratkaistu 2026-08-26** (T72) — alkuperäinen huomio: mittaustulokset (`t74-tulos*.json`) jäivät scratchpadiin, koska ne sisältävät kuvausfirman domainin ja tilauskoodin. Mittaus ilman jälkeä repossa on puolikas mittaus (§C3) — T72 avaa tämän | **Korjaus**: `scripts/vie-mittaus.mjs` skrubbaa mittaustuloksen kartan läpi ja kieltäytyy kirjoittamasta jos yksikin vartalo jää jäljelle (§V33); tulokset ovat nyt `docs/mittaukset/`:ssä.
| B81 | 2026-08-26 | **Ratkaistu 2026-08-26**: `specs/008/SPEC.md` §T86 kirjoitettu uusiksi (lisää rivit `tarkista-valmius.mjs`:n taulukkoon, ei `npm run v23`:een) ja §R229 kirjattu sinne. Alkuperäinen huomio: `specs/008/SPEC.md` §T86 (VAPID-avaimet) määrää saman tarkistuksen `npm run v23`:een. R221:n perustelun mukaan se kuuluu `npm run valmius`-taulukkoon. **T86:n sanamuoto on päivitettävä ennen V8:aa**, muuten sama väärä koti rakennetaan uudestaan |
| B82 | 2026-08-26 | **Ratkaistu 2026-08-26** — väärä hälytys, ks. R224. Alkuperäinen huomio: `GOOGLE_TARGET_CALENDAR_ID` puuttuu tämän koneen `.env`:istä → kalenterivienti on pois päältä ja vientijono kasvaa hiljaa (§B36:n vikamuoto). Ei tiedetä onko tämä tarkoituksellista kehityskoneella vai unohtunut myös kotiserverin `/etc/kalenteri/env`:istä — **tarkistettava kotiserveriltä** | **Todennettu kotiserveriltä**: `/etc/kalenteri/env` sisältää kaikki 9 avainta, `npm run valmius --vaadi` exit 0, ja vientijono on tyhjä (42/42 viety, 0 virhettä, 0 jonossa). §B36:n vikamuoto ei ole päällä.
