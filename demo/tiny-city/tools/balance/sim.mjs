/**
 * An independent implementation of TINY-CITY.md's rules for balancing studies. It reads every number
 * from the catalogue (catalog.mjs); nothing about buildings is hard coded. Development only.
 *
 * It mirrors the application's formulas, including the integer forms: effective capacity, workforce,
 * migration and the six-decimal pre-rounding of happiness. `check.mjs` and the Cypress spec
 * `cypress/e2e/tiny-city-balance.cy.ts` compare it with the real page.
 */

/** "0.6" -> 6 / 10 as integers, so that floor(population x share) is exact */
function ratio(text) {
  const [whole, fraction = ''] = String(text ?? '0').split('.');
  return { num: Number(whole + fraction), den: 10 ** fraction.length };
}

export function newCity() {
  return { day: 1, treasury: 10000, population: 0, streak: 0, victoryDay: null, tiles: new Map() };
}

const key = (x, y) => `${x},${y}`;

export function canBuild(cat, city, type, x, y) {
  return !city.tiles.has(key(x, y)) && city.treasury >= cat.buildings[type].cost;
}

export function build(cat, city, type, x, y) {
  if (!canBuild(cat, city, type, x, y)) return false;
  city.treasury -= cat.buildings[type].cost;
  city.tiles.set(key(x, y), type);
  return true;
}

export function demolish(city, x, y) {
  city.tiles.delete(key(x, y));
}

const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function stats(cat, city) {
  const placed = [...city.tiles].map(([k, type]) => {
    const [x, y] = k.split(',').map(Number);
    return { x, y, b: cat.buildings[type] };
  });
  const sum = f => placed.reduce((a, o) => a + o.b[f], 0);
  const access = new Set();
  placed.filter(o => o.b.connects).forEach(o => NEIGHBOURS.forEach(([dx, dy]) => access.add(key(o.x + dx, o.y + dy))));
  const operating = o => !o.b.requiresRoad || access.has(key(o.x, o.y));
  const energyDemand = sum('energyDemand');
  const waterDemand = sum('waterDemand');
  const energySupply = sum('energySupply');
  const waterSupply = sum('waterSupply');
  const effective = capacity => {
    let c = capacity;
    if (energyDemand > 0) c = Math.min(c, Math.floor((capacity * Math.min(energySupply, energyDemand)) / energyDemand));
    if (waterDemand > 0) c = Math.min(c, Math.floor((capacity * Math.min(waterSupply, waterDemand)) / waterDemand));
    return c;
  };
  const roadHousing = placed.filter(operating).reduce((a, o) => a + o.b.housing, 0);
  const roadJobs = placed.filter(operating).reduce((a, o) => a + o.b.jobs, 0);
  const effectiveHousing = effective(roadHousing);
  const effectiveJobs = effective(roadJobs);

  const share = ratio(cat.economy['workforce-share']);
  const workforce = Math.floor((city.population * share.num) / share.den);
  const employment = Math.min(workforce, effectiveJobs);
  const coverage = (supply, demand) => (demand > 0 ? Math.min(1, supply / demand) : 1);
  const employmentCoverage = workforce > 0 ? employment / workforce : 1;
  const energyCoverage = coverage(energySupply, energyDemand);
  const waterCoverage = coverage(waterSupply, waterDemand);

  const h = cat.happiness;
  const effects = placed.filter(o => o.b.amenity > 0 || o.b.pollution > 0);
  const scores = placed.filter(o => o.b.housing > 0).map(house =>
    Math.max(
      Number(h['amenity-min']),
      Math.min(
        Number(h['amenity-max']),
        effects.reduce((a, s) => {
          const d = Math.abs(s.x - house.x) + Math.abs(s.y - house.y);
          return a + (d <= s.b.amenityRadius ? s.b.amenity : 0) - (d <= s.b.pollutionRadius ? s.b.pollution : 0);
        }, 0),
      ),
    ),
  );
  const cityAmenity = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
  const raw =
    Number(h.base) +
    Number(h['employment-weight']) * employmentCoverage +
    Number(h['energy-weight']) * energyCoverage +
    Number(h['water-weight']) * waterCoverage +
    cityAmenity;
  const happiness = Math.round(Math.max(0, Math.min(100, Math.round(raw * 1e6) / 1e6)));

  const income = Number(cat.economy['income-per-resident']) * city.population + Number(cat.economy['income-per-employee']) * employment;
  const expenses = sum('maintenance');
  const target = Math.floor((effectiveHousing * happiness) / 100);
  const limit = Number(cat.simulation['migration-limit']);
  const migration = Math.max(Math.min(target - city.population, limit), -limit, -city.population);
  const goal = cat.objective;
  const met =
    city.population >= Number(goal.population) && happiness >= Number(goal.happiness) && income - expenses >= Number(goal.balance);
  return {
    energyDemand, waterDemand, energySupply, waterSupply, effectiveHousing, effectiveJobs, workforce, employment,
    employmentCoverage, energyCoverage, waterCoverage, cityAmenity, happiness, income, expenses, balance: income - expenses,
    target, migration, met,
  };
}

/** Next Day, as the application does it: settle with the pre-turn statistics, then judge post-turn */
export function nextDay(cat, city) {
  const pre = stats(cat, city);
  const report = {
    day: city.day, income: pre.income, expenses: pre.expenses, balance: pre.balance, happiness: pre.happiness,
    effectiveHousing: pre.effectiveHousing, target: pre.target, populationBefore: city.population, migration: pre.migration,
  };
  city.treasury += pre.balance;
  city.population += pre.migration;
  city.day += 1;
  const post = stats(cat, city);
  city.streak = post.met ? city.streak + 1 : 0;
  if (city.streak >= Number(cat.objective.days) && city.victoryDay === null) city.victoryDay = report.day;
  return { ...report, population: city.population, treasury: city.treasury, met: post.met, streak: city.streak, postHappiness: post.happiness, postBalance: post.balance };
}
