/**
 * Recovery scenarios: can a player get out of a financial mistake with legal moves? Development only.
 *   node traps.mjs ['{"overrides":...}']
 * Without money the only possible moves are demolishing and Reset; construction needs the full price.
 */
import { loadCatalog } from './catalog.mjs';
import { newCity, build, nextDay, stats } from './sim.mjs';
import { rescue } from './rescue.mjs';

const cat = loadCatalog(JSON.parse(process.argv[2] ?? '{}'));
const line = (name, text) => console.log(`${name}\n  ${text}`);

/** wait for `days` days; report treasury and balance */
const wait = (city, days) => { let last; for (let i = 0; i < days; i++) last = nextDay(cat, city); return last; };

// 1. Houses before the plants: after how many houses can the player no longer afford both plants?
{
  const rows = [];
  for (let n = 8; n <= 24; n += 2) {
    const city = newCity();
    for (let k = 0; k < n; k++) { const x = 1 + (k >> 1); build(cat, city, 'road', x, 4); build(cat, city, 'house', x, k % 2 ? 5 : 3); }
    const cash = city.treasury;
    // the player notices after d days and then buys both plants if the treasury allows it
    const fixable = [1, 5, 10].map(d => {
      const c = newCity(); c.treasury = cash; c.tiles = new Map(city.tiles);
      wait(c, d);
      return build(cat, c, 'solar', 12, 1) && build(cat, c, 'water', 11, 1) ? 'yes' : 'NO';
    });
    rows.push(`${String(n).padStart(2)} houses: €${String(cash).padStart(5)} left, maintenance ${stats(cat, city).expenses}/day; plants affordable after 1 / 5 / 10 days: ${fixable.join(' / ')}`);
  }
  line('1. Houses built before any plant (nobody moves in, so no income; plants cost ' + (cat.buildings.solar.cost + cat.buildings.water.cost) + ')', '\n  ' + rows.join('\n  '));
}
// 2. All money into jobs and utilities, no homes
{
  const city = newCity();
  build(cat, city, 'solar', 12, 1); build(cat, city, 'water', 11, 1);
  for (let x = 1; x <= 3; x++) { build(cat, city, 'road', x, 11); build(cat, city, 'factory', x, 10); }
  const cash = city.treasury;
  const day = wait(city, 1);
  const house = build(cat, city, 'house', 1, 12) ; // needs a road: (1,11) is a road
  line('2. 3 factories, solar farm, water tower, 3 roads, no homes (€' + cash + ' left)', `daily balance ${day.balance}; can still build a house: ${house}`);
}
// 3. All money into jobs, parks and plants, nothing left for a house
{
  const city = newCity();
  build(cat, city, 'solar', 12, 1); build(cat, city, 'water', 11, 1);
  for (let x = 1; x <= 3; x++) { build(cat, city, 'road', x, 11); build(cat, city, 'factory', x, 10); }
  for (let x = 1; x <= 5; x++) build(cat, city, 'park', x, 2);
  const cash = city.treasury;
  const canBuild = build(cat, city, 'road', 1, 4) && build(cat, city, 'house', 1, 3);
  line('3. 3 factories, 5 parks, both plants, no homes (€' + cash + ' left)', `can still afford road + house: ${canBuild}; balance ${stats(cat, city).balance}/day; demolition rescue: ${JSON.stringify(rescue(cat, city))}`);
}
// 4. Debt with residents: waiting works if the balance is positive
{
  const city = newCity();
  build(cat, city, 'solar', 12, 1); build(cat, city, 'water', 11, 1);
  for (let x = 1; x <= 12; x++) { build(cat, city, 'road', x, 4); build(cat, city, 'house', x, 3); build(cat, city, 'house', x, 5); }
  const cash = city.treasury;
  const days = [];
  for (let i = 0; i < 12; i++) days.push(nextDay(cat, city).treasury);
  line('4. 24 houses, 12 roads, both plants, nothing else (€' + cash + ' left)', `treasury per day: ${days.join(', ')}`);
}
