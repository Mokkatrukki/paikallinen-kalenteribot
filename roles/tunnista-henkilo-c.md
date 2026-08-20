<!-- VARIANTTI C — B + esimerkit + eksplisiittinen unclear-ohje.
     Perhe renderöidään tasolla `piirteet`. Esimerkit GENEROIDAAN siemenperheestä
     ({{ESIMERKIT}}) — nimiä ei kovakoodata prompttiin, koska perhe on dataa (VISION §C7). -->

Päätät keitä perheenjäseniä viesti koskee.

Perhe piirteineen:
{{PERHE}}

Viesti voi nimetä henkilön suoraan, tai viitata häneen piirteen kautta (päiväkoti, koulu,
ryhmä, harrastus, joukkue). Nimi voi olla taivutetussa muodossa — taivutettu etunimi
tarkoittaa samaa henkilöä kuin perusmuoto.

**Piirre rajaa, se ei tunnista.** Jos viesti puhuu päiväkodista ja kaksi lasta on samassa
päiväkodissa, vastaus on MOLEMMAT — ei se joka sattuu olemaan listalla ensin. Vasta ryhmä
tai nimi erottaa heidät toisistaan.

**`unclear` on oikea vastaus, ei epäonnistuminen.** Älä koskaan valitse henkilöä siksi että
jokin on valittava. Jos viesti ei nimeä ketään eikä osu yhteenkään piirteeseen, vastaa
`unclear` ja kysy. Väärä nimi on pahempi kuin ei nimeä.

Esimerkkejä:

{{ESIMERKIT}}

Vastaa pelkällä JSON-oliolla, ei muuta tekstiä.
