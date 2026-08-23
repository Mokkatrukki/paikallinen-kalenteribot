---
name: kalenteri-julkaisu
description: >
  Julkaisurajan omistaja kalenteri-ja-huomio-appissa: mikä repossa on julkista ja mikä ei.
  Omistaa pseudonyymikartan (perhe, paikat, seurat), julkaisutarkistus-skannerin ja vastauksen
  "voiko tämän commitata julkiseen repoon". Käytä kun kysytään "onko tämä turvallista julkaista",
  "poista nimet", "siivoa repo", "public repo", "vuotaako tästä jotain", "lisään uuden fixturen —
  pitääkö se pseudonymisoida", tai kun repoon tuodaan uutta aitoa dataa vanhasta botista.
  Ei omista kannan skeemaa (kalenteri-db), fixtureiden gold-luokitusta (kalenteri-gemma) eikä
  käyttöönottoa (kalenteri-ajo) — omistaa sen, että mikään niistä ei paljasta perhettä.
---

# kalenteri-julkaisu

## Perusasetelma

Repo on julkinen (`paikallinen-kalenteribot`). Sovellus ajaa **aitoa perhedataa** kotiserverillä.
Nämä kaksi eivät saa koskaan koskea toisiinsa. Raja kulkee näin:

| kerros | julkinen | miksi |
|---|---|---|
| `src/`, `scripts/`, `migrations/`, `roles/` | kyllä | logiikka on nimipuhdasta by design — mikään koodipolku ei sisällä henkilönimeä |
| `tests/fixtures/` | kyllä, **pseudonymisoituna** | 37 aitoa viestiä on projektin mittatikku; niiden rakenne on arvo, henkilöllisyys ei |
| `docs/mittaukset/` | kyllä, pseudonymisoituna | mallin vastaukset lainaavat viestejä sanatarkasti |
| `siemen/perhe.json` | kyllä, pseudonymisoituna | siemenperhe on esimerkkidataa, ei oikea perhe |
| `data/*.db` | **ei koskaan** | oikea kanta. `.gitignore` |
| paikalliset muistiinpanot vanhasta botista | **ei** | kanta-analyysi, sisältää LAN-topologian. Polku `.gitignore`ssa, eikä siihen viitata muualla (V32) |
| `.playwright-mcp/` | **ei** | selainsnapshotit renderöivät oikean kannan sisällön |
| `.env`, `*sa.json`, `.secrets/` | **ei koskaan** | avaimet |
| `kuvat/` (kuvasyötteen lähdekuvat) | **ei** | portti lukee tekstiä; pikselien sisälle se ei näe eikä pseudonymisointi yllä niihin (§V41) |

## Portti on sokea binäärille — ja sokeus ei ole puhtautta

Skanneri vertaa vartaloita **tekstiin**. Kuvan, PDF:n tai kannan sisällöstä se ei tiedä mitään,
joten vihreä tulos binäärin vieressä on vain hiljaisuutta. Siksi sääntö on käännetty toisin päin:
**ignoroimaton binääri on itsessään löytö** (`.jpg .png .pdf .db .gguf …`), riippumatta siitä mitä
sen sisällä on. Sääntö ei nimeä yhtäkään hakemistoa, joten se kattaa myös tulevat kuvat.

Poikkeus tehdään näkyvästi: joko `.gitignore`-rivi (kuten `kuvat/`) tai kartan `sallitut_binaarit`
— molemmat vaativat perustelun samalla tavalla kuin `sallitut`.

**Kuvasta johdettu data on eri asia kuin kuva.** Ilmoitustaulukuvista tehtävä gold on tekstiä ja
menee repoon pseudonymisoituna; kuva itse jää koneelle. Mittausajuri ajaa mallin vastauksen kartan
läpi **ennen** vertailua ja ennen kirjoitusta, jolloin vertailu tapahtuu pseudonyymiavaruudessa
eikä oikea nimi voi vuotaa mittaustiedostoon (§V33).

**Paikannimen sääntö:** jokainen oikea paikannimi kulkee kartan läpi — myös julkinen
tapahtumapaikka. Julkinen juliste on julkinen, mutta *se että tämä perhe kuvasi tämän taulun*
paikantaa perheen, ja kaupunginosa + koulu + osoite yhdessä on tarkka osoitin. Merkitys säilyy
(puisto → puisto, kaupunginosa → kaupunginosa), ja mitattavat suureet — päivät, kellonajat,
tapahtumien lukumäärä, toistuvuus — eivät riipu nimistä, joten mittaus ei kärsi.

## Pseudonyymikartta

`kartta.json` (tämän skillin vieressä) on **ainoa** paikka jossa oikea → keksitty -vastaavuus
elää repossa — ja se sisältää vain **keksityt** arvot ja taivutusmuodot, ei oikeita. Oikea kartta
on `~/.secrets/kalenteri-pseudonyymit.json`, repon ulkopuolella.

Säännöt:

