-- T22: kalenteribackendin synkkatila + tapahtuman lähde.
--
-- **Miksi oma taulu eikä sarake `tapahtumat`issa.** Backendejä voi olla useita rinnakkain
-- (Google nyt, mahdollisesti Apple/CalDAV myöhemmin, §C2), ja tapahtuma ei omista minkään pilven
-- id:tä — se on *suhde* tapahtuman ja yhden backendin välillä. Sarakkeina tämä olisi
-- `google_id`, `apple_id`, `caldav_id`, ja jokainen uusi backend olisi migraatio + jokainen
-- vientipolku tietäisi kaikkien muiden sarakkeista.
CREATE TABLE IF NOT EXISTS kalenteri_synkka (
	id           INTEGER PRIMARY KEY AUTOINCREMENT,
	tapahtuma_id INTEGER NOT NULL REFERENCES tapahtumat (id) ON DELETE CASCADE,
	-- Mikä backend, esim. 'gcal'. Vapaa teksti: uusi backend ei saa vaatia migraatiota.
	backend      TEXT NOT NULL,
	-- Backendin oma tunnus. NULL = riviä ei ole vielä luotu sinne (jonossa ensimmäistä vientiä).
	ulkoinen_id  TEXT,
	-- NULL = jonossa. Ei-NULL = viety tällä hetkellä. §V16 lukee tätä: tapahtuma on joko viety
	-- tai näkyy jonossa — hiljainen hävikki on se vika jota vastaan koko taulu on olemassa.
	viety_at     TEXT,
	-- Viimeisin vientivirhe ihmisluettavana. Säilyy onnistumiseen asti (sivu näyttää tämän).
	virhe        TEXT,
	luotu_at     TEXT NOT NULL DEFAULT (datetime('now')),
	muokattu_at  TEXT
);

-- Yksi tapahtuma ↔ yksi rivi per backend. Ilman tätä uudelleenvienti tekisi toisen rivin ja
-- kalenteriin jäisi orpo tapahtuma jota mikään ei enää päivitä.
CREATE UNIQUE INDEX IF NOT EXISTS idx_synkka_tapahtuma_backend
	ON kalenteri_synkka (tapahtuma_id, backend);

-- Sama ulkoinen id ei voi osoittaa kahteen tapahtumaan. Tämä on **tuonnin** idempotenssiavain
-- (T23): toinen tuontiajo löytää rivin eikä luo tapahtumaa uudestaan. Osittainen indeksi, koska
-- NULL = "ei vielä viety" ja niitä on monta.
CREATE UNIQUE INDEX IF NOT EXISTS idx_synkka_ulkoinen
	ON kalenteri_synkka (backend, ulkoinen_id) WHERE ulkoinen_id IS NOT NULL;

-- Jonon luku: "mitä on viemättä".
CREATE INDEX IF NOT EXISTS idx_synkka_jono ON kalenteri_synkka (backend, viety_at);

-- ── Tapahtuman lähde ────────────────────────────────────────────────────────
-- Sama periaate kuin §V9:n `lahde` perhetiedossa: kun tuonti sekoittuu mallin tuottamaan
-- dataan, kysymys "mitä me tiesimme ennen tuontia" ei ole enää vastattavissa. Tuotu rivi on
-- vanhan järjestelmän *dataa*, ei tämän järjestelmän päättelyä, eikä sitä saa lukea todisteena
-- siitä että malli osasi jotain.
ALTER TABLE tapahtumat ADD COLUMN lahde TEXT NOT NULL DEFAULT 'agentti'
	CHECK (lahde IN ('agentti', 'tuonti-gcal', 'kasin'));
