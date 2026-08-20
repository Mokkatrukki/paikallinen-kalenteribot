-- T26: poistot jotka pitää vielä viedä kalenteriin.
--
-- **Miksi oma taulu.** `kalenteri_synkka` on FK-cascadella kiinni tapahtumassa (migraatio 005),
-- eli kun tapahtuma poistetaan kannasta, sen ulkoinen id katoaa samassa hetkessä. Jos kalenteri
-- on juuri silloin alhaalla, rivi jäisi pilveen orpona eikä mikään enää tietäisi sen olemassa
-- olosta — täsmälleen se hiljainen hävikki jota §V16 kieltää, vain toiseen suuntaan.
--
-- Poistojonoon kirjoitetaan **ennen** kannan rivin poistoa. Rivi katoaa jonosta vasta kun
-- backend on vahvistanut poiston (tai kertonut ettei riviä enää ole).
CREATE TABLE IF NOT EXISTS kalenteri_poistojono (
	id           INTEGER PRIMARY KEY AUTOINCREMENT,
	-- Ei FK:ta tapahtumaan: koko taulun tarkoitus on elää tapahtuman poiston yli.
	backend      TEXT NOT NULL,
	ulkoinen_id  TEXT NOT NULL,
	-- Mitä poistettiin, ihmisluettavana. Sivu näyttää tämän: "Hiihto odottaa poistoa".
	otsikko      TEXT,
	virhe        TEXT,
	luotu_at     TEXT NOT NULL DEFAULT (datetime('now')),
	yritetty_at  TEXT
);

-- Sama poisto ei jonoudu kahdesti vaikka sivua klikattaisiin uudestaan.
CREATE UNIQUE INDEX IF NOT EXISTS idx_poistojono_ulkoinen
	ON kalenteri_poistojono (backend, ulkoinen_id);