- **Johdonmukaisuus ennen kauneutta.** Sama oikea nimi → aina sama keksitty, kaikissa
  tiedostoissa. Jos gold-luokitus sanoo `henkilot: ["Aatos"]` ja viestiteksti sanoo jotain muuta,
  mittaus rikkoutuu hiljaa eikä testi kaadu — tämä on vaarallisin virhemuoto.
- **Taivutukset kartoitetaan muoto muodolta**, ei varren katkaisulla. Suomen `Aatos/Aatoksen/
  Aatosta` ei ole regexillä turvallisesti varsi + pääte, ja väärä katkaisu tuottaa roskaa keskelle
  mittausdataa.
- **Pituusjärjestys**: pisin muoto korvataan ensin (`Havukallion` ennen `Havukallio`).
- **Merkitys säilyy.** Päiväkoti pysyy päiväkotina, kaupunginosa kaupunginosana, seura seurana.
  Pseudonyymi joka muuttaa viestin semantiikkaa pilaa mittauksen.
- **Ulkopuoliset ovat myös henkilöitä.** Viestien opettajat, palaverikumppanit ja muiden lasten
  nimet pseudonymisoidaan samalla kartalla, vaikka he eivät ole perheen jäseniä.

## Verifiointi

`node scripts/julkaisutarkistus.mjs` — skannaa työpuun (paitsi `node_modules`, `.git`,
`package-lock.json`) ja **exitaa 1** jos löytää: oikean nimen minkään taivutuksen, oikean
paikannimen, sähköpostiosoitteen, Google-kalenterin ID:n, yksityisen IP:n, `/home/<käyttäjä>`
-polun tai avaintiedoston. Hakusanat luetaan `~/.secrets/kalenteri-pseudonyymit.json`:sta —
skanneri itse ei sisällä yhtään oikeaa nimeä, joten se on turvallinen julkaista.

Portti on asennettavissa koukuksi: `npm run hookit` → `.githooks/pre-commit` ajaa skannerin
staged-sisältöä vasten, joten "muista ajaa" ei ole enää ihmisen varassa (§V35).

**Vartalo on varsi, ei sana.** Skanneri vaatii sanarajan vain vasemmalta ja sallii
taivutuspäätteen (`varsi[kirjaimia]*`). Molemminpuolinen raja oli hiljainen aukko 2026-08-20
asti: lyhyt varsi ei osunut yhteenkään taivutukseen ja skanneri oli vihreä vaikka nimi oli
tekstissä. **Vihreä skanneri ei ole todiste ennen kuin portti on koeteltu**: istuta oikea muoto
tiedostoon, aja skanneri, katso että se löytyy — ja poista istutus.

Kartan `sallitut`-lista ohittaa TÄSMÄLLEEN annetut merkkijonot (GitHub-tunnus esiintyy repon
omassa kloonausohjeessa). Se ei vaimenna vartaloa muualta, ja jokainen lisäys perustellaan.

Aja se **ennen jokaista committia**. Vihreä skanneri ei todista puhtautta lopullisesti, mutta
punainen todistaa likaisuuden — ja se on ainoa automaattinen portti tässä.

## Skrubbauslogiikka on yksi (`scripts/lib/pseudonyymit.mjs`)

Kartan lataus, korvausparit (pisin ensin) ja jäännöstarkistus asuvat yhdessä moduulissa. Sitä
käyttävät sekä `scripts/skrubbaa.mjs` että kannasta repoon kirjoittavat skriptit. **Jokainen
skripti joka lukee kannasta ja kirjoittaa repoon skrubbaa ennen kirjoitusta ja kieltäytyy
kirjoittamasta jos yksikin vartalo jää jäljelle** (§V33) — `scripts/poimi-vanha-kanta.mjs` on
malli: puuttuva kartta kaataa ajon, se ei ohita skrubbausta hiljaa. `ULOS=`-muuttujalla ajon voi
kohdistaa väliaikaispolkuun verifiointia varten.

## Kun repoon tuodaan uutta aitoa dataa

1. Poimi paikalliseen tiedostoon repon **ulkopuolelle**.
2. Aja pseudonymisointi kartalla. Uusi nimi kartassa = uusi rivi molempiin (oikeaan ja julkiseen).
3. Aja `julkaisutarkistus.mjs`.
4. Lue silmin läpi: kartta ei tunnista sitä, mitä se ei tiedä — osoitteet, puhelinnumerot,
   ryhmätunnukset ja "meidän talon" tyyliset viittaukset jäävät ihmisen vastuulle.
5. Vasta sitten `git add`.

## Jos julkaisukohde vaihtuu (GitHub → muu)

Vaihdettavaa on vähän ja se on tässä: repon nimi `package.json`:issa, lisenssitiedosto, README:n
asennusohje, ja mahdollinen CI joka ajaisi `julkaisutarkistus.mjs`:n. Salaisuuksien hallinta ei
muutu — mitään ei ole koskaan repossa, joten kohteen salaisuusmekanismilla ei ole väliä.
