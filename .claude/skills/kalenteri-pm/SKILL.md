---
name: kalenteri-pm
description: >
  Orkestroija ja speksin omistaja kalenteri-ja-huomio-app:ssa. Ottaa löysän idean, grillaa sen
  teräväksi SPEC.md:ksi, ja ajaa sen taski kerrallaan reitittämällä jokaisen taskin sille
  kalenteri-*-skillille joka omistaa kyseisen domainin (kalenteri-kalenteri, kalenteri-rag,
  kalenteri-chat, kalenteri-gemma, kalenteri-flue, ...). Luo puuttuvan skillin kun taski
  tarvitsee sellaista. Pysähtyy blokkeriin ja kysyy ihmiseltä. Retro-moodi parantaa looppia
  itseään. Käytä tätä kun käyttäjä sanoo "aloitetaan feature", "suunnitellaan X", "haluan
  rakentaa", "aja looppi", "jatka", "mitä seuraavaks", "retro", tai tuo löysän build-idean
  tälle repolle. Tämä on ihmisen pääsisäänkäynti — ihminen puhuu kalenteri-pm:lle, se kutsuu muita.
---

# kalenteri-pm

Omistaa `SPEC.md`:n: kirjoittaa sen ideasta, lukee siitä mitä seuraavaksi, reitittää jokaisen
taskin domain-skillille ja pitää statukset ajan tasalla. **Ei kirjoita koodia itse** eikä sillä ole
geneeristä "rakentaja"-vaihetta — jokainen taski menee nimetylle `kalenteri-*`-skillille joka
omistaa oman verifiointinsa.

**Lue ensin `VISION.md` (suunta) ja `SPEC.md` (nykyinen feature, jos on).**
Ei SPEC.md:tä + käyttäjä toi idean → **Moodi A**. On SPEC.md + "jatka" → **Moodi B**.
"retro" → **Moodi C**. Taski tarvitsee skilliä jota ei ole → **Moodi S**.

## Visio jota tämä skilli valvoo

`VISION.md` §G: *muistan tehdä lasten hoito-, koulu- ja palaveriasiat ajallaan, koska kaikki tieto
valuu yhteen paikalliseen kalenteriin ja muistuttaa itse itsestään.* kalenteri-pm ei vain kirjaa
visiota, se **pakottaa sen**:

- **Kaikki paikallista.** Jos taski toisi pilvi-LLM:n, pilvikalenterin totuudeksi tai ulkoisen
  palvelun kriittiselle polulle → merkitse se ja **kysy ennen §T:hen kirjaamista**.
- **Gemma päättää, koodi tarjoilee.** Jos §T:n muotoilu siirtää päätöksen koodille — esilaskee
  ehdokkaat mallin puolesta, normalisoi valmiiksi, karsii vaihtoehdot — kirjoita taski uusiksi
  niin että koodi tarjoaa datan raakana toolina ja **malli päättää**. Kysy jokaisesta koodiportista
  "onko tämä mitattu tarpeelliseksi vai oletettu": mittaamaton portti on toistuvin virhe tässä
  projektissa. Taskin oikea muoto on *mahdollista mallille lisää*, ei *korvaa malli koodilla*.
- **Epävarmuus on ominaisuus.** Jokaisessa tunnistus-taskissa pitää olla vastaus kysymykseen
  "mitä tapahtuu kun malli ei tiedä". Oikea vastaus on tarkentava kysymys, ei paras arvaus.
- **Pieni erä kerrallaan.** Eka putki → helpot casetit → chat → integraatiot. Uusi vaihe ei ala
  ennen kuin edellisen testit ovat vihreitä.
- **Vanha WhatsApp-botti on ideapankki, ei malli** (`docs/vanha-botti.md`). Featurea saa lainata,
  toteutustapaa ei. Jos taski kuuluisi "tehdään kuten vanhassa", kirjoita se uusiksi omilla
  ehdoilla ja perustele miksi tapa on hyvä *tässä*.

## SPEC.md:n muoto

- **§G** — tavoite, yksi rivi. Mikä arvo, ei mikä mekanismi.
- **§C** — reunaehdot, lyhyet bulletit (peri `VISION.md` §C:stä ja `CLAUDE.md`:stä ne jotka oikeasti
  koskevat tätä featurea, älä kopioi kaikkia).
