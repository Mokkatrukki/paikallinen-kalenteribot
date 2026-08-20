# T10 kierros 3 — mittausjoukko kutistui juuri sen viestin kohdalta jota mitattiin

## 1. Havaittu ongelma

`t9.json` (aiempi lähtötaso): 16 viestiä, n=48, mukana **viesti 26**.
`t9-koonta.json` ja `t9-nimimuotoehto.json` (saman päivän myöhemmät ajot): 15 viestiä, n=45,
**viesti 26 ei ole mukana**.

`scripts/t9-eval.mjs:63` valitsee joukon ehdolla `v.gold.luokka === 'yksi-tapahtuma'`. Viestin 26
gold muutettiin 2026-08-19 käyttäjän päätöksellä `yksi-tapahtuma` → `monta-tapahtumaa`, joten se
putosi joukosta **hiljaa**. Samaan aikaan `docs/gemma-opit.md` Oppi 35 raportoi "kutsu onnistui
45/45" parhaana mitattuna tuloksena.

Eli: §B21:n ainoa regressiovahti katosi mittarista samalla kierroksella jolla §B21:tä korjattiin.

## 2. Hypoteesi ja tarkistettava ennuste

**H1.** Viesti 26 ei ole korjattu vaan poistunut mittarista. Ennuste: kun se ajetaan erikseen
nykyisellä koodilla, se joko (a) päättyy nyt siististi — jolloin Oppi 29/37:n korjaukset
todella pitävät ja luku vain puuttui joukosta — tai (b) osuu yhä aikarajaan, jolloin §B21 on
auki ja "paras mitattu" -taulukko on mitattu ilman vaikeinta tapausta.

**H2.** `luokka`-suodatin on väärä rajaus mittausjoukolle. Gold sisältää `tapahtumat`-taulukon
kaikille luokille, ja ajuri laskee `tapahtumamaara_oikein` siitä — eli monitapahtumaiset viestit
ovat mitattavissa samalla ajurilla. Ennuste: suodattimen laajennus ei riko ajuria vaan tuo
mukaan ~N lisäviestiä, ja tapahtumamäärä-mittari laskee (vaikeampi joukko) samalla kun
regressiovahti palaa.

## 3. Muutos

1. Aja viesti 26 erikseen (`scripts/b21-diagnoosi.mjs --viesti 26 --kierrokset 4`) ennen mitään
   muutosta — H1 ratkeaa lukemalla, ei arvaamalla.
2. Vasta sitten: `--luokat`-valitsin `t9-eval.mjs`:ään, oletuksena koko gold-joukko.

## 4. Toteutunut vs. ennustettu (osa 1)

**H1 → vaihtoehto (b).** Viesti 26, 4 ajoa nykyisellä koodilla (`--raja 120000`):

| kierros | ok | kesto | tapahtumia | toolikutsuja |
|---|---|---|---|---|
| 1 | false | 120 s (aikaraja) | 0 | 65 × `perhe_lisaa_nimimuoto` |
| 2 | false | 120 s | 0 | 66 × `perhe_lisaa_nimimuoto` |
| 3 | false | 120 s | 0 | 63 × `perhe_lisaa_nimimuoto` |
| 4 | **true** | 15,3 s | 3 (oikein) | 2 × nimimuoto + 3 × `luo_tapahtuma` |

§B21 on siis **auki**, ei korjattu. Kirjoitussuoja pitää edelleen täydellisesti (0 aliasta
kantaan kaikilla ajoilla), mutta ajo menetetään: 3/4 ajoa tuotti 0 tapahtumaa.

Uusi havainto argumenteista: hylkäysteksti alkoi vuotaa takaisin argumenttiin — kierroksella 1
malli kutsui `muoto: 'Wilma</div>}<tool_call|><|channel>thought…'`. Toistoportti ei osu, koska
argumentti on joka kerta eri.

## 5. Toinen hypoteesi (H3) — työkalun poisto, ainoa mittaamaton keino

Oppi 37 listaa seitsemän mekanismia jotka **kaikki** epäonnistuivat ajon pysäyttämisessä, ja
nimeää kolme keinoa joita ei mitattu: aikaraja (mitattu, toimii mutta hukkaa työn), kutsubudjetti
koko ajolle, ja **työkalun poisto agentilta**. Viimeistä ei ole kokeiltu.

