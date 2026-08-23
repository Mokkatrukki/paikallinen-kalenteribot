-- T61 (SPEC V6): kuvaviite ajoriville.
--
-- **Miksi sarake eikä `teksti`-sarakkeen sisään koodattu polku.** Jonossa odottavan kuva-ajon
-- pitää tietää mitä tiedostoa se ajaa. `teksti` on ihmiselle näytettävä rivi (`tilaRivi`,
-- `puheenvuoro` renderöivät sen sellaisenaan) — jos polku purettaisiin siitä regexillä
-- ajohetkellä, näyttötekstin sanamuodon muuttaminen rikkoisi ajon. Kone-kenttä kuuluu omaan
-- sarakkeeseensa ihmiskielisen rinnalle, ei sen sisään.
--
-- **Tavuja ei kirjoiteta kantaan** (§V48, sama sääntö kuin §V46 auditointitaulussa): kuva elää
-- levyllä `kuvat/`-hakemistossa (gitignoroitu, §T51) ja kanta kantaa vain viitteen. Base64-möykky
-- tekisi `ajot`ista lukukelvottoman ja kasvattaisi kannan kuvien kokoiseksi.
--
-- **Nullable, oletus NULL** = tavallinen tekstiajo. Olemassa olevat rivit eivät muutu eikä
-- tekstipolku tiedä tästä mitään.

-- Polku levylle, **repojuureen suhteellinen** (`kuvat/<sha256>.<pääte>`). Suhteellinen eikä
-- absoluuttinen, jotta kanta ei kanna kotihakemistopolkua ja jotta työhakemiston siirto ei
-- orvoksi jonossa odottavia ajoja.
ALTER TABLE ajot ADD COLUMN kuva_polku TEXT;

-- Tiiviste sitoo rivin niihin tavuihin jotka oikeasti tallennettiin (§R146): kuvakori pakkaa
-- uudelleen, joten sama kuva uudelleen ladattuna voi olla eri tavut. Myös tiedostonimen lähde:
-- kuva tallennetaan levylle sha256-nimellä.
ALTER TABLE ajot ADD COLUMN kuva_sha256 TEXT;

-- Koko tavuina. Ihmiselle "kuva oli liian iso" -tapauksen jälkipuinti, koneelle tarkistus.
ALTER TABLE ajot ADD COLUMN kuva_tavuja INTEGER;
