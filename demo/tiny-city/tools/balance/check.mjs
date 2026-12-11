// Regression check: the route of Phase 4 (cypress/e2e/tiny-city.cy.ts, "playability route") on the baseline catalogue.
import { loadCatalog } from './catalog.mjs';
import { newCity, build, nextDay } from './sim.mjs';
const cat = loadCatalog(); const city = newCity();
build(cat, city, 'solar', 12, 12); build(cat, city, 'water', 11, 12);
for (let x = 1; x <= 11; x++) build(cat, city, 'road', x, 6);
for (let x = 1; x <= 11; x++) build(cat, city, 'house', x, 5);
build(cat, city, 'shop', 1, 7); build(cat, city, 'shop', 2, 7);
const later = { 10: 3, 13: 4, 15: 5, 17: 6 };
const rows = [];
for (let d = 1; d <= 17; d++) { if (later[d]) build(cat, city, 'shop', later[d], 7); const r = nextDay(cat, city); rows.push([r.day, r.income, r.expenses, r.migration, r.population, r.treasury, r.happiness, r.streak].join(',')); }
console.log(rows.join(' | ')); console.log('victory day', city.victoryDay);
