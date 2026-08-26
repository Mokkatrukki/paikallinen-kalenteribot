# tests/fixtures — evaljoukko

## `vanhat-viestit.json` (T2)

37 aitoa viestiä vanhasta WhatsApp-botista (Wilma-tiedotteita, päiväkodin viestejä, perheen omia
merkintöjä) + käsin tehty gold-luokittelu. Tämä on **T3b:n, T9:n ja T10:n mittatikku** — jos muoto
muuttuu, ne kolme rikkoutuvat, joten muutokset ovat lisääviä.

Tuotetaan `scripts/poimi-vanha-kanta.mjs`:llä. Se on kertaluontoinen poiminta: vanhaa kantaa ei
kysellä ajon aikana eikä mikään koodipolku riipu siitä.

```
scp root@10.0.0.128:/mnt/fast-storage/whatsapp-data/bot.db /tmp/bot.db
VANHA_DB_PATH=/tmp/bot.db node scripts/poimi-vanha-kanta.mjs
```

### Kaksi tasoa, jotka eivät saa sekoittua

| kenttä | mitä | luotetaanko |
|---|---|---|
| `viestit[].gold` | käsin luettu ja luokiteltu odotus | **kyllä, tämä on totuus** |
| `viestit[].vanha` | mitä vanha botti tosiasiassa teki | **ei.** Vertailuluku vain |

Vanhan tulos on mukana koska se kertoo *mikä on ennen mennyt pieleen* — ei koska se olisi oikein.
R13: 33/54 tapahtumaa ilman yhtään henkilöä, Nelli 0. R14: paikat leivottiin otsikkoon, toistot
katosivat. R15: duplikaatit ja muistutukset omina tapahtumina.

### Gold-luokat

| luokka | n | tarkoittaa |
|---|---|---|
| `yksi-tapahtuma` | 16 | viestistä syntyy täsmälleen yksi kalenteritapahtuma |
| `monta-tapahtumaa` | 9 | useampi tapahtuma |
| `muutos` | 2 | kohdistuu olemassa olevaan tapahtumaan, ei luo uutta |
| `ei-tapahtuma` | 1 | ei kalenteritapahtumaa (esim. pelkkä muistutuspyyntö) |
| `kuva` | 9 | kuvasyöte, vaatii vision-mallin (B3) |

Luokka lasketaan **tapahtumista, ei päivämääristä**. Viesti 26 mainitsee kolme päivättyä asiaa
mutta vain yksi niistä on tapahtuma — kaksi muuta ovat varustemuistutuksia. Se on
`yksi-tapahtuma`, ja ero on tarkoituksellinen mittauskohde.

### Gold-kentät

- `henkilot` — ketä viesti koskee. Tyhjä ⟺ `henkilo_varmuus: "unclear"`.
- `henkilo_varmuus` — `eksplisiittinen` (nimi tekstissä) / `paateltava` (piirteestä: päiväkoti,
  koulu, harrastus) / `unclear` (**oikea vastaus on tarkentava kysymys, ei arvaus** — C4, §V5).
- `tapahtumat` — odotetut tapahtumat: `otsikko`, `alku`, `loppu`, `paikka`, `kokopaiva`,
  `monipaivainen`, `toistuva`, `viikko`. `alku` on ISO-päivä tai `päivä T hh:mm`; kellonaika
  puuttuu kun viesti ei sitä anna (**puuttuvaa ei saa keksiä** — vrt. viesti 34).
- `muistutus_pyydetty` — viesti pyytää muistutusta. Muistutus **ei ole oma tapahtuma** (R15).
- `kohde_tapahtuma` + `muutokset` — vain `muutos`-luokassa.
- `duplikaatti_of` — viestit 2, 9, 14, 31 ovat toisintoja (R15). Oikea vastaus on **ei uutta
  tapahtumaa**; idempotenssi mitataan näillä.
- `huom` — miksi gold on tämä. Sisältää mm. suhteellisten päiväysten laskennan ja sen missä
  vanha meni vikaan.

### Erikseen katsomisen arvoiset tapaukset

| viesti | miksi |
|---|---|
| 16 | "päiväkoti" koskee sekä Aatosta että Nelliä — R13:n rakennebugi vastassa |
| 27 | `ti 31.3. klo 12` — vanha kirjasi 1.4. 12:45. Päivä ja aika molemmat pielessä |
| 36 | toistuva tapahtuma + paikka omana kenttänään (R14) |
| 24 | viesti ja kanta ovat ristiriidassa → kelvollinen lopputulos on kysymys |
| 30, 35 | sama tapahtuma toisin sanoin → tarkennus, ei uusi tapahtuma |
| 7 | viikkonumerot ilman päivämäärää, vanhalta katosi viikko 12 |

Gold-luokittelu on `gold-luokat.json`:ssa käsin ylläpidettynä; poimintaskripti vain yhdistää sen
vanhan kannan raakadataan. Gold-korjaus tehdään sinne, ei generoituun tiedostoon.

## `maarapaiva-viestit.json` (V7 §T72)

Neljä tapausta V7:n määräpäiväsäännölle (`roles/silmukka.md` kohta 6). Tapaus 1 on **aito**
Wilma-viesti (kouluvalokuvaus) pseudonymisoituna; tapaukset 2–4 ovat säännön oman rajauksen
mittari.

| tapaus | mitä mittaa |
|---|---|
| 1 kouluvalokuvaus | määräpäivä 16.9. saa oman rivin 18.9. kuvauksen rinnalle (§V52), ja koodi + linkki ovat **määräpäivärivin** kuvauksessa (§V54) |
| 2 luistelu-varusteohje | §C2-ansa: "luistimet mukaan" EI saa oma riviään (§V53) |
| 3 kevätjuhla | §C2-ansa: pukeutumisohje pysyy kuvauksessa (§V53) |
| 4 määräpäivä ilman päivää | rajaus: "ilmoittautukaa pian" ei saa synnyttää keksittyä päivää |

**Ansatapaukset eivät ole täytettä.** V7:n riski on kaksisuuntainen: sääntö joka löytää
määräpäivän mutta alkaa tehdä varusteohjeista rivejä on yhtä rikki kuin sääntö joka ei löydä
mitään. Siksi 2–4 ajetaan aina samassa mittauksessa kuin 1 — §V53 vaatii että ne *ajetaan*, ei
että ne luetaan promptista.

`kuvaus_sisaltaa` on osajonolista, ei sanatarkka odotus: kuvauksen sanamuoto on mallin, mutta
toimintaohjeen palasten (kellonaika, koodi, linkki) on oltava siellä.

Tulokset: `docs/mittaukset/t74-maarapaiva-variantti-{a,b}.json` — A on ensimmäinen sanamuoto
(2/3, kolmas ajo teki määräpäivästä `ajallinen`-rivin klo 23:59), B on lopullinen (3/3). Ero on
kiellon kohteen nimeäminen, ei sen voimakkuus (R215, Oppi 58). Tapaus 4 ajettiin vain
variantissa A; se paljasti §B79:n.
