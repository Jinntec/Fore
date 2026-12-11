/**
 * Strategies for the balancing tool: a fixed town layout, a build queue made from a recipe
 * ({ house, shop, factory, park } counts and an order) and a simple player policy. Development only.
 *
 * Layout (x = column 1-12, y = row 1-12). Everything is chosen so that no two roles disturb each other:
 *   y=1        utilities (they need no road)
 *   y=2, y=6   parks, 3 houses each in range (radius 2), next to house rows y=3 and y=5
 *   y=3, y=5   houses, road at y=4 serves both rows
 *   y=7, y=9   shops, road at y=8
 *   y=10, y=12 factories, road at y=11. Row 10 is 5 rows from the nearest house row: out of pollution range (3)
 * A "dense" variant puts factories at y=6 next to the houses, to measure what pollution costs.
 */
import { newCity, build, nextDay, stats } from './sim.mjs';
import { roles } from './catalog.mjs';

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const columns = range(1, 12);

export const slots = {
  house: columns.flatMap(x => [[x, 3], [x, 5]]),
  shop: columns.flatMap(x => [[x, 7], [x, 9]]),
  factory: columns.flatMap(x => [[x, 10], [x, 12]]),
  factoryDense: columns.flatMap(x => [[x, 6]]),
  park: [2, 5, 8, 11, 3, 6, 9, 12].flatMap(x => [[x, 2], [x, 6]]),
  solar: range(8, 12).map(x => [x, 1]),
  water: range(4, 7).map(x => [x, 1]),
};
const roadRow = { house: 4, shop: 8, factory: 11, factoryDense: 7 };

/** items in the order the player builds them */
export function makeQueue(recipe) {
  const counts = { house: recipe.house, shop: recipe.shop ?? 0, factory: recipe.factory ?? 0, park: recipe.park ?? 0 };
  const items = [];
  for (const [type, n] of Object.entries(counts)) {
    const slotKey = type === 'factory' && recipe.dense ? 'factoryDense' : type;
    for (let k = 0; k < n; k++) {
      const [x, y] = slots[slotKey][k];
      const employer = type === 'shop' || type === 'factory';
      let key = (k + 0.5) / n; // balanced interleaving
      if (recipe.order === 'houses-first') key = type === 'house' ? key / 10 : 1 + key;
      if (recipe.order === 'jobs-first') key = employer ? key / 10 : 1 + key;
      if (recipe.order === 'parks-last') key = type === 'park' ? 2 + key : key;
      items.push({ type, x, y, key, roadY: roadRow[type === 'factory' && recipe.dense ? 'factoryDense' : type] });
    }
  }
  return items.sort((a, b) => a.key - b.key);
}

const label = recipe =>
  `H${recipe.house} S${recipe.shop ?? 0} F${recipe.factory ?? 0} P${recipe.park ?? 0} ${recipe.order}${recipe.dense ? ' dense' : ''}`;

/**
 * Plays a recipe: each day it builds from the queue, in order, while the treasury can pay for the
 * next package (the building, a missing road tile in front of it and the power or water plant it
 * makes necessary), then presses Next day. `reserve` is the money the player keeps back.
 */
