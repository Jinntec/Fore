/** What does pollution cost? The same factory recipe placed far from the houses (y=10) and next to them (y=6). Development only. */
import { loadCatalog } from './catalog.mjs';
import { play } from './strategy.mjs';
const cat = loadCatalog({ $objective: { happiness: 80 }, factory: { cost: 1500 }, shop: { jobs: 20 } });
for (const recipe of [{ house: 11, factory: 1, order: 'balanced' }, { house: 11, factory: 1, order: 'balanced', dense: true }, { house: 11, shop: 2, factory: 1, order: 'balanced' }, { house: 11, shop: 2, factory: 1, order: 'balanced', dense: true }]) {
  const r = play(cat, recipe);
  console.log(`${r.label.padEnd(34)} won ${String(r.won).padEnd(5)} victory day ${r.victoryDay}, min €${r.minTreasury}, happiness ${r.happiness}, pop ${r.population}`);
}
