/**
 * Runs the search for every combination of catalogue levers, 8 processes at a time, and writes
 * results/grid.json. Development only.   node grid.mjs
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const levers = {
  happiness: [75, 80, 85],
  shopJobs: [10, 15, 20],
  factoryCost: [2000, 1500, 1000],
  parkCost: [300, 200, 100],
};
const jobs = [];
for (const happiness of levers.happiness)
  for (const shopJobs of levers.shopJobs)
    for (const factoryCost of levers.factoryCost)
      for (const parkCost of levers.parkCost)
        jobs.push({
          key: { happiness, shopJobs, factoryCost, parkCost },
          overrides: { $objective: { happiness }, shop: { jobs: shopJobs }, factory: { cost: factoryCost }, park: { cost: parkCost } },
        });

const results = [];
let next = 0, running = 0;
function launch() {
  while (running < 8 && next < jobs.length) {
    const job = jobs[next++];
    running++;
    const child = spawn('node', ['search.mjs', JSON.stringify(job.overrides)], { cwd: new URL('.', import.meta.url).pathname });
    let out = '';
    child.stdout.on('data', d => (out += d));
    child.on('close', () => {
      running--;
      results.push({ ...job, result: JSON.parse(out) });
      process.stderr.write(`${results.length}/${jobs.length}\r`);
      if (results.length === jobs.length) {
        fs.writeFileSync(new URL('results/grid.json', import.meta.url), JSON.stringify(results));
        console.log('done');
      } else launch();
    });
  }
}
launch();
