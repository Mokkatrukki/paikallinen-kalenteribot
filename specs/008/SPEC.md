# SPEC — V8: PWA — sivu asentuu puhelimeen ja muistuttaa itse

> **Tila: TAUOLLA 2026-08-26 — V7 ajetaan ensin, sitten palataan tähän.** Käyttäjän päätös.
> `SPEC.md` on yhä V7 (määräpäivä). Tämä speksi on kirjoitettu talteen
> ennen kuin looppi aloitetaan. Kun V7 arkistoidaan `specs/007/`:iin, tämä nostetaan repon
> juureen `SPEC.md`:ksi. Päätös 2026-08-26.

## §G

Sivu asentuu iPhonen kotivalikkoon omalla ikonillaan ja **huutaa itse** kun tapahtuma lähestyy —
niin ettei muistutus ole enää kiinni siitä että joku muistaa avata sivun.

## §C

- C1 **Kaikki paikallista — kaksi kirjattua poikkeusta.** Web Push kulkee pakosti
  `web.push.apple.com`:in kautta ja Tailscale tarvitsee koordinaatiopalvelimen. Kumpikin on
  kriittisellä polulla. Kompensaatio on rakenteellinen, ei toiveajattelu: heräte on **tyhjä**
  (§V56) eikä sivu saa vaatia pushia toimiakseen (§V60). Kalenterin totuus pysyy paikallisessa
  SQLitessä (VISION §C2).
- C2 **Tässä featuressa ei ole Gemma-päätöstä.** Tämä on infraa: TLS, manifest, service worker,
  taulu, ajastin. §C:n "Gemma päättää, koodi tarjoilee" ei sovellu — mutta **mittausvelvoite
  sovellu silti**. Aito iPhone, 3 ajoa, ei "kokeilin kerran ja näkyi".
- C3 **Sivu on ihmisen ainoa näkymä.** `src/sivu.ts` (1 494 riviä, omistaja `kalenteri-admin`).
  Kaikki PWA-lisäykset ovat additiivisia: selaimessa ilman asennusta sivun pitää toimia täsmälleen
  kuten nyt.
- C4 **Repo on julkinen.** VAPID-yksityinen avain, tailnetin hostname ja push-endpointit ovat
  salaisuuksia. `.env`:iin, ei koskaan repoon. Omistaja `kalenteri-julkaisu`.
- C5 **Testi-isolaatio**: `push_tilaukset` ei kirjoitu prod-kantaan testeissä, eikä testi lähetä
  oikeaa pushia oikeaan puhelimeen.
- C6 **Pieni erä järjestyksessä**: TLS → asennettavuus → tilaus → heräte → muistutussääntö.
  Vaihe ei ala ennen kuin edellinen on todistettu puhelimella.

## §R

