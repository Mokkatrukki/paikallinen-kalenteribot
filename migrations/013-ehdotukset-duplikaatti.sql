-- T70 (SPEC V6, §C4, §C8): mallin merkintä siitä että ehdotus on jo tiedossa.
--
-- **Oma sarake eikä pelkkä `raaka`-JSON**: raaka rivi säilyttää kentän jo nyt (looseObject),
-- mutta kuittausnäkymä (T56) ei voi näyttää *"tämä on jo kalenterissa"* kentästä jota se
-- joutuisi kaivamaan JSONista rivi kerrallaan — ja T71 mittaa juuri kahta eri suuretta,
-- tunnistiko malli duplikaatin ja merkitsikö se sen. Kumpikin on luettavissa vain jos
-- merkintä on rivillä sarakkeena.
--
-- **Duplikaatti ei ole tila** (`tila`-sarake pysyy `avoin`/`kuitattu`/`hylatty`): rivi jää
-- avoimeksi ja ihminen päättää, koska väärä duplikaatti on pahempi kuin puuttuva — se
-- hävittäisi rivin ihmisen näkemättä. Merkintä kertoo mitä malli ajatteli, ei mitä riville
-- tapahtuu.
--
-- Teksti eikä `REFERENCES tapahtumat(id)`: malli kirjoittaa viittauksen omin sanoin
-- ("tapahtuma 12", "ehdotus 7", tai rakenteisena JSONina), ja sen sitominen oikeaksi
-- vierasavaimeksi olisi koodin tekemä tulkinta mallin vastauksesta ennen kuin ihminen on
-- nähnyt sitä (§C2).

ALTER TABLE ehdotukset ADD COLUMN duplikaatti TEXT;