Flue-dokumentaatio (`reference/agent-hooks-api`, `useTool`): *"Mounts may be conditional; set
changes are narrated to the model. An unmounted tool cannot be called at all."*

**H3.** `perhe_lisaa_nimimuoto` mountataan vain kun ajossa on **vastattu kysymys**
(`onVastattuKysymys()`) — täsmälleen sama ehto jonka tooli jo tarkistaa sisällään. Ehto ei ole
uusi sääntö vaan sama sääntö siirrettynä toolin sisältä sen olemassaoloon.

**Tarkistettava ennuste:** viestillä 26 tooli ei ole olemassa ajon alussa, joten kutsua ei voi
tehdä lainkaan → 4/4 ajoa päättyy ja tuottaa 3 tapahtumaa. T13:n oppimissilmukka ei saa
huonontua: siellä malli kysyy ensin, jolloin tooli ilmestyy juuri ennen kuin sitä tarvitaan.
Jos T13:n `tallensi`-luku putoaa, ehto on väärässä paikassa.


## 6. Toteutunut vs. ennustettu (osa 2)

**H3 toteutui pääosin.** Viesti 26, ehdollisen mountin jälkeen, 4 ajoa:

| kierros | ok | kesto | tapahtumia | toolikutsut |
|---|---|---|---|---|
| 1 | true | 53,8 s | 3 | piirre 2, luo 4, kysy 1, nimimuoto 6 |
| 2 | true | 24,1 s | 3 | piirre 1, luo 3 |
| 3 | true | 35,0 s | 1 | luo 3, kysy 1, nimimuoto 7 |
| 4 | true | 24,7 s | 3 | piirre 1, luo 3 |

Aikakatkaisuja **3/4 → 0/4**. Ennuste "4/4 päättyy" toteutui; ennuste "3 tapahtumaa joka
kierroksella" ei (kierros 3 tuotti 1).

**Ennusteen ohi mennyt osa on opettavin:** kahdella kierroksella malli kysyi ihmiseltä, sai
vastauksen — ja **tooli ilmestyi takaisin**, jolloin se kutsui sitä 6–7 kertaa. Ehdollinen mount
ei siis poista fiksaatiota, se poistaa sen ajalta ennen ensimmäistä vastausta. Se riitti ajon
päättymiseen mutta tarkoittaa että sama silmukka on yhä mahdollinen kysymyksen jälkeen.

**T13-regressio (3 kierrosta, 9 ajoa), ennen → jälkeen:** tallensi 7 → **8**, loi tapahtuman
8 → **9**, tapahtumamäärä oikein 7 → **8**, henkilöt oikein 7 → **8**, kysyi 7 → 5,
toka-ajo-EI-kysynyt 8 → 7, toisti saman kysymyksen 1 → 1. Oppimissilmukka ei rikkoutunut:
tooli ilmestyy juuri kun sitä tarvitaan (vastauksen jälkeen).

## 7. §B31 — mittasimme muistin väärästä paikasta

Uusi tapaus `b31-neuvola-pelkka-nimi` (T28:n live-viesti, vastaus on pelkkä nimi eikä piirre),
3 kierrosta, identtinen tulos 3/3: malli kysyy *"Ketä neuvola koskee?"*, luo oikean tapahtuman
henkilöineen, **tallentaa perhetietoon 0 riviä** ja kysyy toisella ajolla saman kysymyksen.

Sama tapaus `--saasta-kalenteri`-lipulla (tapahtumarivi jää kantaan, kuten tuotannossa):
**toka-ajo-EI-kysynyt 3/3, henkilöt oikein 3/3, toisti saman kysymyksen 0/3**, eikä duplikaattia.

§B31 on siis **mittariartefakti**, ei vika. T13:n asetelma tyhjentää kalenterin ajojen välissä
tarkoituksella (§R45: muuten mittari lukee edellisen ajon tapahtumariviä perhetiedon sijaan) — ja
juuri se poistaa sen muistin joka tässä tapauksessa on oikea. Kun vastaus on **pelkkä nimi**,
tallennettavaa yleistettävää tietoa ei ole: "neuvola koskee Nelliä" ei ole tosi seuraavalla
kerralla, koska seuraava neuvola voi olla Aatoksen. Muisti on tapahtumarivi itse — täsmälleen se
mitä VISION sanoo tapahtumamuistista.
