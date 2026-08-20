/**
 * T5:n mittaus: **koodi vs. malli samalla joukolla.**
 *
 * `src/aika.ts` on A1:n väliaikaisratkaisu, ja VISION:n porras A4 siirtää ajan päättelyn
 * mallille. Tämä skripti on se vertailu jonka perusteella porras avataan tai jätetään auki:
 * molemmat saavat saman viestin ja saman viitepäivän, ja kumpaakin verrataan gold-aikoihin.
 *
 *   node --experimental-strip-types scripts/aika-vertailu.mjs > docs/mittaukset/t5-aika.json
 *
 * Joukko: gold-viestit joissa on **tasan yksi** tapahtuma — monitapahtumaiset viestit mittaavat
 * erottelua, eivät aikaa, ja sekoittaisivat kaksi eri kykyä yhteen lukuun (§R8).
 *
 * HUOM epäreiluus, joka kirjataan koska se on osa tulosta: koodi saa syötteekseen koko viestin,
 * vaikka `normalisoiAika()` on kirjoitettu **yhdelle ajanilmaukselle**. Se on silti oikea
 * vertailu, koska putkessa (T6) kukaan ei anna sille valmiiksi rajattua ilmausta — jos koodi
 * tarvitsee ihmisen poimimaan ilmauksen puolestaan, se ei ole valmis ratkaisu.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'aika-'));
process.env.KALENTERI_DB_PATH = join(dir, 'aika.db');

const { avaaKanta } = await import('../src/kanta.ts');
const { normalisoiAika } = await import('../src/aika.ts');
const { start } = await import('@flue/runtime/node');
const { TunnistaAika } = await import('../src/agents/tunnista-aika.ts');
const { kutsuGemma } = await import('../src/gemma.ts');
const v = await import('valibot');

const AikaSkeema = v.object({
	alku: v.optional(v.string()),
	loppu: v.optional(v.string()),
	kokopaiva: v.optional(v.boolean()),
	status: v.optional(v.picklist(['ok', 'unclear'])),
});

const gold = JSON.parse(readFileSync('tests/fixtures/vanhat-viestit.json', 'utf8'));
const tapaukset = gold.viestit.filter(
	(m) => m.tyyppi === 'text' && m.gold.tapahtumat.length === 1 && m.gold.tapahtumat[0].alku,
);

/** Vertailu tehdään erikseen päivälle ja kellonajalle: yksi luku ei kertoisi mitä korjata. */
function vertaa(odotettu, saatu) {
	if (!saatu) return { paiva: false, kello: false };
	const paivaOdotettu = odotettu.slice(0, 10);
	const paivaSaatu = String(saatu).slice(0, 10);
	const kelloOdotettu = odotettu.length > 10 ? odotettu.slice(11, 16) : null;
	const kelloSaatu = String(saatu).length > 10 ? String(saatu).slice(11, 16) : null;
	return { paiva: paivaOdotettu === paivaSaatu, kello: kelloOdotettu === kelloSaatu };
}

const kanta = avaaKanta();
const flue = await start({ agents: [TunnistaAika] });
const rivit = [];

try {
	for (const m of tapaukset) {
		const teksti = m.teksti ?? m.caption ?? '';
		const viite = m.saapui.slice(0, 10);
		const odotettu = m.gold.tapahtumat[0];

		const koodi = normalisoiAika(teksti, viite);

		// Malli näkee saman viitepäivän kuin koodi — muuten vertailu mittaisi kelloa, ei mallia.
		process.env.KALENTERI_TANAAN = viite;
		const tulos = await kutsuGemma({
			agentti: TunnistaAika,
			rooli: 'tunnista-aika',
			viesti: teksti,
			skeema: AikaSkeema,
			db: kanta,
			id: `aika-${m.id}`,
			yritykset: 1,
		});
		const malli = tulos.ok ? tulos.data : null;

		rivit.push({
			viesti: m.id,
			viite,
			odotettu: odotettu.alku,
			koodi: koodi?.alku ?? null,
			malli: malli?.alku ?? null,
			malli_status: malli?.status ?? (tulos.ok ? null : tulos.syy),
			koodi_osuma: vertaa(odotettu.alku, koodi?.alku),
			malli_osuma: vertaa(odotettu.alku, malli?.alku),
		});
	}
} finally {
	await flue.stop();
	kanta.close();
	rmSync(dir, { recursive: true, force: true });
}

const laske = (kentta, osa) => rivit.filter((r) => r[kentta][osa]).length;

process.stdout.write(
	JSON.stringify(
		{
			tapauksia: rivit.length,
			koodi: { paiva: laske('koodi_osuma', 'paiva'), kello: laske('koodi_osuma', 'kello') },
			malli: { paiva: laske('malli_osuma', 'paiva'), kello: laske('malli_osuma', 'kello') },
			rivit,
		},
		null,
		2,
	),
);
