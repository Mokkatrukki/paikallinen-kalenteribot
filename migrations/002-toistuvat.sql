-- T17: toistuvat tapahtumat.
--
-- Toistosääntö talletetaan RRULE:n osina eikä valmiina merkkijonona: `toisto_saanto` on
-- toistuvuus ilman loppuehtoa (`FREQ=WEEKLY;BYDAY=SA`), loppuehto omissa sarakkeissaan. Näin
-- kanta voi vaatia loppuehdon rakenteellisesti — valmiissa RRULE-merkkijonossa "UNTIL puuttuu"
-- olisi vain merkkijonon sisältöä, jota mikään rajoite ei näe.
ALTER TABLE tapahtumat ADD COLUMN toisto_saanto TEXT;
-- Viimeinen päivä johon toisto ulottuu (`YYYY-MM-DD`), TAI toistokertojen määrä. Täsmälleen
-- toinen, ei kumpikaan yhtä aikaa eikä kumpaakaan puuttumaan — ks. triggerit alla.
ALTER TABLE tapahtumat ADD COLUMN toisto_loppu_pvm TEXT;
ALTER TABLE tapahtumat ADD COLUMN toisto_kerrat INTEGER;

-- **Ikuinen toistuva tapahtuma on mahdoton kirjoittaa** (§V10). Toistuva ilman loppua ei ole
-- epätarkkuus vaan tapahtuma joka täyttää kalenterin loputtomiin, ja se on pahempi virhe kuin
-- kysyminen. Rajoite on kannassa eikä vain koodissa, koska se koskee jokaista kirjoituspolkua —
-- myös sitä joka kirjoitetaan ensi vuonna.
CREATE TRIGGER IF NOT EXISTS tapahtumat_toisto_loppuehto_insert
BEFORE INSERT ON tapahtumat
WHEN NEW.toisto_saanto IS NOT NULL
 AND ((NEW.toisto_loppu_pvm IS NOT NULL) + (NEW.toisto_kerrat IS NOT NULL)) <> 1
BEGIN
	SELECT RAISE(ABORT, 'toistuvalla tapahtumalla on oltava tasan yksi loppuehto');
END;

CREATE TRIGGER IF NOT EXISTS tapahtumat_toisto_loppuehto_update
BEFORE UPDATE ON tapahtumat
WHEN NEW.toisto_saanto IS NOT NULL
 AND ((NEW.toisto_loppu_pvm IS NOT NULL) + (NEW.toisto_kerrat IS NOT NULL)) <> 1
BEGIN
	SELECT RAISE(ABORT, 'toistuvalla tapahtumalla on oltava tasan yksi loppuehto');
END;

-- Loppuehto ilman toistoa on nonsense samalla tavalla, ja se paljastaa kirjoitusvirheen
-- kutsupolulla ennen kuin rivi on kannassa.
CREATE TRIGGER IF NOT EXISTS tapahtumat_toisto_orpo_loppuehto
BEFORE INSERT ON tapahtumat
WHEN NEW.toisto_saanto IS NULL
 AND (NEW.toisto_loppu_pvm IS NOT NULL OR NEW.toisto_kerrat IS NOT NULL)
BEGIN
	SELECT RAISE(ABORT, 'loppuehto ilman toistosääntöä');
END;

CREATE INDEX IF NOT EXISTS idx_tapahtumat_toisto ON tapahtumat (toisto_saanto);
