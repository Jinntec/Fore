/**
 * Enumerates build recipes for a (possibly modified) catalogue and ranks them by family.
 *   node search.mjs '{"shop":{"jobs":20}}' [label]
 * Development only. Output: one JSON line with the best recipes per family.
 */
import { loadCatalog } from './catalog.mjs';
import { play } from './strategy.mjs';

const ORDERS = ['balanced', 'houses-first', 'jobs-first', 'parks-last'];
const HOUSES = Array.from({ length: 17 }, (_, i) => 8 + i); // 8..24

export function family({ shop = 0, factory = 0, park = 0 }) {
  const kinds = [shop && 'shop', factory && 'factory', park && 'park'].filter(Boolean);
  if (kinds.length === 0) return 'houses only';
  if (kinds.length === 1) return { shop: 'commercial', factory: 'industrial', park: 'residential + parks' }[kinds[0]];
  return 'mixed: ' + kinds.join(' + ');
}

export function* recipes() {
  for (const house of HOUSES) {
    yield { house, order: 'balanced' };
    for (const order of ORDERS) {
      for (let shop = 0; shop <= 12; shop++)
        for (let factory = 0; factory <= 4; factory++)
          for (let park = 0; park <= 10; park++) {
            const kinds = (shop > 0) + (factory > 0) + (park > 0);
            if (kinds === 0) continue;
            // mixed recipes are searched on a coarser grid to keep the run short
            if (kinds > 1 && (shop > 8 || park > 6 || factory > 3)) continue;
            yield { house, shop, factory, park, order };
          }
    }
  }
}

/** viable: never in debt, and the goal is still met on at least 8 of the 10 days after victory */
const viable = r => r.won && r.minTreasury >= 0 && r.hold.holds >= 8;

const slim = r => {
  const { days, log, city, ...rest } = r;
  return rest;
};

/** better = earlier victory, then more money in the worst moment */
const better = (a, b) => !b || a.victoryDay < b.victoryDay || (a.victoryDay === b.victoryDay && a.minTreasury > b.minTreasury);

export function search(overrides = {}, { keepLogs = true } = {}) {
  const cat = loadCatalog(overrides);
  const byFamily = {};
  const viableAll = [];
  let total = 0;
  for (const recipe of recipes()) {
    total++;
    const r = play(cat, recipe);
    const f = family(recipe);
    const e = (byFamily[f] ??= { family: f, tried: 0, wins: 0, viable: 0, fastest: null, safest: null, fastestAny: null });
    e.tried++;
    if (!r.won) continue;
    e.wins++;
    if (better(r, e.fastestAny)) e.fastestAny = keepLogs ? r : slim(r);
    if (!viable(r)) continue;
    e.viable++;
    viableAll.push({ f, r: slim(r) });
    if (better(r, e.fastest)) e.fastest = keepLogs ? r : slim(r);
    // safest: highest minimum treasury among viable wins; ties -> earlier
    if (!e.safest || r.minTreasury > e.safest.minTreasury || (r.minTreasury === e.safest.minTreasury && r.victoryDay < e.safest.victoryDay))
      e.safest = keepLogs ? r : slim(r);
  }
  // near-optimal: viable, at most one day behind the best viable recipe, never below 100 in the treasury
  const bestDay = Math.min(...viableAll.map(v => v.r.victoryDay));
  const near = viableAll.filter(v => v.r.victoryDay <= bestDay + 1 && v.r.minTreasury >= 100);
  const uses = t => near.filter(v => (v.r.recipe[t] ?? 0) > 0).length;
  const nearFamilies = {};
  near.forEach(v => (nearFamilies[v.f] = (nearFamilies[v.f] ?? 0) + 1));
  const usage = { total: near.length, bestDay, shop: uses('shop'), factory: uses('factory'), park: uses('park'), families: nearFamilies,
    medianMargin: near.map(v => v.r.popMargin).sort((a, b) => a - b)[Math.floor(near.length / 2)] ?? null };
  return { overrides, total, usage, families: Object.values(byFamily) };
}

const isMain = process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href;
if (isMain) {
  const overrides = JSON.parse(process.argv[2] ?? '{}');
  const out = search(overrides, { keepLogs: false });
  console.log(JSON.stringify(out));
}
