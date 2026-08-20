# kalenteri-ja-huomio-app

Paikallinen kalenteri- ja muistutussovellus perheen arjelle. **Lue `VISION.md` ensin** — se on
suunta. `SPEC.md` (repon juuressa) on kulloisenkin featuren baton.

## Ihmisen sisäänkäynti

Puhu `/kalenteri-pm`:lle. Se kirjoittaa speksin ja reitittää taskit domain-skilleille
(`kalenteri-*`). Älä rakenna ohi PM:n.

## Kovat säännöt

- **Kaikki paikallista.** Gemma `gemma4-26b` llama.cpp:llä `http://10.0.0.26:8080/v1`
  (`LLAMA_URL`, isomankeli). Ei pilvi-LLM:ää, ei pilveä totuutena.
- **Isomankeli nukkuu** — Gemma-kutsu voi kaatua yhteysvirheeseen kesken ajon. Kutsupolku herättää
  (WoL) ja yrittää uudelleen; vastaanotto ei saa vaatia Gemmaa ollakseen hengissä.
- **Gemma päättää; koodi tarjoilee datan oikeassa muodossa.** (Päätös 2026-08-18.) Malli kykenee
  näihin päätöksiin itse — tehtävämme on **mahdollistaa ja parantaa**, ei korvata sen päättelyä
  koodilla. Oikea muoto = data, toolit, subagentit ja state kohdillaan — kaikki löytyy
  Flue-dokeista. Kun tulos on väärä, **ensimmäinen korjaus on prompti tai toolin muoto**, ei
  koodiportti. Portti jää kevyeksi: koodi tarkistaa vain ettei mahdoton mene läpi, se ei arvostele
  mallin tulkintaa. `unclear` on kelvollinen vastaus ja johtaa tarkentavaan kysymykseen.
- **Projektin tarkoitus: selvittää miten pitkälle paikallinen Gemma pystyy itsenäisesti, ja
  laajentaa sen päättelyä pala palalta.** Kalenteri on koeasetelma. Jokainen porras siirtää
  mallille sitä työtä jonka koodi ennen teki — ei vain vaikeampia syötteitä vaan enemmän
  vastuuta. Porras avataan vasta kun edellinen on mitattu vihreäksi, ja jos porras hajoaa,
  perutaan yksi askel eikä hylätä koko suuntaa.
- **Malli on paikallinen ⇒ testaaminen on ilmaista ja rajatonta.** Siksi mitataan paljon ja
  arvaillaan vähän. **Opit `docs/gemma-opit.md`:hen niin että ne kelpaavat mihin tahansa
  Flue-projektiin** — ei vain tähän. Oppi ilman mittausta ei ole oppi.
- **Promptit yhdestä paikasta** (roolitiedostot), ei kopioita koodissa.
- **Jokainen Gemma-kutsu auditoidaan** kantaan: prompt, vastaus, tokenit, kesto, onnistuiko.
- **Testi-isolaatio pakollinen.** Testit eivät koske prod-kantaan eivätkä lähetä oikeita viestejä
  (`GEMMA_STUB=true`, erillinen test-db-polku).
- **Yksi SPEC.md, yksi VISION.md.** Ei rinnakkaisia status-dokumentteja.
- **Repo on julkinen** (`paikallinen-kalenteribot`). Perhe elää repossa vain pseudonyymeinä, oikeat
  arvot `.env`:issä ja `~/.secrets`:ssä. **Aja `npm run tarkista` ennen jokaista committia** —
  julkinen historia ei unohda. Uusi aito data (fixture, mittaus, snapshot) pseudonymisoidaan ennen
  `git add`:ia; omistaja on `kalenteri-julkaisu`.

## Ympäristö

- Kotiserveri / LXC: vastaanotto ja ajastimet pyörivät täällä 24/7.
- Vanha WhatsApp-botti: LXC 102 `10.0.0.128:8787/admin/` — korvattava, ks. `docs/vanha-botti.md` (paikallinen muistiinpano, ei julkisessa repossa).