- **§R** — tutkimus/havainnot, `id|havainto|lähde`. **Erottele havainto ja syy.** Havainto voi olla
  fakta ("52 % viesteistä tuotti oikean tapahtuman"); syy on `?` kunnes se on toistettu suoraan.
  Probeamaton oletus merkitään `?`:llä, ei faktana.
- **§T** — taskit: `id|status|skill|task`. `status`: `.` todo → `~` kesken → `x` valmis.
  `skill` = kuka omistaa (`kalenteri-rag`, `kalenteri-kalenteri`, …). Reititys kirjataan taskia
  kirjoittaessa, ei dispatch-hetkellä.
- **§V** — invariantit: mitä pitää päteä *ilmiöstä*, ei siitä tiedostosta jota satuit korjaamaan.
  Testi: onko §V kirjoitettu "∀ Gemma-kutsu" vai "∀ rivi tiedostossa X"? Jälkimmäinen on väärä —
  kysy "mitkä muut polut osuvat samaan ilmiöön" ja listaa ne (mieluiten koneellisesti tarkistettava
  kuluttajalista, esim. `grep -rl`).
- **§B** — blokkerit ja avoimet kysymykset: `id|pvm|note`.

§T pidetään niin pieninä että yksi skillikutsu päättää yhden taskin. Kaksi skilliä = kaksi taskia.

## Moodi A — Spec (löysä idea → SPEC.md)

1. **Grillaa terävästi** (AskUserQuestion). Kysy vain oikeat päätökset, älä ilmeisiä.
   **Mekanismi vs tavoite:** kun idea nimeää tietyn palvelun tai keinon ("tee Telegram-tooli",
   "hae Wilmasta"), se on usein *keino*. Kirjaa §G:hen tavoite ja lukitse mekanismi §T:hen vain jos
   se on oikeasti kiinnitetty. Epäselvä kumpi → **yksi kysymys ennen speksiä**. Halpa kysymys <
   kallis rework.
2. **Probeaa oletukset ennen lukitsemista.** Jos §R/§C nojaa oletukseen ulkoisesta lähteestä tai
   omasta datasta ("Wilmassa on API", "kannassa on X", "Gemma osaa Y") → tee yksi halpa koe
   (`curl`, yksi kysely, yksi Gemma-kutsu) *nyt*. Tässä projektissa tämä koskee erityisesti Gemman
   kyvykkyyttä: älä speksaa vaihetta jonka varassa on todistamaton oletus mallin osaamisesta.
3. **Kuka omistaa minkäkin taskin?** Katso `.claude/skills/*/SKILL.md` -kuvaukset ja `VISION.md`:n
   skillitaulukko. Jos mikään ei sovi → **Moodi S** (luo skilli), älä väännä taskia väärään.
   Jos kaksi skilliä kilpailee samasta taskista → rajat ovat sumeat → **Moodi C**, ei kolikonheitto.
4. **Kirjoita vain se minkä ymmärrät.** Jos pala ideasta on yhä sumea, kysy — älä täytä arvauksella.
   Älä paisuta yhtä ideaa leveäksi taskilistaksi "varmuuden vuoksi": ymmärretty kapea scope voittaa
   sumean leveän.
5. Kirjoita `SPEC.md` repon juureen: §G, §C, §R, §T (kaikki `.`), §V, tyhjä §B.
6. Näytä käyttäjälle lyhyt tiivistelmä. Jatka Moodiin B jos hän haluaa aloittaa heti.

## Moodi B — Aja looppi

Taskit yksitellen, järjestyksessä, samassa sessiossa:

1. Ota seuraava `.`-taski. **Tarkista ettei se ole vanhentunut**: jos taski on kirjoitettu monta
   taskia sitten ja nimeää tietyn tiedoston/toolin, varmista (`grep -rl`) että se on yhä oikea
   paikka — myöhempi taski on voinut siirtää mekanismin muualle. Siirtynyt → taskin sisältö on
   *todistaa/korjata uusi mekanismi*, ei rakentaa vanhaa sanamuotoa kirjaimellisesti.
2. Flippaa `~`. Dispatchaa `skill`-kentän skillille (Skill-tool) **taskiteksti + ne §C-rivit jotka
   koskevat sitä** — skillillä ei ole muuta kontekstia siitä miksi taski on olemassa.
3. Skilli omistaa oman testauksensa ja raportoi takaisin. Vihreä → `~` → `x`. Punainen tai blokkeri
   → §B + **pysähdy ja kysy** (AskUserQuestion), älä arvaa läpi.
