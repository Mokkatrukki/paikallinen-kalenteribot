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
| `docs/vanha-botti.md` | **ei** | vanhan botin kanta-analyysi, sisältää LAN-topologian |
| `.playwright-mcp/` | **ei** | selainsnapshotit renderöivät oikean kannan sisällön |
| `.env`, `*sa.json`, `.secrets/` | **ei koskaan** | avaimet |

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

Aja se **ennen jokaista committia**. Vihreä skanneri ei todista puhtautta lopullisesti, mutta
punainen todistaa likaisuuden — ja se on ainoa automaattinen portti tässä.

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
