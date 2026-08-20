-- T35: kuka perhetiedon rivin kirjasi + paikan pehmeä poisto.
--
-- **Miksi uusi sarake eikä `lahde`n arvojoukon laajennus.** `lahde` (migr. 001 ja 003) vastaa
-- kysymykseen *miksi* rivi syntyi: `siemen` / `tarkennus` (ihminen kertoi) / `korjaus` (ihminen
-- korjasi väärän tunnistuksen). §C6 kysyy eri asiaa: *kuka* rivin kirjasi — ihminen sivulta vai
-- malli toolilla. Ne ovat eri akselit: ihmisen sivulta tekemä korjaus ja mallin ajon aikana
-- tekemä korjaus ovat molemmat `lahde='korjaus'`, ja juuri se ero on se jonka T36 näyttää.
-- Yhdistettynä yhteen sarakkeeseen toinen tieto katoaisi.
--
-- **Backfillin peruste on havainto, ei oletus** (toisin kuin 003:n oletus, joka on siellä
-- kirjattu sellaiseksi): tähän asti perhetietoa ovat kirjoittaneet vain `kylvaPerhe` (siemen)
-- ja mallin toolit (`src/tools/perhe.ts`). Käsin kirjoitusta ei ole ollut olemassa — sen
-- rajapinta syntyy vasta tässä samassa taskissa. Siksi jokainen olemassa oleva
-- `tarkennus`/`korjaus`-rivi on agentin kirjaama, ja `siemen`-rivit ovat siemenen.
ALTER TABLE henkilot ADD COLUMN kirjaaja TEXT NOT NULL DEFAULT 'siemen'
	CHECK (kirjaaja IN ('siemen', 'kasin', 'agentti'));
ALTER TABLE henkilo_piirteet ADD COLUMN kirjaaja TEXT NOT NULL DEFAULT 'siemen'
	CHECK (kirjaaja IN ('siemen', 'kasin', 'agentti'));
ALTER TABLE henkilo_aliakset ADD COLUMN kirjaaja TEXT NOT NULL DEFAULT 'siemen'
	CHECK (kirjaaja IN ('siemen', 'kasin', 'agentti'));
ALTER TABLE paikat ADD COLUMN kirjaaja TEXT NOT NULL DEFAULT 'siemen'
	CHECK (kirjaaja IN ('siemen', 'kasin', 'agentti'));
ALTER TABLE paikka_aliakset ADD COLUMN kirjaaja TEXT NOT NULL DEFAULT 'siemen'
	CHECK (kirjaaja IN ('siemen', 'kasin', 'agentti'));

UPDATE henkilo_piirteet SET kirjaaja = 'agentti' WHERE lahde IN ('tarkennus', 'korjaus');
UPDATE henkilo_aliakset SET kirjaaja = 'agentti' WHERE lahde IN ('tarkennus', 'korjaus');

-- Paikan pehmeä poisto. `henkilot`illa lippu on ollut alusta asti; paikalta se puuttui.
-- Kova poisto ei kelpaa kummallekaan: `tapahtumat.paikka_id` on `ON DELETE SET NULL` (mennyt
-- tapahtuma menettäisi paikkansa) ja `tapahtuma_henkilot.henkilo_id` on `ON DELETE CASCADE`
-- (tapahtuma menettäisi henkilönsä). Poisto tarkoittaa siis "ei enää käytössä", ei "ei ole
-- koskaan ollut".
ALTER TABLE paikat ADD COLUMN aktiivinen INTEGER NOT NULL DEFAULT 1
	CHECK (aktiivinen IN (0, 1));
