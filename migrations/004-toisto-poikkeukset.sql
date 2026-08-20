-- T19: toistuvan sarjan **yhden kerran** poikkeus.
--
-- Poikkeus ei ole oma tapahtumansa vaan sarjan yksi kerta joka käyttäytyy toisin. Siksi se on
-- rivi `tapahtumat`-taulussa joka **viittaa sarjaan** eikä irrallinen tapahtuma: ICS:ssä sillä on
-- sarjan UID ja `RECURRENCE-ID`, ja jos se olisi oma tapahtumansa, kalenteriasiakas näyttäisi
-- sekä alkuperäisen kerran että siirretyn (§R15:n duplikaattivika uudessa muodossa).
--
-- `poikkeus_pvm` on se **alkuperäinen** esiintymä jota rivi korvaa (`YYYY-MM-DD` tai
-- `YYYY-MM-DDTHH:MM`), ei uusi aika — uusi aika on rivin oma `alku`. RECURRENCE-ID viittaa
-- määritelmällisesti siihen kertaan joka sarjasta poistuu, ja ilman tätä erottelua siirretty
-- kerta ei olisi liitettävissä takaisin sarjaansa.
ALTER TABLE tapahtumat ADD COLUMN sarja_id INTEGER REFERENCES tapahtumat (id) ON DELETE CASCADE;
ALTER TABLE tapahtumat ADD COLUMN poikkeus_pvm TEXT;
-- Peruttu kerta (`EXDATE`) vs. siirretty kerta (`RECURRENCE-ID`). Peruttu rivi säilyy kannassa
-- eikä sitä poisteta: "tämä kerta on peruttu" on tieto, ja poistettu rivi olisi vain puuttuva
-- tieto josta ei erota perumista siitä ettei kertaa koskaan käsitelty.
ALTER TABLE tapahtumat ADD COLUMN peruttu INTEGER NOT NULL DEFAULT 0;

-- Sama kerta ei voi olla poikkeus kahdesti. Ilman tätä toistettu siirtopyyntö tuottaisi kaksi
-- poikkeusriviä samalle esiintymälle, ja ICS:ssä sarjalla olisi kaksi RECURRENCE-ID:tä samaan
-- aikaan — asiakas valitsisi niistä itse, eli lopputulos riippuisi asiakkaasta.
CREATE UNIQUE INDEX IF NOT EXISTS idx_tapahtumat_poikkeus ON tapahtumat (sarja_id, poikkeus_pvm)
WHERE sarja_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tapahtumat_sarja ON tapahtumat (sarja_id);

-- ── Rakenteelliset rajoitteet ────────────────────────────────────────────────
-- Samasta syystä kuin §V11:n loppuehtotrigger: rajoite kannassa pätee myös sille
-- kirjoituspolulle jota ei vielä ole olemassa.

-- 1. Poikkeus ilman korvattavaa kertaa on merkityksetön, ja `poikkeus_pvm` ilman sarjaa on
--    orpo tieto joka ei viittaa mihinkään.
CREATE TRIGGER IF NOT EXISTS tapahtumat_poikkeus_pari_insert
BEFORE INSERT ON tapahtumat
WHEN ((NEW.sarja_id IS NOT NULL) + (NEW.poikkeus_pvm IS NOT NULL)) = 1
BEGIN
	SELECT RAISE(ABORT, 'poikkeus vaatii sekä sarja_id:n että poikkeus_pvm:n');
END;

CREATE TRIGGER IF NOT EXISTS tapahtumat_poikkeus_pari_update
BEFORE UPDATE ON tapahtumat
WHEN ((NEW.sarja_id IS NOT NULL) + (NEW.poikkeus_pvm IS NOT NULL)) = 1
BEGIN
	SELECT RAISE(ABORT, 'poikkeus vaatii sekä sarja_id:n että poikkeus_pvm:n');
END;

-- 2. Poikkeus ei itse toistu. Toistuva poikkeus toistuvassa sarjassa on muoto jolle ICS:ssä ei
--    ole vastinetta, joten se estetään ennen kuin sitä voi kirjoittaa.
CREATE TRIGGER IF NOT EXISTS tapahtumat_poikkeus_ei_toistu
BEFORE INSERT ON tapahtumat
WHEN NEW.sarja_id IS NOT NULL AND NEW.toisto_saanto IS NOT NULL
BEGIN
	SELECT RAISE(ABORT, 'poikkeus ei voi itse olla toistuva');
END;

-- 3. Sarjaksi kelpaa vain **toistuva** tapahtuma. Viittaus kertatapahtumaan tuottaisi ICS:ään
--    RECURRENCE-ID:n sarjalle jota ei ole.
CREATE TRIGGER IF NOT EXISTS tapahtumat_poikkeus_kohde_toistuva
BEFORE INSERT ON tapahtumat
WHEN NEW.sarja_id IS NOT NULL
 AND (SELECT toisto_saanto FROM tapahtumat WHERE id = NEW.sarja_id) IS NULL
BEGIN
	SELECT RAISE(ABORT, 'poikkeus voi viitata vain toistuvaan tapahtumaan');
END;

-- 4. `peruttu` on poikkeuksen ominaisuus. Peruttu kertatapahtuma poistetaan tai jätetään
--    luomatta; se ei tarvitse lippua, ja lipun salliminen tekisi kahdesta eri asiasta yhden
--    epäselvän kentän.
CREATE TRIGGER IF NOT EXISTS tapahtumat_peruttu_vain_poikkeus
BEFORE INSERT ON tapahtumat
WHEN NEW.peruttu <> 0 AND NEW.sarja_id IS NULL
BEGIN
	SELECT RAISE(ABORT, 'peruttu koskee vain sarjan poikkeusta');
END;
