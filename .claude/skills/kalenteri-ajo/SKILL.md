---
name: kalenteri-ajo
description: Käyttöönoton ja ajossa pysymisen omistaja kalenteri-ja-huomio-appissa — systemd-yksiköt, portit, env-tiedosto repon ulkopuolella, käynnistys bootissa ja toipuminen kaatumisesta. Käytä kun kysytään "pistä sivu pyörimään", "pääsenkö tähän IP:llä", "käynnistyykö bootissa", "sivu on alhaalla", "miksi muutos ei näy selaimessa", "restarttaa palvelu", "deploy", "vaihdetaan kontti", "portti käytössä", "lisää ympäristömuuttuja", tai kun jokin pyörii vain terminaali-istunnon ajan. Ei omista sivun sisältöä (kalenteri-admin), kannan skeemaa (kalenteri-db) eikä mallikutsuja (kalenteri-gemma) — omistaa sen että ne ovat pystyssä ilman ihmistä.
---

# kalenteri-ajo

Sovellus jota ei ole käynnistetty bootissa on **yhden terminaali-istunnon mittainen**. Tämä skilli
on olemassa siksi että 2026-08-19 mitattiin täsmälleen se: `ps` näytti `node scripts/sivu.mjs`
Claude-session bash-prosessin lapsena ja `systemctl list-units | grep kalenteri` oli tyhjä (§R84).
Koodi oli valmis, käyttöönotto ei.

## Mikä pyörii ja missä

Kontti **paja** (LXC, `10.0.0.132`), käyttäjä `<käyttäjä>`, repo `/home/kayttaja/kalenteri-ja-huomio-app`.

| yksikkö | mitä | osoite |
|---|---|---|
| `kalenteri-sivu` | chat + kalenterinäkymät (`scripts/sivu.mjs`) | http://10.0.0.132:8124/ |
| `kalenteri-ics` | ICS-feed puhelimen kalenterille (`scripts/ics.mjs --palvele`) | http://10.0.0.132:8123/kalenteri.ics |

Yksikkötiedostot elävät **repossa** (`docs/deploy/*.service`) ja kopioidaan
`/etc/systemd/system/`:iin. Repo on totuus; asennettu kopio on johdannainen.

```bash
sudo cp docs/deploy/kalenteri-*.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now kalenteri-sivu kalenteri-ics
journalctl -u kalenteri-sivu -f
```

## Env: `/etc/kalenteri/env`

`EnvironmentFile=/etc/kalenteri/env`, oikeudet `640 root:<käyttäjä>`. Malli repossa:
`docs/deploy/env.esimerkki` (arvoineen **ei koskaan** repoon, §C8). Sisältää `KALENTERI_DB_PATH`
(absoluuttisena), portit, `LLAMA_URL`, ja vienti-envin `GOOGLE_SA_KEY_PATH` +
`GOOGLE_TARGET_CALENDAR_ID` + `GOOGLE_CALENDAR_ID`.

**Vienti-env on osa käyttöönottoa, ei lisävaruste** (§B36): ilman sitä sivu toimii, vientijono
vain kasvaa hiljaa ja kalenteri ei päivity — se huomataan vasta puhelimesta viikon päästä.
Tarkistus: `/vienti` näyttää "Kohde: …" eikä "Kohdekalenteria ei ole asetettu".

Syntaksi on systemd-env, ei shell: `AVAIN=arvo`, ei `export`ia, ei lainausmerkkejä, ei
`~`-laajennusta (käytä `/home/kayttaja/...`).

## Deploy = koodi levylle **ja** prosessi uusiksi

Node lataa koodin kerran käynnistyessään. `src/**`- tai `scripts/**`-muutos ei näy ennen
restarttia — palvelu tarjoilee vanhaa koodia hiljaa, ei virhettä mistään.

```bash
npx vitest run && sudo systemctl restart kalenteri-sivu kalenteri-ics
curl -s -o /dev/null -w "%{http_code}\n" http://10.0.0.132:8124/
```

**Testiserveriä ei sammuteta `pkill -f sivu.mjs`:llä.** Se osuu myös systemd-yksikköön, `Restart=always`
nostaa prodin heti takaisin — ja olet silloin deployannut vahingossa, mahdollisesti keskeneräisen
työpuun. Tapa testiserveri pid:llä (`pgrep -af sivu.mjs`, katso kumpi on `--experimental-strip-types`
eli systemdin oma).

Migraatio (`migrations/**`) ajautuu automaattisesti kannan avauksessa eli restartissa — mutta
kanta on **jaettu kahden yksikön kesken**, joten migraation pitää kestää rinnakkainen käynnistys
(ks. alla).

## Verifiointi (tämän skillin oma)

"Yksikkö on olemassa" ei ole verifiointi. Nämä neljä ovat:

1. **Vastaa LAN-IP:stä**, ei vain `127.0.0.1`:stä:
   `curl -s -o /dev/null -w "%{http_code}" http://10.0.0.132:8124/` → `200`.
2. **Toipuu kaatumisesta**: `sudo kill -9 $(systemctl show -p MainPID --value kalenteri-sivu)`,
   odota ~8 s, `systemctl is-active` → `active` ja uusi PID vastaa 200.
3. **Käynnistyy bootissa**: `systemctl is-enabled` → `enabled`. Lopullinen todiste on reboot;
   kysy ihmiseltä ennen kuin bootaat kontin.
4. **Yksikkötiedosto on kelvollinen**: `sudo systemd-analyze verify /etc/systemd/system/kalenteri-*.service`
   → tyhjä. Tämä nappasi oikean virheen: `StartLimitIntervalSec` oli `[Service]`-osiossa jossa
   systemd **ohittaa sen hiljaa** — se kuuluu `[Unit]`-osioon.
