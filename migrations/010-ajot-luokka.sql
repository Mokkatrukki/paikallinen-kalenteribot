-- T62 (SPEC V6): kuva-ajon näkyvä luokka ja uudelleenajon side ajoriville.
--
-- **Miksi luokka kantaan eikä vain paluuarvoon.** §V47 vaatii että kuva-ajo päättyy täsmälleen
-- yhteen kolmesta näkyvästä luokasta. Luokka syntyy ajokerroksessa (`src/kuva-ajo.ts`) ja
-- kulki tähän asti vain prosessimuistissa (`jono.otaViimeisin()`): sivun uudelleenlataus tai
-- palvelimen restart hävitti sen, jolloin epäonnistunut ajo näytti virrassa samalta kuin
-- onnistunut — ja "en saanut tästä irti" muuttui hiljaiseksi tyhjäksi (§C8). Tila kuuluu
-- kantaan, ei muuttujaan (§C5).
--
-- Nullable, oletus NULL = tekstiajo (tai kuva-ajo ennen tätä migraatiota). Tekstipolku ei
-- kirjoita tähän mitään.
ALTER TABLE ajot ADD COLUMN kuva_luokka TEXT;

-- Uudelleenajo osoittaa alkuperäiseen ajoon: **sama kuva, uusi ajo** (§C4 — yksi kuva = yksi
-- ajo; uudelleenajo ei ole saman ajon jatke vaan oma rivinsä omalla lopputuloksellaan).
-- Side on se mikä kertoo virralle että vanhaan epäonnistumiseen ei enää tarjota nappia:
-- ilman sitä jokainen epäonnistunut rivi kantaisi ikuisesti oman "Yritä uudelleen" -nappinsa
-- ja ihminen ajaisi saman kuvan vahingossa monta kertaa.
ALTER TABLE ajot ADD COLUMN uudelleen_ajosta INTEGER REFERENCES ajot(id);
