/**
 * Reads demo/tiny-city/data/catalog.xml for the balancing tool. Development only: the application
 * never loads anything from tools/.
 *
 * The catalogue is a flat list of empty elements, so a small attribute parser is enough; no XML
 * library is needed. `overrides` change catalogue values in memory ({ shop: { jobs: 15 } } for a
 * building, { $simulation: { 'migration-limit': 5 } } for a rule element); the file on disk is never
 * written. `xml` is the modified catalogue text, which the Cypress check serves to the real page.
 */
import fs from 'node:fs';

const CATALOG_URL = new URL('../../data/catalog.xml', import.meta.url);

const attributes = text =>
  Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));

/** `attr="old"` -> `attr="new"` inside the first element that matches `open`, or add the attribute */
function setAttributes(xml, open, values) {
  return xml.replace(open, tag => {
    let out = tag;
    for (const [name, value] of Object.entries(values)) {
      const pattern = new RegExp(`(\\s${name}=")[^"]*(")`);
      out = pattern.test(out)
        ? out.replace(pattern, `$1${value}$2`)
        : out.replace(/\s*\/>$/, ` ${name}="${value}"/>`);
    }
    return out;
  });
}

/** The catalogue of Phases 0-4, before the Phase 4.5 balancing decisions. data/catalog.xml now carries the approved values. */
export const ORIGINAL = { $objective: { happiness: 75 }, factory: { cost: 2000 }, shop: { jobs: 10 } };

export function loadCatalog(overrides = {}) {
  let xml = fs.readFileSync(CATALOG_URL, 'utf8');
  for (const [key, values] of Object.entries(overrides)) {
    const open = key.startsWith('$')
      ? new RegExp(`<${key.slice(1)}\\b[^>]*?/>`)
      : new RegExp(`<building\\b[^>]*?type="${key}"[^>]*?/>`, 's');
    if (!open.test(xml)) throw new Error(`catalogue has no ${key}`);
    xml = setAttributes(xml, open, values);
  }
  const buildings = {};
  for (const m of xml.matchAll(/<building\b([^>]*?)\/>/gs)) {
    const a = attributes(m[1]);
    const n = name => Number(a[name] ?? 0) || 0;
    buildings[a.type] = {
      type: a.type,
      purchasable: a.purchasable === 'true',
      cost: n('cost'),
      maintenance: n('maintenance'),
      housing: n('housing'),
      jobs: n('jobs'),
      energyDemand: n('energy-demand'),
      waterDemand: n('water-demand'),
      energySupply: n('energy-supply'),
      waterSupply: n('water-supply'),
      requiresRoad: a['requires-road'] === 'true',
      connects: a.connects === 'true',
      amenity: n('amenity'),
      amenityRadius: a['amenity-radius'] === undefined ? -1 : n('amenity-radius'),
      pollution: n('pollution'),
      pollutionRadius: a['pollution-radius'] === undefined ? -1 : n('pollution-radius'),
    };
  }
  const rule = name => attributes(xml.match(new RegExp(`<${name}\\b([^>]*?)/>`, 's'))[1]);
  return {
    xml,
    buildings,
    economy: rule('economy'),
    happiness: rule('happiness'),
    simulation: rule('simulation'),
    objective: rule('objective'),
  };
}

/** Roles are found from the catalogue's numbers, not from type names */
export function roles(catalog) {
  const all = Object.values(catalog.buildings).filter(b => b.purchasable);
  const best = (list, key) => list.sort((a, b) => b[key] - a[key])[0];
  return {
    house: best(all.filter(b => b.housing > 0), 'housing'),
    shop: all.filter(b => b.jobs > 0 && b.pollution === 0).sort((a, b) => a.cost - b.cost)[0],
    factory: all.filter(b => b.jobs > 0 && b.pollution > 0)[0],
    park: all.filter(b => b.amenity > 0)[0],
    road: all.find(b => b.connects),
    solar: best(all.filter(b => b.energySupply > 0), 'energySupply'),
    water: best(all.filter(b => b.waterSupply > 0), 'waterSupply'),
  };
}
