-- 001 — V1:n alkuskeema (SPEC §T T1).
-- Kanta on totuus (VISION §C2). Aikaleimat ISO-8601 tekstinä, aikavyöhyke hoidetaan
-- esitysrajalla (ICS), ei kannassa.
-- Vain lisääviä muutoksia: tätä tiedostoa ei muokata jälkikäteen, uusi asia = uusi migraatio.

-- Perhe on dataa, ei koodia (VISION §C7).
-- Ei paivakoti/koulu/ryhma-sarakkeita: ne ovat piirteitä, ks. henkilo_piirteet. Kiinteä sarake
-- ei venyisi kahteen harrastukseen eikä uuteen piirrelajiin ilman migraatiota.
CREATE TABLE IF NOT EXISTS henkilot (
	id            INTEGER PRIMARY KEY AUTOINCREMENT,
	nimi          TEXT NOT NULL UNIQUE,
	rooli         TEXT NOT NULL CHECK (rooli IN ('lapsi', 'aikuinen')),
	syntymaaika   TEXT,
	aktiivinen    INTEGER NOT NULL DEFAULT 1 CHECK (aktiivinen IN (0, 1)),
	luotu_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Henkilön piirteet: päiväkoti, koulu, ryhmä, harrastus, joukkue, hoitopaikka.
--
-- Tämä on erillään aliaksista tarkoituksella. Vanhassa botissa molemmat olivat samassa
-- taulussa `UNIQUE(alias)`-rajoitteella, jolloin "päiväkoti" saattoi kuulua vain yhdelle
-- henkilölle — se meni Aatokselle, ja Nelli (myös päiväkodissa) jäi tunnistumatta kokonaan:
-- 0 tapahtumaa 54:stä. Ks. SPEC §R13.
--
-- Piirre EI tunnista henkilöä, se RAJAA ehdokasjoukkoa: "päiväkoti" → {Aatos, Nelli}.
-- Siksi tässä ei ole eikä saa olla globaalia uniikkiutta arvon yli.
CREATE TABLE IF NOT EXISTS henkilo_piirteet (
	id          INTEGER PRIMARY KEY AUTOINCREMENT,
	henkilo_id  INTEGER NOT NULL REFERENCES henkilot(id) ON DELETE CASCADE,
	laji        TEXT NOT NULL CHECK (laji IN ('paivakoti', 'koulu', 'ryhma', 'luokka', 'harrastus', 'joukkue', 'hoitopaikka')),
	arvo        TEXT NOT NULL,
	arvo_norm   TEXT NOT NULL,
	-- mistä tieto tuli: siemenessä annettu, ihmisen tarkennus chatissa, vai korjaus
	lahde       TEXT NOT NULL DEFAULT 'siemen' CHECK (lahde IN ('siemen', 'tarkennus', 'korjaus')),
	luotu_at    TEXT NOT NULL DEFAULT (datetime('now')),
	UNIQUE (henkilo_id, laji, arvo_norm)
);
CREATE INDEX IF NOT EXISTS idx_henkilo_piirteet_norm ON henkilo_piirteet (arvo_norm);
CREATE INDEX IF NOT EXISTS idx_henkilo_piirteet_laji ON henkilo_piirteet (laji);

-- VAIN nimimuodot: lempinimet, taivutukset, kirjoitusvirheet (Nelli / Nellillä / Nellin / Nelli).
-- Kontekstisanat ("päiväkoti", "kuuset", "koulu") EIVÄT kuulu tänne — ne ovat piirteitä.
-- Aliasosuma on vahva ehdokas, piirreosuma vain rajaus. Vanha botti sekoitti nämä.
CREATE TABLE IF NOT EXISTS henkilo_aliakset (
	id          INTEGER PRIMARY KEY AUTOINCREMENT,
	henkilo_id  INTEGER NOT NULL REFERENCES henkilot(id) ON DELETE CASCADE,
	alias       TEXT NOT NULL,
	-- normalisoitu hakumuoto (pienaakkoset); ehdokashaku osuu tähän, ei alkuperäiseen
	alias_norm  TEXT NOT NULL,
	laji        TEXT NOT NULL DEFAULT 'taivutus' CHECK (laji IN ('lempinimi', 'taivutus', 'kirjoitusvirhe')),
	UNIQUE (henkilo_id, alias_norm)
);
CREATE INDEX IF NOT EXISTS idx_henkilo_aliakset_norm ON henkilo_aliakset (alias_norm);

CREATE TABLE IF NOT EXISTS paikat (
	id        INTEGER PRIMARY KEY AUTOINCREMENT,
	nimi      TEXT NOT NULL UNIQUE,
	laji      TEXT,
	osoite    TEXT,
	luotu_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS paikka_aliakset (
	id         INTEGER PRIMARY KEY AUTOINCREMENT,
	paikka_id  INTEGER NOT NULL REFERENCES paikat(id) ON DELETE CASCADE,
	alias      TEXT NOT NULL,
	alias_norm TEXT NOT NULL,
	UNIQUE (paikka_id, alias_norm)
);
CREATE INDEX IF NOT EXISTS idx_paikka_aliakset_norm ON paikka_aliakset (alias_norm);

-- Raaka sisääntullut teksti sellaisenaan. Alkuperäistä ei koskaan yliajeta normalisoidulla —
-- evalit ja korjausmuisti tarvitsevat raakaa.
CREATE TABLE IF NOT EXISTS syotteet (
	id           INTEGER PRIMARY KEY AUTOINCREMENT,
	teksti       TEXT NOT NULL,
	lahde        TEXT NOT NULL,
	saapunut_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Jokainen Gemma-kutsu auditoidaan (CLAUDE.md kova sääntö, SPEC §C8). Täyttö tulee T4:ssä.
CREATE TABLE IF NOT EXISTS gemma_kutsut (
	id                INTEGER PRIMARY KEY AUTOINCREMENT,
	syote_id          INTEGER REFERENCES syotteet(id) ON DELETE SET NULL,
	rooli             TEXT NOT NULL,
	prompt            TEXT NOT NULL,
	vastaus           TEXT,
	prompt_tokenit    INTEGER,
	completion_tokenit INTEGER,
	kesto_ms          INTEGER,
	yritykset         INTEGER NOT NULL DEFAULT 1,
	ok                INTEGER NOT NULL CHECK (ok IN (0, 1)),
	virhe             TEXT,
	kutsuttu_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gemma_kutsut_at ON gemma_kutsut (kutsuttu_at);

-- Ainoa kirjoituspolku kulkee koodiportin läpi (SPEC §V1).
-- laji: ajallinen (alku+loppu) / koko_paiva / monipaivainen.
CREATE TABLE IF NOT EXISTS tapahtumat (
	id             INTEGER PRIMARY KEY AUTOINCREMENT,
	otsikko        TEXT NOT NULL,
	laji           TEXT NOT NULL CHECK (laji IN ('ajallinen', 'koko_paiva', 'monipaivainen')),
	alku           TEXT NOT NULL,
	loppu          TEXT,
	paikka_id      INTEGER REFERENCES paikat(id) ON DELETE SET NULL,
	kuvaus         TEXT,
	-- miksi tämä tapahtuma on tässä: vastattavissa kannasta, ei lokeja kaivamalla
	syote_id       INTEGER REFERENCES syotteet(id) ON DELETE SET NULL,
	gemma_kutsu_id INTEGER REFERENCES gemma_kutsut(id) ON DELETE SET NULL,
	luotu_at       TEXT NOT NULL DEFAULT (datetime('now')),
	muokattu_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_tapahtumat_alku ON tapahtumat (alku);

-- Liitostaulu: yksi tapahtuma voi koskea useaa lasta ("Aatos ja Nelli hammashoitolaan").
CREATE TABLE IF NOT EXISTS tapahtuma_henkilot (
	tapahtuma_id INTEGER NOT NULL REFERENCES tapahtumat(id) ON DELETE CASCADE,
	henkilo_id   INTEGER NOT NULL REFERENCES henkilot(id) ON DELETE CASCADE,
	PRIMARY KEY (tapahtuma_id, henkilo_id)
);
CREATE INDEX IF NOT EXISTS idx_tapahtuma_henkilot_henkilo ON tapahtuma_henkilot (henkilo_id);

-- Arvokkain yksittäinen datapiste sovelluksessa (VISION). Ei saa hukkua lokiin.
CREATE TABLE IF NOT EXISTS korjaukset (
	id             INTEGER PRIMARY KEY AUTOINCREMENT,
	syote_id       INTEGER REFERENCES syotteet(id) ON DELETE SET NULL,
	tapahtuma_id   INTEGER REFERENCES tapahtumat(id) ON DELETE SET NULL,
	vaara_tulkinta TEXT NOT NULL,
	oikea_tulkinta TEXT NOT NULL,
	korjattu_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
