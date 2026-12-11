import { loadCatalog, ORIGINAL } from './catalog.mjs';
import { play, sequence } from './strategy.mjs';
const cat = loadCatalog(ORIGINAL);
for (const recipe of [
  { house: 11, shop: 6, order: 'houses-first' }, { house: 14, order: 'balanced' }, { house: 12, park: 4, order: 'houses-first' },
]) { const r = play(cat, recipe); const { days, log, city, recipe: _r, ...rest } = r; console.log(JSON.stringify(rest)); console.log(sequence(log).join('\n')); }
