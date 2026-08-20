-- T18: nimimuodon lähde.
--
-- `henkilo_piirteet` on kantanut `lahde`a alusta asti, `henkilo_aliakset` ei — joten T11:n jälkeen
-- mallin itse lisäämä lempinimi ei erottunut siemenen omasta. §V9:n kysymys "mitä me tiesimme
-- ennen kuin malli arvasi" oli vastattavissa piirteistä muttei nimistä.
--
-- Oletus on `'siemen'`. Se pitää paikkansa tässä repossa — tuotantokantaa ei vielä ole, joten
-- yhtään mallin kirjoittamaa aliasriviä ei ole olemassa migraation ajohetkellä. Jos tämä
-- migraatio ajetaan joskus kantaan johon T11:n ja T18:n VÄLISSÄ on kirjoitettu aliaksia, ne
-- merkitään väärin siemeneksi eikä eroa voi jälkikäteen päätellä: silloin rivit on korjattava
-- käsin ennen ajoa. Oletus on siis valinta, ei havainto.
ALTER TABLE henkilo_aliakset ADD COLUMN lahde TEXT NOT NULL DEFAULT 'siemen'
	CHECK (lahde IN ('siemen', 'tarkennus', 'korjaus'));

CREATE INDEX IF NOT EXISTS idx_henkilo_aliakset_lahde ON henkilo_aliakset (lahde);
