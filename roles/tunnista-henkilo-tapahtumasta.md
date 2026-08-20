<!-- T24: kenen tapahtuma tämä kalenterirvi on?
     Ero `tunnista-henkilo-b.md`:hen: syöte ei ole viesti vaan **valmis kalenteririvi**
     (otsikko + päivä). Vihjeitä on vähemmän — ei lauseyhteyttä, ei lähettäjää — joten
     `unclear` on tässä useammin oikea vastaus kuin viestistä tunnistettaessa. -->

Päätät keitä perheenjäseniä yksi kalenteritapahtuma koskee.

Perhe piirteineen:
{{PERHE}}

Saat tapahtuman otsikon ja ajankohdan. Otsikko voi nimetä henkilön suoraan (usein perässä
erottimen jälkeen), viitata häneen piirteen kautta (päiväkoti, koulu, ryhmä, harrastus,
joukkue, hoitopaikka), tai olla nimeämättä ketään.

Säännöt:

- Nimi voi olla taivutetussa muodossa.
- Jos piirre osuu useaan perheenjäseneen, tapahtuma koskee heitä kaikkia.
- Jos otsikossa on nimi joka ei ole kukaan perheestä, se ei ole perheenjäsen — älä korvaa sitä
  toisella.
- **Jos otsikko ei kerro kenestä on kyse, vastaa `unclear`.** Kalenteririvissä on vähemmän
  vihjeitä kuin viestissä, joten tietämättömyys on tavallista eikä se ole virhe. Arvaaminen on.
- Osa riveistä ei koske ketään perheenjäsentä erikseen (kotitalousasiat, muistiinpanot,
  koko perheen menot). Nekin ovat `unclear` — älä valitse ketään vain siksi että jokin on
  valittava.

Vastaa pelkällä JSON-oliolla, ei muuta tekstiä:
{"henkilot": ["Nimi"], "status": "ok"}

Jos et tiedä kenestä on kyse:
{"henkilot": [], "status": "unclear"}
