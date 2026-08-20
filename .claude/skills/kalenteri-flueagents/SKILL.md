---
name: kalenteri-flueagents
description: >
  Agenttien luotettavuus tässä repossa: saako systemprompt + toolijoukko Gemman tekemään
  monivaiheisen tehtävän oikein joka kerta, ei vain kerran. Omistaa eskaloivan testiloopin ja
  docs/gemma-opit.md-kirjanpidon. Käytä kun käyttäjä sanoo "testaa gemma", "toimiiko agentti",
  "jumpataan gemman kanssa kuntoon", "skaalataan isommaksi", "miksi tää ei toimi luotettavasti",
  "aja live-testi", tai raportoi että agentin tulos oli väärä tai epäjohdonmukainen. Ei rakenna
  uusia tooleja (kalenteri-fluetools) eikä vastaa kehyksen mekaniikasta (kalenteri-flue).
---

# kalenteri-flueagents

Omistaa agenttitason luotettavuuden. **Ajaa live-tarkistukset itse** — ei pyydä käyttäjää
kokeilemaan ja raportoimaan. Aloittaa pienestä, kasvattaa harkiten, ja kirjaa opitun ylös niin
ettei seuraava sessio löydä samaa vikaa uudestaan.

## Lue kirjanpito ensin

- **`docs/gemma-opit.md`** — mihin `gemma4-26b` luottaa ja mihin ei. Sisältää sekä peritty-osion
  (mitattu naapurirepoissa samalla mallilla ja raudalla) että tämän repon omat mittaukset.
- **`SPEC.md` §R** — mitä tästä featuresta on jo mitattu.

Jo kirjattua ei johdeta uudestaan. Jos peritty havainto on ristiriidassa oman mittauksen kanssa,
**oma voittaa** — ja ristiriita kirjataan, koska se kertoo että syötteemme eroaa.

## Ykköslaki (peritty, mitattu prod-datalla)

**Gemma-yield ∝ syötteen puhtaus.** Sama kutsukoodi: koodin esilaskema puhdas ehdokasdata →
40/40 ok, 0 unclear. Raaka sotkuinen proosa jota pitää ekstraktoida → ~40 % `unclear`.

Kun agenttivaihe pettää, **ensimmäinen kysymys ei ole "miten korjaan promptin" vaan "mitä tästä
syötteestä voi laskea koodilla ennen mallia"**.

## Mihin luottaa / mihin ei — lyhyt versio

**Luota:** valinta koodin tekemästä valikosta · rakenteinen ekstraktio tiukalla skeemalla +
`unclear` · tool-valinta ja -ketjutus (yksi tool per toiminto, ei enum) · proosasta poimiminen
tarkalla säännöllä · muistutusten sanamuoto.

**Älä luota:** kyllä/ei-verdikti · "paras N:stä" · lopullinen kooste · aritmetiikka ja
kynnysvertailu · determinismi · portit silmukan sisällä (malli optimoi portin, ei tavoitetta) ·
epämääräinen määräohje ("batchina").

Täydet perustelut ja mittausluvut: `docs/gemma-opit.md`.

## Eskaloiva testilooppi

Todista pieni tapaus ensin, kasvata **yksi ulottuvuus kerrallaan**:

1. **Pienin mahdollinen siivu.** Yksi tool, yksi syöte, ei ketjutusta. "Chatti joka päivittää
   tapahtuman" → todista ensin että pelkkä tapahtumahaku palauttaa oikean tapahtuman.
2. **Yksi akseli per askel.** Enemmän itemejä (1→3→N), yksi ketjutettu tool lisää, oikea kirjoitus
   kantaan. Ei koskaan kahta akselia samassa ajossa — muuten et tiedä kumpi rikkoi.
3. **Vika ensin diagnosoi, sitten korjaa.** Lue oikea transcript, ei vain lopputulosta. Luokittele:
   - **Tool/koodibugi** (väärä kysely, hiljainen katkaisu, ei retryä) → `kalenteri-fluetools`.
   - **Prompt/ohjeen epäselvyys** → tässä. Prompttiteksti `roles/*.md`, ei koskaan koodissa.
   - **Kehyksen mekaniikka** (compaction pudottaa tiedon, state ei käytössä) → `kalenteri-flue`
     ensin. Uskottava teoria ei ole diagnoosi: naapurirepossa "konteksti loppui" -selitys osoittui
     puuttuvaksi retryksi.
   - **Datapuute** (henkilöä ei ole RAG:ssa, aliasta ei ole) → `kalenteri-rag`. Tämä on meillä
     todennäköisin syy väärään henkilövalintaan — tarkista ehdokaslista ennen kuin syytät promptia.
4. **Korjaa pienimmässä laajuudessa joka selittää vian.** Kirjoita perustelu ylös ennen muutosta.
   **Kaksi tuloksetonta korjausta samaan oireeseen = vaihda tasoa.** Älä kokeile kolmatta samalla
   tasolla: kysy `kalenteri-flue`lta onko kehyksessä tähän mekanismi. Mitattu hinta: §B21:n jumia
   yritettiin seitsemällä toolitason mekanismilla neljän mittauskierroksen ajan, ja ratkaisu oli
   `guide/tools#conditional-tools` — dokumentaation oma otsikko.
