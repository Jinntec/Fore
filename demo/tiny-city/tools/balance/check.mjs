// Regression check: the route of cypress/e2e/tiny-city.cy.ts ("playability route") on the production catalogue
// (data/catalog.xml), or with `--original` on the catalogue of Phases 0-4 (route B of Phase 4, victory on day 17).
import { loadCatalog, ORIGINAL } from './catalog.mjs';
import { newCity, build, nextDay } from './sim.mjs';
const original = process.argv.includes('--original');
const cat = loadCatalog(original ? ORIGINAL : {}); const city = newCity();
build(cat, city, 'solar', 12, 12); build(cat, city, 'water', 11, 12);
for (let x = 1; x <= 11; x++) build(cat, city, 'road', x, 6);
for (let x = 1; x <= 11; x++) build(cat, city, 'house', x, 5);
build(cat, city, 'shop', 1, 7); build(cat, city, 'shop', 2, 7);
const later = original ? { 10: 3, 13: 4, 15: 5, 17: 6 } : {};
const days = original ? 17 : 15;
console.log('treasury after building', city.treasury);
const rows = [];
for (let d = 1; d <= days; d++) { if (later[d]) build(cat, city, 'shop', later[d], 7); const r = nextDay(cat, city); rows.push([r.day, r.income, r.expenses, r.migration, r.population, r.treasury, r.happiness, r.streak]); }
console.log(rows.map(r => '[' + r.join(', ') + '],').join('\n')); console.log('victory day', city.victoryDay);