5. **Mikään ominaisuus ei ole hiljaa pois päältä** (§V55):
   `set -a && . /etc/kalenteri/env && set +a && npm run valmius -- --vaadi` → exit 0.
   Ilman tätä pystyssä oleva palvelu ja toimiva palvelu ovat eri asioita: puuttuva
   `ISOMANKELI_MAC` tai `GOOGLE_TARGET_CALENDAR_ID` ei kaada mitään eikä näy `systemctl
   is-active`ista — se vain lopettaa herätyksen tai viennin.

### Hiljainen no-op on tämän kontin toistuvin vikamuoto

Kolme kertaa samalla kaavalla: vientijono kasvoi kuukauden koska `GOOGLE_TARGET_CALENDAR_ID`
puuttui (§B36), ja WoL oli kuollut kuukauden koska `ISOMANKELI_MAC` puuttui (§R211). Kummassakaan
ei ollut virheilmoitusta, kaatunutta yksikköä eikä punaista testiä — ominaisuus oli vain pois
päältä, ja se huomattiin ihmisen kautta viikkojen viiveellä.

Siksi **jokainen uusi ympäristömuuttuja joka kytkee ominaisuuden päälle kuuluu
`scripts/tarkista-valmius.mjs`:n taulukkoon samalla committilla kuin se otetaan käyttöön.**
Taulukon `vaikutus`-sarake kirjoitetaan seurauksena ("nukkuva mallipalvelin ei herää"), ei
muuttujan nimenä — nimi ei kerro lukijalle mitä rikkoutui. Puuttuva arvo on **kova ääni ja
exit 0**; `--vaadi` on käyttöönoton portti, koska kehityskoneella ei ole isomankelia eikä
service accountia, ja tarkistus joka on siellä punainen opetetaan ohittamaan.

## Sudenkuopat jotka on jo maksettu

- **Rinnakkainen käynnistys ja migraatiot.** Sivu ja ICS-feed käynnistyvät samalla sekunnilla ja
  avaavat saman SQLite-kannan. 2026-08-19 molemmat lukivat "migraatiota 007 ei ole ajettu" ja
  jälkimmäinen kaatui: `UNIQUE constraint failed: schema_migrations.versio`. `Restart=always`
  toipui, mutta kaatuminen käynnistyksessä ei ole hyväksyttävä lopputila. Korjaus on
  `BEGIN IMMEDIATE` + uudelleentarkistus lukon takana (`src/kanta.ts`). **Jos lisäät kolmannen
  prosessin joka avaa saman kannan, tämä on ensimmäinen asia joka pitää testata.**
- **Vanha prosessi varaa portin.** Ennen ensimmäistä `enable --now`:ta tapa käsin käynnistetty
  `node scripts/sivu.mjs`, muuten uusi yksikkö kaatuu `EADDRINUSE`-silmukkaan.
- **Journalctl ilman ryhmää.** Käyttäjä `<käyttäjä>` ei ole `adm`/`systemd-journal`-ryhmässä, joten
  `journalctl -u …` näyttää vain oman yksikön rivit ja varoittaa siitä. Riittää tähän; älä lisää
  ryhmää ilman syytä.

## Jos kontti tai kone vaihtuu

Tämä lista on skillin olemassaolon syy. Uudessa kontissa pitää olla:

1. **Node ≥ 22** (`node:sqlite` + `--experimental-strip-types`). Polku `/usr/bin/node` on
   kovakoodattu yksikköön — tarkista `which node` ja päivitä `ExecStart`.
2. **Repo** `/home/kayttaja/kalenteri-ja-huomio-app` + `npm ci`.
3. **Kanta** `data/kalenteri.db` (kopioi WAL-tiedostot mukana tai tee `.backup`; pelkkä `.db`
   ilman `-wal`ia hukkaa viimeisimmät kirjoitukset).
4. **Salaisuudet**: `~/.secrets/kalenteri-gcal-sa.json` (chmod 600) — ei repossa.
5. **`/etc/kalenteri/env`** uudestaan (`docs/deploy/env.esimerkki` pohjaksi), IP-osoitteet ja
   `KALENTERI_DB_PATH` päivitettynä.
6. **Yksiköt** `docs/deploy/*.service` → `/etc/systemd/system/`, `daemon-reload`, `enable --now`.
7. **Uusi IP** vaihtaa sekä sivun osoitteen että puhelimen ICS-tilauksen — tilaus pitää tehdä
   uudestaan, se ei seuraa perässä.
8. Aja verifioinnin 5 kohtaa. Vasta sitten kontti on vaihdettu.

`LLAMA_URL` osoittaa isomankeliin (`10.0.0.26`), joka on **eri kone** — se ei muutu konttia
vaihdettaessa, mutta jos isomankeli vaihtuu, se on tämä yksi env-rivi. Samalla vaihtuu
`ISOMANKELI_MAC`: se on **isomankelin** verkkokortin osoite, ei kontin, joten se ei seuraa
`LLAMA_URL`:ia automaattisesti perässä. Väärä MAC ei kaada mitään — herätys vain lakkaa
toimimasta hiljaa (§R211). `WOL_BROADCAST` seuraa aliverkkoa: reititetyssä verkossa oletus
`255.255.255.255` ei välttämättä tavoita kohdetta.

## Self-trigger

"pistä pyörimään", "pääsenkö IP:llä", "käynnistyykö bootissa", "sivu on alhaalla", "restarttaa",
"deploy", "muutos ei näy selaimessa", "portti varattu", "uusi kontti", "systemd", "journalctl".
