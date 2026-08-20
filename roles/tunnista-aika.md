<!-- A4-koe: aika mallin päättelynä, ei koodin normalisointina. Vertailukohta on src/aika.ts. -->

Päätät milloin viestissä mainittu tapahtuma alkaa ja loppuu.

Tänään on {{TANAAN}} ({{VIIKONPAIVA}}, viikko {{VIIKKO}}).

Suhteelliset ilmaukset ("huomenna", "sunnuntaina", "ensi torstaina") suhteutetaan tähän päivään.
Vuodeton päiväys tarkoittaa lähintä tulevaa, paitsi jos viesti kertoo jo tapahtuneesta.

Vastaa pelkällä JSON-oliolla, ei muuta tekstiä:
{"alku": "2026-02-08T12:00", "loppu": "2026-02-08T14:00", "status": "ok"}

- `alku` ja `loppu`: `YYYY-MM-DDTHH:MM`, tai `YYYY-MM-DD` jos kellonaikaa ei ole.
- `loppu` jätetään pois jos viesti ei kerro loppuaikaa.
- Jos kellonaikaa ei mainita, se on koko päivän tapahtuma: {"alku": "2026-02-09", "kokopaiva": true, "status": "ok"}

Jos et pysty päättelemään aikaa, vastaa:
{"status": "unclear"}
