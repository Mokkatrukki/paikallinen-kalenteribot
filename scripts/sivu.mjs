/**
 * Sivun käynnistys: `npm run sivu`. Kuuntelu LAN:issa (§V19: ei julkista porttia).
 *
 * Sivun ajolle annetaan **isommat aikarajat kuin CLI:lle**, ja molemmat mitattiin 2026-08-19:
 * yksi kysyvä ajo vei 295 s seinäkelloa ja ~190 s konetyötä (10 mallivuoroa paikallisella
 * 26B:llä), eli oletusraja 180 s katkaisi sen juuri ennen tapahtuman luontia. Raja on yhä
 * olemassa silmukkaan jäänyttä ajoa vastaan — se ei ole poistettu vaan mitoitettu uudelleen.
 * Kysymyksen odotusaika ei kuluta ajon rajaa (`ihmisenOdotusMs`), joten tämä luku on konetyötä.
 *
 * Env asetetaan ennen **dynaamista** importtia: staattiset importit ajetaan ESM:ssä ennen
 * mitään moduulin lauseita, ja `AGENTTI_AIKAKATKAISU_MS` luetaan moduulin latautuessa — eli
 * staattisella importilla asetus ei ehtisi vaikuttaa mihinkään.
 */
process.env.GEMMA_AIKAKATKAISU_MS ??= '600000';
process.env.KALENTERI_KYSY_TIMEOUT_MS ??= '1800000'; // ihminen ehtii katsoa puhelinta

const { kaynnistaSivu, OLETUS_PORTTI } = await import('../src/sivu.ts');

const s = await kaynnistaSivu();
console.log(`Sivu: ${s.url} (portti ${s.portti}, oletus ${OLETUS_PORTTI})`);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => s.sulje().then(() => process.exit(0)));