export function play(cat, recipe, { maxDays = 80, reserve = 0, untilVictory = true } = {}) {
  const r = roles(cat);
  const city = newCity();
  const queue = makeQueue(recipe);
  const counts = {};
  const log = []; // [day, "type x,y"...]
  const days = [];
  let minTreasury = city.treasury;
  const place = (type, x, y, day) => {
    if (!build(cat, city, type, x, y)) throw new Error(`cannot place ${type}`);
    counts[type] = (counts[type] ?? 0) + 1;
    log.push([day, `${type} ${x},${y}`]);
  };
  const free = (type, n) => slots[type].find(([x, y]) => !city.tiles.has(`${x},${y}`));
  let pointer = 0;
  while (city.day <= maxDays) {
    while (pointer < queue.length) {
      const item = queue[pointer];
      const b = cat.buildings[item.type];
      const plan = [[item.type, item.x, item.y]];
      let cost = b.cost;
      if (b.requiresRoad && !city.tiles.has(`${item.x},${item.roadY}`)) {
        plan.unshift(['road', item.x, item.roadY]);
        cost += r.road.cost;
      }
      // would the new building exceed what the plants supply?
      const demand = f => [...city.tiles.values()].reduce((a, t) => a + cat.buildings[t][f], 0) + b[f === 'energyDemand' ? 'energyDemand' : 'waterDemand'];
      const planned = t => plan.filter(p => p[0] === t).length;
      const supply = f => [...city.tiles.values()].reduce((a, t) => a + cat.buildings[t][f], 0);
      if (demand('energyDemand') > supply('energySupply')) { plan.push(['solar', ...free('solar')]); cost += r.solar.cost; }
      if (demand('waterDemand') > supply('waterSupply')) { plan.push(['water', ...free('water')]); cost += r.water.cost; }
      if (city.treasury - cost < reserve) break;
      for (const [t, x, y] of plan) place(t, x, y, city.day);
      pointer++;
    }
    minTreasury = Math.min(minTreasury, city.treasury);
    const beforeCounts = { ...counts };
    const report = nextDay(cat, city);
    const s = stats(cat, city);
    days.push({ ...report, counts: beforeCounts, energyDemand: s.energyDemand, energySupply: s.energySupply, waterDemand: s.waterDemand, waterSupply: s.waterSupply, effectiveJobs: s.effectiveJobs, workforce: s.workforce, queueLeft: queue.length - pointer });
    minTreasury = Math.min(minTreasury, city.treasury);
    if (untilVictory && city.victoryDay !== null) break;
  }
  // does the city stay a winner? ten more days without building: how often is the goal still met
  let holds = 0, endBalance = null, lowAfter = city.treasury;
  if (city.victoryDay !== null && untilVictory) {
    for (let i = 0; i < 10; i++) {
      const r = nextDay(cat, city);
      if (r.met) holds++;
      endBalance = r.postBalance;
      lowAfter = Math.min(lowAfter, city.treasury);
    }
    minTreasury = Math.min(minTreasury, lowAfter);
  }
  const hold = { holds, endBalance, endTreasury: city.treasury };
  return summarize(cat, recipe, city, days, log, minTreasury, pointer === queue.length, hold);
}

function summarize(cat, recipe, city, days, log, minTreasury, builtAll, hold) {
  // a recipe whose later items were still unbuilt at victory is really a smaller recipe: not counted as won
  const won = city.victoryDay !== null && builtAll;
  const last = days[days.length - 1];
  // population stability over the days around the goal: reversals of the migration direction, and range
  const tail = days.slice(-8);
  const signs = tail.map(d => Math.sign(d.migration)).filter(s => s !== 0);
  const reversals = signs.filter((s, i) => i > 0 && s !== signs[i - 1]).length;
  const pops = tail.map(d => d.population);
  const debtDays = days.filter(d => d.treasury < 0).length;
  // margins over the five days that made the win: how far above the goal the city stayed
  const popMargin = Math.min(...days.slice(-5).map(d => d.population)) - Number(cat.objective.population);
  const hapMargin = Math.min(...days.slice(-5).map(d => d.postHappiness)) - Number(cat.objective.happiness);
  const minDay = days.reduce((m, d) => (d.treasury < m.treasury ? d : m), days[0]);
  return {
    label: label(recipe), recipe, won, victoryDay: city.victoryDay,
    minTreasury, finalTreasury: last.treasury, population: last.population, happiness: last.postHappiness,
    balance: last.postBalance, counts: last.counts, energy: `${last.energyDemand}/${last.energySupply}`, water: `${last.waterDemand}/${last.waterSupply}`,
    jobs: `${last.workforce} workers / ${last.effectiveJobs} jobs`, reversals, popRange: Math.max(...pops) - Math.min(...pops),
    popMargin, hapMargin, debtDays, recovered: debtDays === 0 || last.treasury >= 0, daysPlayed: days.length, hold, days, log, city,
  };
}

/** the build sequence as "day 1: house 1,3 ..." lines, runs of the same type compressed */
export function sequence(log) {
  const byDay = new Map();
  for (const [day, what] of log) byDay.set(day, [...(byDay.get(day) ?? []), what]);
  return [...byDay].map(([day, items]) => {
    const groups = [];
    for (const it of items) {
      const type = it.split(' ')[0];
      const g = groups.at(-1);
      if (g && g.type === type) g.n++; else groups.push({ type, n: 1 });
    }
    return `day ${day}: ${groups.map(g => `${g.n} ${g.type}`).join(', ')}`;
  });
}
