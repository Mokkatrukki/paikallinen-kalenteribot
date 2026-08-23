/**
 * T2: poimii vanhan WhatsApp-botin kannasta evalmateriaalin fixtureksi.
 *
 * Kertaluontoinen poiminta, EI ajon aikainen riippuvuus. Vanhaa kantaa ei kysellä
 * missään koodipolussa — tämä skripti ajetaan käsin ja tulos committoidaan.
 *
 *   scp root@10.0.0.128:/mnt/fast-storage/whatsapp-data/bot.db /tmp/bot.db
 *   VANHA_DB_PATH=/tmp/bot.db node scripts/poimi-vanha-kanta.mjs
 *
 * Lukee vanhan kannan READ-ONLY ja yhdistää siihen käsin tehdyn gold-luokittelun
 * (tests/fixtures/gold-luokat.json). Kirjoittaa tests/fixtures/vanhat-viestit.json.
 * Ei koske tämän projektin kantaan (KALENTERI_DB_PATH) millään tavalla.
 *
 * Kanta sisältää oikeat nimet (SPEC V4 §C1) — siksi tulos **pseudonymisoidaan tässä** kartan
 * kautta ja kirjoitus estyy jos yksikin vartalo jää jäljelle (§V33, B47). Portti, ei ohje:
 * puuttuva kartta kaataa ajon eikä ohita skrubbausta hiljaa.
 *
 *   ULOS=/tmp/koeajo.json  → kirjoittaa muualle kuin fixtureen (verifiointiajo)
 */
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { lataaKartta, parit as korvausparit, skrubbaa, jaannokset } from './lib/pseudonyymit.mjs';

const juuri = join(dirname(fileURLToPath(import.meta.url)), '..');
const vanhaPolku = process.env.VANHA_DB_PATH;
if (!vanhaPolku) {
  console.error('VANHA_DB_PATH puuttuu — anna polku vanhan botin bot.db-kopioon.');
  process.exit(1);
}

const db = new DatabaseSync(vanhaPolku, { readOnly: true });
const gold = JSON.parse(readFileSync(join(juuri, 'tests/fixtures/gold-luokat.json'), 'utf8'));

const LUOKAT = ['yksi-tapahtuma', 'monta-tapahtumaa', 'muutos', 'ei-tapahtuma', 'kuva'];

const henkilot = db.prepare('select id, name, role, notes, active from persons order by id').all();
const aliakset = db.prepare('select id, person_id, alias, alias_type from person_aliases order by id').all();
const tapahtumat = db.prepare(
  'select id, message_id, event_name, event_date, start_time, end_time, status from events order by id'
).all();
const linkit = db.prepare('select event_id, person_id from event_persons order by event_id').all();
const viestit = db.prepare(
  'select id, message_type, message_text, caption, created_at from messages order by id'
).all();

const nimiPerId = new Map(henkilot.map((h) => [h.id, h.name]));
const tapahtumatPerViesti = new Map();
for (const t of tapahtumat) {
  const rivi = {
    vanha_id: t.id,
    otsikko: t.event_name,
    paiva: t.event_date,
    alku_kello: t.start_time ? t.start_time.slice(0, 5) : null,
    loppu_kello: t.end_time ? t.end_time.slice(0, 5) : null,
    status: t.status,
    henkilot: linkit.filter((l) => l.event_id === t.id).map((l) => nimiPerId.get(l.person_id)),
  };
  if (!tapahtumatPerViesti.has(t.message_id)) tapahtumatPerViesti.set(t.message_id, []);
  tapahtumatPerViesti.get(t.message_id).push(rivi);
}

const rivit = viestit.map((v) => {
  const g = gold[String(v.id)];
  if (!g) throw new Error(`Gold-luokitus puuttuu viestiltä ${v.id}`);
  if (!LUOKAT.includes(g.luokka)) throw new Error(`Tuntematon luokka viestillä ${v.id}: ${g.luokka}`);
  return {
    id: v.id,
    tyyppi: v.message_type,
    saapui: v.created_at,
    teksti: v.message_text,
    caption: v.caption,
    // --- GOLD: käsin luokiteltu, tämä on totuus jota vasten mitataan ---
    gold: {
      luokka: g.luokka,
      duplikaatti_of: g.duplikaatti_of ?? null,
      henkilot: g.henkilot,
      henkilo_varmuus: g.henkilo_varmuus,
      muistutus_pyydetty: g.muistutus_pyydetty ?? false,
      kohde_tapahtuma: g.kohde_tapahtuma ?? null,
      muutokset: g.muutokset ?? null,
      tapahtumat: g.tapahtumat,
      huom: g.huom,
    },
    // --- VANHA: mitä vanha botti teki. EI gold, vertailukohta vain. ---
    vanha: { tapahtumat: tapahtumatPerViesti.get(v.id) ?? [] },
  };
});

const jakauma = {};
for (const r of rivit) jakauma[r.gold.luokka] = (jakauma[r.gold.luokka] ?? 0) + 1;

const fixture = {
  _lahde: 'vanha WhatsApp-botti, 10.0.0.128:/mnt/fast-storage/whatsapp-data/bot.db',
  _poimittu: new Date().toISOString().slice(0, 10),
  _varoitus:
    'gold = käsin luokiteltu totuus. vanha = vanhan botin tulos, EI gold (R13/R14/R15: henkilölinkitys, paikat ja idempotenssi olivat rikki).',
  yhteenveto: {
    viesteja: rivit.length,
    vanhan_tapahtumia: tapahtumat.length,
    duplikaatteja: rivit.filter((r) => r.gold.duplikaatti_of !== null).length,
    luokkajakauma: jakauma,
    gold_tapahtumia: rivit.reduce((n, r) => n + r.gold.tapahtumat.length, 0),
  },
  henkilot: henkilot.map((h) => ({
    vanha_id: h.id,
    nimi: h.name,
    rooli: h.role === 'child' ? 'lapsi' : 'aikuinen',
    muistiinpano: h.notes,
    aktiivinen: !!h.active,
    aliakset: aliakset.filter((a) => a.person_id === h.id).map((a) => a.alias),
  })),
  viestit: rivit,
};

// --- Pseudonymisointi ennen kirjoitusta (§V33) ---
const kartta = lataaKartta(); // puuttuva kartta → heittää, kirjoitusta ei tapahdu
const { teksti: skrubattu, osumat } = skrubbaa(JSON.stringify(fixture, null, 2) + '\n', korvausparit(kartta));
const jaa = jaannokset(skrubattu, kartta);
if (jaa.length > 0) {
  console.error(
    `Skrubbaus jätti ${jaa.length} vartaloa jäljelle (${jaa.join(', ')}) — EI kirjoitettu.\n` +
      'Lisää puuttuvat taivutusmuodot karttaan ja aja uudelleen.'
  );
  process.exit(1);
}

const ulos = process.env.ULOS ?? join(juuri, 'tests/fixtures/vanhat-viestit.json');
writeFileSync(ulos, skrubattu);
console.log(`kirjoitettu ${ulos} — ${[...osumat.values()].reduce((a, b) => a + b, 0)} pseudonymisointia`);
console.log(JSON.stringify(fixture.yhteenveto, null, 2));
