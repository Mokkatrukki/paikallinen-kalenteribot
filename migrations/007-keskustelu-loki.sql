-- T31: keskustelu, ajot ja loki.
--
-- **Miksi kolme taulua eikä yksi.** Keskustelu on ihmiselle näytettävä virta, loki on koneen
-- jälki, ajo on niiden yhteinen elinkaari. Ne suodattuvat eri kysymyksillä ("mitä minulle
-- sanottiin" vs "miksi tämä ei toiminut") ja kasvavat eri tahtiin: yksi ajo tuottaa muutaman
-- keskustelurivin ja kymmeniä lokirivejä. Yhdessä taulussa chat-kysely joutuisi skannaamaan
-- lokin läpi joka latauksella.
--
-- `syotteet` säilyy eikä sitä korvata: se on **mallin näkemä** raaka syöte (evalit ja
-- korjausmuisti lukevat sitä), `keskustelu` on **ihmisen näkemä** virta.

-- ── Ajot ────────────────────────────────────────────────────────────────────
-- Ajon elinkaari kannassa, ei prosessimuistissa (§C5). Ennen tätä ajon aikana lähetetty viesti
-- katosi muuttujaan (§R86c) ja kesken kaatunut ajo katosi kokonaan prosessin mukana.
CREATE TABLE IF NOT EXISTS ajot (
	id          INTEGER PRIMARY KEY AUTOINCREMENT,
	-- Ihmisen lähettämä teksti sellaisenaan. Sama teksti menee `syotteet`iin kun ajo alkaa;
	-- tässä se on jotta jonossa odottava ajo tietää mitä sen pitää ajaa.
	teksti      TEXT NOT NULL,
	-- Lopputila on pakollinen: hiljainen ikuinen 'kesken' on pahempi kuin näkyvä katkos (§V16).
	-- `katkesi` = prosessi kuoli kesken ajon ja käynnistys merkitsi rivin (T32).
	tila        TEXT NOT NULL DEFAULT 'jonossa'
	              CHECK (tila IN ('jonossa', 'kesken', 'valmis', 'kaatui', 'katkesi')),
	-- Kevyt portti: kirjoitusvirhe tilassa jättäisi ajon jonoon ikuisesti eikä mikään kertoisi.
	luotu_at    TEXT NOT NULL DEFAULT (datetime('now')),
	alkoi_at    TEXT,
	paattyi_at  TEXT,
	-- Virhe ihmisluettavana; säilyy rivillä eikä katoa stdoutiin jota kukaan ei lue (§R84).
	virhe       TEXT
);

-- Jonon nosto: "vanhin jonossa oleva". Ilman tätä jokainen nosto skannaa koko ajohistorian.
CREATE INDEX IF NOT EXISTS idx_ajot_tila ON ajot (tila, id);

-- ── Keskustelu ──────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS keskustelu (
	id        INTEGER PRIMARY KEY AUTOINCREMENT,
	-- NULL sallittu: `jarjestelma`-rivi voi syntyä ilman ajoa (esim. "palvelu käynnistyi").
	-- CASCADE: kun ajo poistetaan, sen puheenvuorot poistuvat mukana — puolikas keskustelu
	-- jossa kysymys on ilman ajoa olisi ihmiselle valhe siitä mitä tapahtui.
	ajo_id    INTEGER REFERENCES ajot (id) ON DELETE CASCADE,
	rooli     TEXT NOT NULL
	            CHECK (rooli IN ('ihminen', 'malli', 'kysymys', 'vastaus', 'jarjestelma')),
	teksti    TEXT NOT NULL,
	luotu_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Chat-näkymän kysely: aikajärjestys. `id` on tie-break, koska datetime('now') on
-- sekunnin tarkkuudella ja saman sekunnin rivit menisivät muuten satunnaiseen järjestykseen.
CREATE INDEX IF NOT EXISTS idx_keskustelu_aika ON keskustelu (luotu_at, id);
CREATE INDEX IF NOT EXISTS idx_keskustelu_ajo ON keskustelu (ajo_id, id);

-- ── Loki ────────────────────────────────────────────────────────────────────
-- Rakenteinen rivi jota voi suodattaa, ei tekstiä jota pitää grepata palvelimelta (§C3).
CREATE TABLE IF NOT EXISTS loki (
	id         INTEGER PRIMARY KEY AUTOINCREMENT,
	aika       TEXT NOT NULL DEFAULT (datetime('now')),
	taso       TEXT NOT NULL CHECK (taso IN ('debug', 'info', 'varoitus', 'virhe')),
	-- Mistä moduulista, esim. 'sivu', 'vienti', 'ajojono'. Vapaa teksti: uusi kutsupolku ei
	-- saa vaatia migraatiota.
	lahde      TEXT NOT NULL,
	viesti     TEXT NOT NULL,
	-- Rakenteinen lisätieto JSONina (tapahtuma_id, statuskoodi, kesto…). Ei pakotettua muotoa:
	-- loki on havainto, ei rajapinta.
	data_json  TEXT,
	-- SET NULL eikä CASCADE: ajon poisto ei saa hävittää konejälkeä siitä mitä tapahtui.
	-- Tämä on tarkoituksellinen ero keskusteluun — se on kertomus, tämä on todiste.
	ajo_id     INTEGER REFERENCES ajot (id) ON DELETE SET NULL
);

-- `/loki`-näkymä: uusin ensin, suodatus tasolla ja lähteellä. `id DESC` riittää
-- aikajärjestykseen (AUTOINCREMENT kasvaa monotonisesti) eikä kärsi sekuntitarkkuudesta.
CREATE INDEX IF NOT EXISTS idx_loki_uusin ON loki (id DESC);
CREATE INDEX IF NOT EXISTS idx_loki_taso ON loki (taso, id DESC);
CREATE INDEX IF NOT EXISTS idx_loki_lahde ON loki (lahde, id DESC);
-- Ajo-id linkittää lokirivin keskusteluun: "mitä koneessa tapahtui tämän viestin aikana".
CREATE INDEX IF NOT EXISTS idx_loki_ajo ON loki (ajo_id, id);
