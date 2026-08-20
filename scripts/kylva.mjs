/** Siemenperhe prod-kantaan: `npm run kylva`. Idempotentti — ei pyyhi mallin tarkennuksia (§V9). */
const { avaaKanta } = await import('../src/kanta.ts');
const { kylvaPerhe, haePerhe } = await import('../src/perhe.ts');

const db = avaaKanta();
console.log('kylvetty:', kylvaPerhe(db));
console.log('perhe nyt:', haePerhe(db).henkilot.map((h) => h.nimi).join(', '));
db.close();
