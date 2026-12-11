/** Summarises results/grid.json. Development only.   node analyze.mjs */
import fs from 'node:fs';
const grid = JSON.parse(fs.readFileSync(new URL('results/grid.json', import.meta.url)));
const pct = (n, t) => (t ? Math.round((100 * n) / t) : 0);

const rows = grid.map(({ key, result }) => {
  const u = result.usage;
  const fam = Object.fromEntries(result.families.map(f => [f.family, f]));
  // a family "works" when it has a viable win within one day of the best viable win and with a minimum treasury of at least 100
  const works = name => {
    const f = fam[name];
    return !!f?.fastest && f.fastest.victoryDay <= u.bestDay + 1 && Math.max(f.fastest.minTreasury, f.safest?.minTreasury ?? -1e9) >= 100;
  };
  const mixedFamilies = Object.keys(fam).filter(n => n.startsWith('mixed'));
  return {
    ...key, near: u.total, bestDay: u.bestDay,
    shop: pct(u.shop, u.total), factory: pct(u.factory, u.total), park: pct(u.park, u.total),
    housesOnly: fam['houses only']?.viable ?? 0,
    commercial: works('commercial'), industrial: works('industrial'), parks: works('residential + parks'), mixed: mixedFamilies.some(works),
    fam,
  };
});
const score = r => [r.commercial, r.industrial, r.parks, r.mixed].filter(Boolean).length;
const meaningful = v => v >= 10 && v <= 90; // a type is used by some near-optimal recipes, but is not mandatory

console.log('Marginal effect of each lever (mean over the other levers):');
for (const lever of ['happiness', 'shopJobs', 'factoryCost', 'parkCost']) {
  for (const v of [...new Set(rows.map(r => r[lever]))]) {
    const sub = rows.filter(r => r[lever] === v);
    const mean = f => Math.round(sub.reduce((a, r) => a + f(r), 0) / sub.length);
    console.log(`${lever.padEnd(12)} ${String(v).padStart(5)}: near-optimal ${String(mean(r => r.near)).padStart(5)}, uses shops ${mean(r => r.shop)}%, factories ${mean(r => r.factory)}%, parks ${mean(r => r.park)}%, families that work ${(sub.reduce((a, r) => a + score(r), 0) / sub.length).toFixed(1)}/4, houses-only viable in ${sub.filter(r => r.housesOnly > 0).length}/${sub.length}`);
  }
}
const good = rows.filter(r => r.housesOnly === 0 && score(r) >= 3 && meaningful(r.shop) && meaningful(r.factory) && meaningful(r.park));
console.log(`\ncatalogues where houses alone fail, >= 3 of 4 families work and every type is used by 10-90% of near-optimal recipes: ${good.length} of ${rows.length}`);
good.sort((a, b) => score(b) - score(a) || Math.abs(50 - a.shop) + Math.abs(50 - a.factory) + Math.abs(50 - a.park) - (Math.abs(50 - b.shop) + Math.abs(50 - b.factory) + Math.abs(50 - b.park)));
good.slice(0, 15).forEach(r => console.log(JSON.stringify({ happiness: r.happiness, shopJobs: r.shopJobs, factoryCost: r.factoryCost, parkCost: r.parkCost }), `near ${r.near}, shops ${r.shop}% factories ${r.factory}% parks ${r.park}%, works: C${+r.commercial} I${+r.industrial} P${+r.parks} M${+r.mixed}`));
fs.writeFileSync(new URL('results/rows.json', import.meta.url), JSON.stringify(rows.map(({ fam, ...r }) => r)));
