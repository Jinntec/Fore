/**
 * Detailed report and replay routes for chosen catalogues. Development only.
 *   node detail.mjs
 * Writes results/detail-<name>.md and routes/routes.json (the fastest route of every family, plus a control); they are replayed in the real
 * application by cypress/e2e/tiny-city-balance.cy.ts.
 */
import fs from 'node:fs';
import { loadCatalog, ORIGINAL } from './catalog.mjs';
import { search } from './search.mjs';
import { play, sequence } from './strategy.mjs';

const catalogues = {
  original: ORIGINAL, // Phases 0-4
  production: {}, // data/catalog.xml as approved in Phase 4.5
};
const slug = s => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
const dir = p => new URL(p, import.meta.url);

const allRoutes = [];
for (const [name, overrides] of Object.entries(catalogues)) {
  const cat = loadCatalog(overrides);
  const result = search(overrides, { keepLogs: true });
  const lines = [`## Catalogue: ${name} ${JSON.stringify(overrides)}`, ''];
  const picked = new Map();
  for (const f of result.families.sort((a, b) => (a.fastest?.victoryDay ?? 99) - (b.fastest?.victoryDay ?? 99) || (b.fastest?.minTreasury ?? -1e9) - (a.fastest?.minTreasury ?? -1e9))) {
    for (const [kind, r] of [['fastest', f.fastest], ['safest', f.safest]]) {
      if (!r || (kind === 'safest' && f.safest?.label === f.fastest?.label)) continue;
      const key = r.label;
      picked.set(key, { family: f.family, kind, r });
      const c = r.counts;
      lines.push(`### ${f.family} (${kind}): ${r.label}`, '',
        `- victory day ${r.victoryDay}; minimum treasury €${r.minTreasury}; treasury at victory €${r.finalTreasury}; viable recipes in this family: ${f.viable} of ${f.tried}`,
        `- population ${r.population}, happiness ${r.happiness}, daily balance €${r.balance}; goal margins: population +${r.popMargin}, happiness +${r.hapMargin}`,
        `- buildings: ${Object.entries(c).map(([t, n]) => `${n} ${t}`).join(', ')}`,
        `- energy demand/supply ${r.energy}; water demand/supply ${r.water}; ${r.jobs}`,
        `- stability: direction reversals in the last 8 days ${r.reversals}, population range ${r.popRange}; still a winner on ${r.hold.holds} of the next 10 days`,
        `- recovery: days in debt ${r.debtDays}; ${r.minTreasury < 0 ? 'ended with a positive treasury: ' + r.recovered : 'never in debt'}`,
        `- construction: ${sequence(r.log).join('; ')}`, '');
    }
  }
  fs.writeFileSync(dir(`results/detail-${name}.md`), lines.join('\n'));
  // routes for the real application
  for (const [label, { family, kind, r }] of picked) {
    const route = {
      catalogue: name, overrides, xml: cat.xml, family, kind, label, won: r.won, victoryDay: r.victoryDay,
      builds: r.log.map(([day, what]) => { const [type, xy] = what.split(' '); const [x, y] = xy.split(',').map(Number); return { day, type, x, y }; }),
      expected: r.days.map(d => ({ day: d.day, income: d.income, expenses: d.expenses, migration: d.migration, population: d.population, treasury: d.treasury, happiness: d.happiness, streak: d.streak })),
    };
    if (kind === 'fastest') allRoutes.push(route);
  }
  console.log(name, 'families', result.families.length, 'routes', picked.size);
}

// the dead end of the original catalogue: houses alone, played on the production catalogue, never reaches the goal
{
  const overrides = catalogues.production;
  const cat = loadCatalog(overrides);
  const r = play(cat, { house: 14, order: 'balanced' }, { maxDays: 25, untilVictory: false });
  const route = {
    catalogue: 'production', overrides, xml: cat.xml, family: 'houses only', kind: 'control', label: r.label, won: r.victoryDay !== null, victoryDay: r.victoryDay,
    builds: r.log.map(([day, what]) => { const [type, xy] = what.split(' '); const [x, y] = xy.split(',').map(Number); return { day, type, x, y }; }),
    expected: r.days.map(d => ({ day: d.day, income: d.income, expenses: d.expenses, migration: d.migration, population: d.population, treasury: d.treasury, happiness: d.happiness, streak: d.streak })),
  };
  allRoutes.push(route);
  fs.writeFileSync(dir('routes/routes.json'), JSON.stringify(allRoutes));
  console.log('control: houses only on the production catalogue, victory:', route.victoryDay);
}