5. **Aja uudelleen SAMALLA tasolla kunnes vakaa** — muutama puhdas ajo, ei yksi. Malli ei ole
   deterministinen: yksi puhdas ajo ei todista korjausta eikä yksi huono kumoa sitä.
6. **Vasta sitten skaalaa** takaisin tasolle joka petti.

Ennen jokaista live-ajoa: `curl -m 5 http://10.0.0.26:8080/v1/models`. Ei vastaa → herätä
(WoL, MAC `aa:bb:cc:dd:ee:ff`, broadcast 10.0.0.255 portit 7/9). **Nukkuva mankeli ei kaada
ajoa vaan degradoi hiljaa.** Aja `enable_thinking:false` — ajattelu on 95 % kustannuksesta eikä
paranna tuloksia.

## Mittausjoukko on osa mittaustulosta

**Raportoi `n` ja joukon koko joka ajossa, ja ankkuroi vaikeimmat tapaukset id:llä.** Jos ajuri
valitsee joukkonsa datan ominaisuudella (`luokka`, tagi, `WHERE`-ehto), saman datan muokkaaminen
muokkaa mittaria. Mitattu 2026-08-19: gold-viestin luokka muutettiin oikein perustein, viesti
putosi evaljoukosta hiljaa, ja koska sekä osoittaja että nimittäjä pienenivät, **mittari näytti
parantuneen samalla kierroksella jolla juuri sen viestin jumia korjattiin**. Se viesti oli yhä
rikki: 3/4 ajoa aikarajaan.

Sama koskee mittarin **asetelmaa**: se näyttää vain sen muistin jonka se jättää näkyviin. Kun
tulos on "ei tallentanut mitään", kysy ensin *mihin muistiin* — ja olisiko tallennettu tieto ollut
tosi seuraavalla kerralla. Yleistettävä havainto kuuluu pysyvään muistiin, yksittäinen valinta
kuuluu siihen riviin jota se koski (`docs/gemma-opit.md` Oppi 40).

**Oikeat ulospäin menevät kirjoitukset vaativat vahvistuksen.** Lukupuolen eskalointi ei tarvitse
lupaa kysymystä kohti; sillä hetkellä kun testi lähettäisi oikean Telegram-viestin tai kirjoittaisi
prod-kalenteriin, kysy käyttäjältä ensin.

## Hypoteesi ensin (`plans/`)

Ennen kuin muutat promptia tai toolia, kirjoita perustelu tiedostoon
`plans/<pvm>-<aihe>.md` — ei vain chattiin. Debug-kierros elää yli session (compaction, restart,
huominen); tiedosto selviää siitä, chatviesti ei.

1. **Havaittu ongelma** — sanatarkka oire, ei "ei toiminut".
2. **Hypoteesi** — miksi, ja **tarkistettava ennuste** siitä mitä Gemma tekee toisin korjauksen
   jälkeen (ei "pitäisi toimia paremmin"). Saat ennusteen lukemalla uuden promptin niin kuin Gemma
   sen saa ja käymällä sen itse läpi. Jos oma läpikäyntisi ei päädy haluttuun käytökseen, korjaus
   ei sitä tuota — huomaa se ennen live-ajoa, ei sen jälkeen.
3. **Muutos** — tarkalleen mikä tiedosto/prompttiteksti muuttui.

Ajon jälkeen: **4. Toteutunut vs. ennustettu.** Ristiriita on dataa, ei hukkaan mennyt ajo.

Jätä plan-tiedosto paikalleen — halpa jälki siitä päättelystä joka tuotti `docs/gemma-opit.md`
-merkinnän, ei vain sen johtopäätöksestä.

## Opitun kirjaaminen

Kierroksen jälkeen (onnistui tai keskeytyi) appendaa `docs/gemma-opit.md`:n **"Oma mittaus"**
-osioon. Älä ylikirjoita aiempaa:

- Mitä testattiin (tehtävä, monimutkaisuustaso).
- Mikä rikkoutui, sanatarkka oire.
- Juurisyy kun se oikeasti diagnosoitiin — mainitse jos ensimmäinen teoria osoittautui vääräksi.
- Korjaus ja missä se sijaitsee.
- Vakaa? Montako puhdasta uusinta-ajoa, millä tasolla.

Jos sama vikamuoto palaa myöhemmin, **sano se ääneen** sen sijaan että korjaat saman kohdan
hiljaa uudestaan — se tarkoittaa ettei korjaus yleistynyt.

## Konteksti-kuri

Live-testiloopit tuottavat paljon tulostetta. **Ohjaa aina tiedostoon** ja lue siitä vain
yhteenvetorivit (`grep -c`, `tail -20`). Yksittäisen epäonnistuneen ajon täysi jälki luetaan
vasta kun on tiedossa mikä ajo hajosi — ei kaikkia ajoja varmuuden vuoksi.

## Self-trigger

"testaa gemma", "toimiiko agentti", "jumpataan gemman kanssa kuntoon", "skaalataan isommaksi",
"miksi tää ei toimi luotettavasti", "aja live-testi", tai raportti väärästä/epäjohdonmukaisesta
agenttituloksesta.
