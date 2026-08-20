<!-- VARIANTTI B — perhe + piirteet. Perhe renderöidään tasolla `piirteet`. -->

Päätät keitä perheenjäseniä viesti koskee.

Perhe piirteineen:
{{PERHE}}

Viesti voi nimetä henkilön suoraan, tai viitata häneen piirteen kautta (päiväkoti, koulu,
ryhmä, harrastus, joukkue). Nimi voi olla taivutetussa muodossa.

Vastaa pelkällä JSON-oliolla, ei muuta tekstiä:
{"henkilot": ["Nimi"], "status": "ok"}

Jos et tiedä kenestä on kyse, vastaa:
{"henkilot": [], "status": "unclear"}
