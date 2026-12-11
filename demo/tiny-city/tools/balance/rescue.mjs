/**
 * Recovery test for cities that are in debt and losing money. Demolition is free, so the player's
 * only move without funds is to demolish. Rule: demolish the building whose removal improves the
 * daily balance most, until the balance is positive; then wait up to 120 days for the treasury to
 * reach zero. Development only.
 */
import { stats, nextDay, demolish } from './sim.mjs';

export function rescue(cat, city) {
  let demolished = 0;
  const best = () => {
    let pick = null;
    for (const [k, type] of [...city.tiles]) {
      const [x, y] = k.split(',').map(Number);
      city.tiles.delete(k);
      const balance = stats(cat, city).balance;
      city.tiles.set(k, type);
      if (!pick || balance > pick.balance) pick = { x, y, balance };
    }
    return pick;
  };
  while (stats(cat, city).balance <= 0 && city.tiles.size) {
    const p = best();
    demolish(city, p.x, p.y);
    demolished++;
  }
  if (stats(cat, city).balance <= 0) return { rescued: false, demolished, days: 0, reason: 'no income left' };
  for (let d = 1; d <= 120; d++) {
    nextDay(cat, city);
    if (city.treasury >= 0) return { rescued: true, demolished, days: d };
  }
  return { rescued: false, demolished, days: 120, reason: 'too slow' };
}