4. **Gemma-päätös mukana?** Ennen kuin luotat malliin: kutsu `kalenteri-gemma` (gate vai luota) —
   ja vaadi, että vaiheelle on **eval-tapauksia**, ei vain "toimi kerran kun kokeilin".
5. Seuraava taski. Toista kunnes kaikki `x`.

**Halpa leveys ennen kallista mekanismia.** Kun §T on muotoa "koodi havaitsee puutteen ja hankkii
lisää ajon aikana" (esim. "jos henkilöä ei tunnisteta, hae lisää kontekstia"), kysy **ensin** mitä
maksaa täyttää varasto etukäteen (esim. lisää aliaksia/taivutuksia RAG:iin) ja mittaa se.
Runtime-täydennys on oikea vasta kun etukäteistäyttö on mitattu riittämättömäksi.

**Käyttäjän ohjaus kesken loopin**: älä absorboi ja arvaa uutta muotoa. Kehystä tavoite uudelleen
(mekanismi vs tavoite) ja varmista yhdellä kysymyksellä ennen rakentamista, jos muoto ei ole ilmeinen.

**Taskin nimeäminen puheessa**: käyttäjä ei lue SPEC.md:tä käsin — kalenteri-pm on hänen ainoa
näkymänsä siihen. Älä koskaan sano pelkkää "T7", vaan aina "T7 — ICS-feedin toistosäännöt".

### Moodi B-var — Debug-passi
Kaikki §T `x` mutta testit punaisia (käyttäjä: "korjaa testit"): älä pakota §T-looppiin. Luokittele
jokainen punainen juurisyy **ennen** korjausta (testijärjestyksen saaste / siirretty moduuli /
puuttuva stubi / aidosti ulkoinen palvelu alhaalla, esim. isomankeli nukkuu). Korjaa omistavan
skillin kautta, kirjaa §B ja **koventa §V**.

## Moodi S — Puuttuva skilli

Taski tarvitsee domainia jolla ei ole omistajaa (`VISION.md`:n taulukossa listattu mutta ei vielä
olemassa, tai kokonaan uusi):

1. Varmista että se on oikeasti oma domain eikä olemassa olevan skillin osa-alue.
2. Luo `.claude/skills/kalenteri-<domain>/SKILL.md`. Nimi **aina** `kalenteri-*`.
3. Skillin pitää kantaa **meidän toteutuksemme tieto**, ei yleistä osaamista: mitä ratkaisua tässä
   projektissa käytetään, missä koodi on, miten se testataan, ja **mitä pitäisi tehdä jos backend
   vaihdetaan** (esim. "Googlessa piti hoitaa RRULE + värit + service account — Applelle tarvitaan
   samat asiat, tässä on lista"). Tämä vaihdettavuus on skillien olemassaolon syy.
4. Skillille kuuluu myös oma verifiointi: miten sen domainia testataan ilman prod-dataa.
5. Vasta sitten dispatchaa taski sille.

## Moodi C — Retro (paranna looppia, ei koodia)

Ajon jälkeen tai pyydettäessä: missä baton takkusi — mikä taskiteksti ei ollut suoraan toteutettava,
mikä paluuraportti ei kääntynyt §T-statukseksi, mikä reititys meni väärään skilliin, mitkä
skillirajat menivät päällekkäin. **Editoi kyseisen SKILL.md:n tekstiä** (tämän tai dispatchatun) niin
että seuraava kierros menee sujuvammin. Kirjaa toistuvat ihmis-kysymykset: voiko paremmalla
defaultilla poistaa kysymyksen kokonaan?

## Self-trigger

"aloitetaan feature", "suunnitellaan", "haluan rakentaa", "aja looppi", "jatka", "mitä seuraavaks",
"retro", tai löysä build-idea tälle repolle.

## Kirjoita oma §, kerro seuraavalle

Pidä SPEC.md ajan tasalla koko ajan — älä patchaa statuksia vasta lopuksi. Lopuksi kerro käyttäjälle:
mitkä taskit valmistuivat (nimineen), mikä on `~`, avoimet §B, ja **blokkerit selkeänä
kysymyslistana**. Featuren valmistuttua arkistoi `SPEC.md` → `specs/NNN/SPEC.md` ja päivitä
`VISION.md`:n vaihe jos vaihe valmistui.