| id | havainto | lähde |
|---|---|---|
| R217 | iOS:n Web Push toimii **vain kotivalikkoon asennetulla** web-apilla (16.4+). Safari-välilehdestä ei koskaan. iOS 26 avaa kotivalikkoon lisätyn sivun web-appina oletuksena ilman manifestiakin, mutta **lisäys on käsityö kerran per laite** | Pushpad, MagicBell 2026 |
| R218 | Service worker vaatii turvallisen kontekstin. `localhost` on poikkeus, **LAN-IP ei ole**. Nykyinen `http://10.0.0.132:8124` ei kelpaa PWA:ksi lainkaan — TLS on ensimmäinen työ, ei viimeistely | Service Worker -spesifikaatio + probe 2026-08-26 |
| R219 | iOS Safari ei luota itse allekirjoitettuun leaf-serttiin millään asetuksella. Ainoa käsipolku olisi root-CA-profiilin asennus per laite. Tailscalen Let's Encrypt -sertti välttää tämän kokonaan | verkkohaku 2026-08-26 |
| R220 | Push-payload on RFC 8291 -salattu selaimen julkisella avaimella. Apple näkee että **heräte tuli tälle laitteelle**, ei sisältöä. Tyhjä heräte poistaa senkin: Applelle ei mene edes salattua perhedataa | RFC 8291, Telegram-vertailu 2026-08-26 |
| R221 | **MITATTU 2026-08-26: kernel-tun toimii, userspace-fallbackia ei tarvittu.** `tailscale0` nousi (`POINTOPOINT,MULTICAST,NOARP,UP,LOWER_UP`, mtu 1280) ja loki sanoo `wgengine.NewUserspaceEngine(tun "tailscale0")` — oikea tun-laite, ei netstack. Alkuperäinen probe: unprivileged LXC (`sysctl` puuttuu, `ip_forward` read-only), `/dev/net/tun` oikeuksin `crw-rw-rw-` | asennus 2026-08-26, tailscale 1.102.3 |
| R227 | Asennus: Debian 12 bookworm, amd64, sudo ilman salasanaa. Virallinen apt-repo (`pkgs.tailscale.com/stable/debian`), ei `curl \| sh` -skriptiä — toistettava ja päivittyy `apt upgrade`n mukana. `tailscaled` sai boot-symlinkin automaattisesti paketista | asennus 2026-08-26 |
| R228 | `tailscale up --accept-dns=false` valittu tarkoituksella: MagicDNS-resolveri kirjoittaisi kontin `resolv.conf`:n, eikä palvelin tarvitse tailnet-nimien resolvointia itse. Sertin myöntöön tällä ei ole vaikutusta | päätös 2026-08-26 |
| R221b | Probe ennen asennusta: unprivileged LXC (`/proc/sys/net/ipv4/ip_forward` read-only, `sysctl` puuttuu), `/dev/net/tun` olemassa oikeuksin `crw-rw-rw-` (`nobody:nogroup`). Ennuste kernel-tunin toimivuudesta oli **oletus** — R221 kumosi epävarmuuden mittauksella | probe 2026-08-26 |
| R222 | Probe: `src/sivu.ts` on käsin kirjoitettu `node:http`-palvelin, reitit eksplisiittisiä if-lauseita (`src/sivu.ts:814-899`). **Ei staattisten tiedostojen tarjoilua ollenkaan.** `/manifest.webmanifest` ja `/sw.js` lisätään `/favicon.ico`:n mallilla (`src/sivu.ts:892`) | probe 2026-08-26 |
| R223 | Probe: node v22.23.1. Natiivi WebCrypto riittää sekä VAPID-allekirjoitukseen (ECDSA P-256) että RFC 8291 -salaukseen (ECDH + HKDF + AES-GCM). Ulkoinen `web-push`-paketti on silti selvästi vähemmän koodia | probe 2026-08-26 |
| R224 | Probe: koneella **ei ole** caddyä, nginxiä, tailscalea eikä cloudflarediä. Ajossa `kalenteri-sivu.service` ja `kalenteri-ics.service`. `.env`:ssä kolme avainta: `LLAMA_URL`, `ISOMANKELI_MAC`, `WOL_BROADCAST` | probe 2026-08-26 |
| R225 | ? Applen push-palvelun **toimitusviive ja pudotusprosentti** perheen muistutuskäytössä on mittaamaton. Jos ilmoitus tulee 40 min myöhässä, §G ei toteudu vaikka kaikki testit ovat vihreitä. Probeamaton | — |
| R226 | ? Kuinka monta perheen iPhonea tilaa? Vaikuttaa siihen onko `push_tilaukset` per-laite vai per-henkilö -taulu. Probeamaton | — |

| R229 | **V7 ratkaisi tämän speksin env-näkyvyyden puolesta** (V7 §T75, §R220–R223, §V62): `npm run valmius` (`scripts/tarkista-valmius.mjs`) on olemassa, taulukkopohjainen ja lukee `/etc/kalenteri/env`:in ennen `.env`:iä. T86 lisää siihen kolme riviä, ei rakenna omaa mekanismia. Sama tarkistus todisti 2026-08-26 että kotiserverin vientikonfiguraatio on kunnossa (§B36 ei ole auki) | V7 SPEC, 2026-08-26 |
## §T

