/**
 * Long-run population stability of every recipe that is viable on a catalogue: after the win and a
 * settling time, does the population still swing? Development only.
 *   node oscillation.mjs ['{"overrides":1}']
 * The city is left alone (nothing built) from the moment the queue is finished until day 60.
 */
import { loadCatalog } from './catalog.mjs';
import { play, makeQueue } from './strategy.mjs';
import { recipes, family } from './search.mjs';

const overrides = JSON.parse(process.argv[2] ?? '{}');
const cat = loadCatalog(overrides);
const stats = {};
for (const recipe of recipes()) {
  const r = play(cat, recipe, { maxDays: 60, untilVictory: false });
  if (!r.won || r.minTreasury < 0) continue;
  const late = r.days.filter(d => d.day >= 25);
  const pops = late.map(d => d.population);
  const swing = Math.max(...pops) - Math.min(...pops);
  const flips = late.map(d => Math.sign(d.migration)).filter(Boolean).filter((s, i, a) => i > 0 && s !== a[i - 1]).length;
  const keeps = late.filter(d => d.met).length;
  const f = family(recipe);
  const e = (stats[f] ??= { n: 0, swing: 0, swingMax: 0, flips: 0, oscillating: 0, losesGoal: 0, label: '' });
  e.n++; e.swing += swing; e.flips += flips;
  if (swing > e.swingMax) { e.swingMax = swing; e.label = r.label; }
  if (flips >= 4 && swing >= 4) e.oscillating++;
  if (keeps < late.length) e.losesGoal++;
}
console.log(JSON.stringify(overrides));
for (const [f, e] of Object.entries(stats))
  console.log(`${f.padEnd(28)} won ${String(e.n).padStart(4)}  mean swing ${(e.swing / e.n).toFixed(1)}  largest ${e.swingMax} (${e.label})  oscillating (>=4 reversals, swing >= 4): ${e.oscillating}  lose the goal again after day 25: ${e.losesGoal}`);
