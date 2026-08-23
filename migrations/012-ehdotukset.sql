-- T69 (SPEC V6, §C3): kuvasta syntynyt kuittaamaton rivi omaan tauluunsa.
--
-- **Miksi oma taulu eikä `tapahtumat.tila`-sarake** (käyttäjän päätös 2026-08-23). §V37 vaatii
-- ettei kuvasta syntynyt rivi näy ICS-feedissä eikä muistutuksissa ennen ihmisen kuittausta.
-- Sarakkeena se olisi suodatinsääntö (`WHERE tila = 'vahvistettu'`) jonka jokainen nykyinen ja
-- **jokainen tuleva** kysely pitää muistaa — ja unohtuessaan se hajoaa hiljaa, kalenteriin
-- ilmestyvänä rivinä jota kukaan ei ole hyväksynyt. Omana tauluna invariantti pitää
-- rakenteesta: `SELECT ... FROM tapahtumat` ei voi palauttaa ehdotusta millään suodattimella.
-- Hinta on tiedossa ja hyväksytty: kuittaus on kopiointi tauluun toiseen (T55).
--
-- **Kentät ovat mallin kentät, eivät kalenterin kentät.** Sarakkeet vastaavat
-- `JulisteTapahtumaSkeema`a (`src/gemma.ts`) — sitä muotoa jonka T57 ja T68 mittasivat. Jos
-- ehdotus talletettaisiin valmiiksi kalenterin muotoon, koodin pitäisi tulkita mallin vastaus
-- (kokopaiva + toistuu → laji) ennen kuin ihminen on nähnyt sitä, ja se tulkinta olisi
-- mittaamaton koodiportti kirjoituspolun keskellä (§C2). Tulkinta tehdään kuittaushetkellä.
--
-- **Tavuja ei kirjoiteta kantaan** (§V46, §V48): kuva elää levyllä `kuvat/`-hakemistossa ja
-- rivi kantaa vain viitteen — polku, tiiviste, koko.

CREATE TABLE IF NOT EXISTS ehdotukset (
	id                INTEGER PRIMARY KEY AUTOINCREMENT,

	-- Alkuperä: mistä ajosta ja mistä kuvasta tämä tuli. `ON DELETE SET NULL` eikä CASCADE:
	-- ehdotus (ja etenkin hylätty ehdotus) on oma datapisteensä joka ei saa kadota sen mukana
	-- mistä se syntyi.
	ajo_id            INTEGER REFERENCES ajot(id) ON DELETE SET NULL,
	kuva_polku        TEXT,
	kuva_sha256       TEXT,
	kuva_tavuja       INTEGER,
	-- "Miksi tämä ehdotus on tässä" vastattavissa kannasta, ei lokeja kaivamalla (sama side
	-- kuin `tapahtumat.gemma_kutsu_id`, migraatio 001).
	gemma_kutsu_id    INTEGER REFERENCES gemma_kutsut(id) ON DELETE SET NULL,

	-- ── Mallin lukema, sellaisena kuin se luki sen ──
	otsikko           TEXT NOT NULL,
	-- Jokainen aidosti puuttuva kenttä on nullable, koska §V44 vaatii että puute kirjoitetaan
	-- `null`:iksi. NOT NULL tässä pakottaisi keksimään arvon juuri siihen kohtaan jossa mallin
	-- rehellisyys mitattiin (T57: 0/72 keksittyä loppupäivää).
	alku              TEXT,
	loppu             TEXT,
	paikka            TEXT,
	-- Kenelle ehdotus kuuluu (T68). Tulee ihmisen saatteesta, ei julisteesta. Teksti eikä
	-- `henkilot(id)`: malli palauttaa nimen, ja nimen sitominen riviin on tulkinta joka kuuluu
	-- kuittaukseen (T55) — ja §B69:n mukaan ihmisen pitää voida lisätä henkilö käsin, joten
	-- tyhjä kenttä on tavallinen tila eikä puuttuva viite.
	henkilo           TEXT,
	kokopaiva         INTEGER CHECK (kokopaiva IS NULL OR kokopaiva IN (0, 1)),
	toistuu           TEXT,
	viikonpaiva       TEXT,
	ensimmainen_kerta TEXT,
	toisto_loppu      TEXT,
	-- Avoimet kysymykset JSON-listana (§C7, §V44). Kysymys ei tee ehdotuksesta virheellistä —
	-- se on se mitä T56 näyttää ihmiselle täytettäväksi.
	kysymykset        TEXT,
	-- Mallin rivi sellaisenaan JSONina. `JulisteTapahtumaSkeema` on `looseObject` juuri siksi
	-- ettei tuntematon kenttä katoaisi hiljaa; sarakkeisiin poimittu osajoukko tekisi saman
	-- katoamisen kannassa. Raaka rivi on myös se mitä hylkäysmuisti oikeasti tarvitsee: "mitä
	-- malli luki" ei ole sama asia kuin "mitä me osasimme siitä tallettaa".
	raaka             TEXT,

	-- ── Elinkaari ──
	-- Hylkäys **ei poista riviä** (VISION: korjausmuisti on arvokkain yksittäinen datapiste).
	-- Hylätty ehdotus säilyttää sen mitä malli luki, ja on siksi se aineisto josta prompti
	-- korjataan myöhemmin.
	tila              TEXT NOT NULL DEFAULT 'avoin'
	                  CHECK (tila IN ('avoin', 'kuitattu', 'hylatty')),
	-- Ei-null vain kuitatulla: se rivi joka tästä ehdotuksesta syntyi kalenteriin (T55).
	tapahtuma_id      INTEGER REFERENCES tapahtumat(id) ON DELETE SET NULL,

	luotu_at          TEXT NOT NULL DEFAULT (datetime('now')),
	ratkaistu_at      TEXT
);

-- Kuittausnäkymä (T56) kysyy aina "avoimet aikajärjestyksessä".
CREATE INDEX IF NOT EXISTS idx_ehdotukset_tila ON ehdotukset (tila, alku);
-- Virta näyttää yhden ajon tuottamat ehdotukset (T55/T56), ja duplikaattitooli (T70) lukee
-- avoimia ehdotuksia ajoriveittäin.
CREATE INDEX IF NOT EXISTS idx_ehdotukset_ajo ON ehdotukset (ajo_id);