| id | status | skill | task |
|---|---|---|---|
| T80 | ~ | kalenteri-ajo | **PUOLIVÄLISSÄ, jatka tästä.** Tehty: tailscale 1.102.3 asennettu apt-reposta, `tailscaled` active+enabled, kernel-tun todettu toimivaksi (R221). Tekemättä: `tailscale up` -kirjautuminen. Daemon on tilassa `Logged out` ja pitää kirjautumislinkkiä muistissa — **hae tuore linkki komennolla `tailscale status`** (vanha 2026-08-26 linkki on todennäköisesti vanhentunut). Käyttäjä avaa linkin puhelimella. Sen jälkeen todiste: `tailscale status` näyttää koneen `paja` ja toisen laitteen 
| T81 | . | kalenteri-ajo | `tailscale serve` sivun 8124 eteen HTTPS:llä. Todiste: **iPhonen Safari** avaa `https://<kone>.<tailnet>.ts.net` ilman sertti­varoitusta ja sivu näyttää samalta kuin LAN-IP:llä. Vaatii §B80:n klikkauksen ensin. Dokumentoi käyttöönotto niin että sen voi toistaa |
| T82 | . | kalenteri-admin | Asennettavuus: `/manifest.webmanifest`-reitti `src/sivu.ts`:ään `/favicon.ico`:n mallilla (`src/sivu.ts:892`) — `display: standalone`, `start_url: /`, `theme_color`, `background_color`, ikonit 180/192/512. Ikonit generoituna, ei binääriroskaa repoon jos vältettävissä (SVG → data-URI tai pieni PNG). Meta-tagit `<head>`:iin (`src/sivu.ts:256`). Todiste: iPhone → Jaa → Lisää Koti-valikkoon → aukeaa **ilman Safari-palkkia** |
| T83 | . | kalenteri-admin | Service worker `/sw.js` + rekisteröinti sivulla. Ekaan versioon **ei sisällön offline-cachea** — kanta muuttuu ja vanha data on pahempi kuin ei dataa. SW:n tehtävä on vain olla olemassa (pushin ehto) ja käsitellä `push` + `notificationclick`. Scope `/`. Todiste: `navigator.serviceWorker.ready` ratkeaa iPhonessa |
| T84 | . | kalenteri-db | Taulu `push_tilaukset`: `endpoint` (uniikki), `p256dh`, `auth`, `laite_nimi`, `luotu`, `viimeksi_ok`, `viimeksi_virhe`, `virhe_lkm`. Migraatio + testi-isolaatio (§C5). Vastaa samalla §R226:een: per-laite riittää, henkilöliitos vasta jos tarve mitataan |
| T85 | . | kalenteri-admin | Tilaus-UI: `GET /push/avain` (VAPID-julkinen), `POST /push/tilaa`, `POST /push/lopeta`. Lupapyyntö **vain käyttäjän klikkauksesta** — iOS vaatii user gesturen ja hylkää muuten hiljaa. Sivulla näkyy tilaustila ("tämä laite saa ilmoituksia" / "ei saa") |
| T86 | . | kalenteri-ajo | VAPID-avainpari: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` repon ulkopuolelle — käyttöönotossa `/etc/kalenteri/env`, kehityksessä `.env`. Lisää kolme riviä **`scripts/tarkista-valmius.mjs`:n taulukkoon** (`npm run valmius`), ei `npm run v23`:een: v23 on §V23:n lähdekoodi-invariantti, ja env-muuttujan olemassaolo on käyttöönoton fakta — yhdistettynä v23 olisi punainen jokaisella kehityskoneella eikä siihen enää katsottaisi (V7 §R221). `vaikutus`-sarake kirjoitetaan **seurauksena** ("puhelin ei saa ilmoituksia"), ei muuttujan nimenä. Puuttuva avain = kova ääni + exit 0; `--vaadi` on käyttöönoton portti (V7 §V62, R211:n oppi) |
| T87 | . | kalenteri-admin | Lähetysfunktio: **tyhjä heräte** (§V56) — payload ei sisällä tapahtumatietoa, vain kehotteen. SW hakee sisällön `GET /tulevat`-tyyppisellä kutsulla omalta palvelimelta ja rakentaa ilmoituksen siitä. Endpoint vastaa 404/410 → tilaus poistetaan **samalla ajolla** (§V58). Päätä ja perustele: natiivi WebCrypto vai `web-push`-paketti (R223) |
| T88 | . | kalenteri-kalenteri | Muistutussääntö tapahtumamalliin: mikä tapahtuma tuottaa muistutuksen ja milloin. Ehdotus lähtökohdaksi — koko päivä -tapahtuma edellisenä iltana, ajallinen 2 h ennen, **V7:n määräpäivärivi omana muistutuksenaan** koska se on koko sen rivin olemassaolon syy. Funktio palauttaa erääntyvät muistutukset; idempotentti (sama muistutus ei lähde kahdesti) |
| T89 | . | kalenteri-ajo | systemd timer joka ajaa T88+T87:n 15 min välein. Ei saa vaatia isomankelia — **muistutus ei ole Gemma-kutsu** ja se pitää lähteä vaikka malli nukkuu (VISION: vastaanotto ei saa vaatia Gemmaa) |
| T90 | . | kalenteri-julkaisu | `npm run tarkista` tunnistaa uudet salaisuuskuviot: VAPID-yksityinen avain, `*.ts.net`-hostname, push-endpoint-URLit, `p256dh`/`auth`-arvot. Skanneri kaatuu jos joku näistä on commitissa |
| T91 | . | kalenteri-admin | **Mittaus, aito iPhone, 3 ajoa** (§C2): asennus → lupa → tilaus → heräte → ilmoitus näkyy lukitusnäytöllä → klikkaus avaa sovelluksen oikeaan näkymään. Mittaa myös R225: **paljonko viivettä** herätteen lähetyksestä ilmoituksen ilmestymiseen. Tulos `docs/mittaukset/`, oppi `docs/gemma-opit.md`:hen vain jos se yleistyy Flue-projekteihin — muuten tähän speksiin |

## §V

- V56 **∀ push-payload: ei sisällä perheen tietoa.** Ei nimeä, ei tapahtumaa, ei kellonaikaa.
  Koneellisesti tarkistettava: lähetysfunktion payload on vakio, ja testi hylkää sen jos
  tapahtumadataa vuotaa mukaan. Kuluttajalista `grep -rl` lähetysfunktion nimellä.
- V57 **∀ salaisuus tällä polulla: elää `.env`:ssä, ei repossa.** Koskee VAPID-yksityistä avainta,
  tailnetin hostnamea ja jokaista tallennettua push-endpointia — ei vain sitä tiedostoa jonka
  satuit lisäämään.
- V58 **∀ push-endpoint joka vastaa 404 tai 410: poistetaan kannasta samalla ajolla.** Kuollut
  tilaus ei saa jäädä yrittämään ikuisesti.
- V59 **∀ ulkoinen riippuvuus kriittisellä polulla: katkos on näkyvä, ei hiljainen.** Apple
  saavuttamattomissa, tailnet alhaalla tai VAPID-avain puuttuu → sivulla näkyy se, lokissa näkyy
  se. Sama oppi kuin R211:n kuollut WoL (§V55): hiljainen no-op on pahin vikatila.
- V60 **∀ sivun näkymä: toimii ilman service workeria ja ilman pushia.** PWA on lisäkerros. Jos
  service worker ei rekisteröidy, kalenteri, chat ja admin toimivat selaimessa ennallaan.
- V61 **∀ muistutus: lähtee vaikka isomankeli nukkuu.** Muistutuspolku ei kutsu Gemmaa.

## §B

| id | pvm | note |
|---|---|---|
| B80 | 2026-08-26 | **Tailnetin admin-konsolissa pitää kytkeä MagicDNS ja HTTPS Certificates päälle.** Ihmisen klikkaus selaimessa, ei skriptattavissa. Blokkaa T81:n kokonaan |
| B81 | ~~2026-08-26~~ | **Ratkaistu 2026-08-26**: tili on olemassa ja käyttäjä saa tunnelit pystyyn. Kirjautuminen (`tailscale up` -linkki) tehdään yhdessä |
| B82 | ~~2026-08-26~~ | **Ratkaistu 2026-08-26**: kernel-tun toimii unprivileged LXC:ssä, fallbackia ei tarvittu (R221) |
| B83 | 2026-08-26 | iOS ei kysy push-lupaa toista kertaa jos se on kerran evätty. Nollaus vaatii sovelluksen poiston kotivalikosta ja uudelleenasennuksen. **Kerro tämä testaajalle ennen T91:tä**, muuten yksi väärä klikkaus polttaa mittausajon |
| B84 | 2026-08-26 | Ikonit: tarvitaanko oikea kuvitus vai riittääkö kirjaintunnus? Vaikuttaa T82:n työmäärään. Oletus kunnes toisin sanotaan: yksinkertainen SVG-pohjainen ikoni, ei ulkoista kuvitusta |
