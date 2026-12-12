/* eslint-disable no-unused-expressions */
/**
 * Tiny City - Phase 7: map views and history chart. The views are one derived string
 * (stats/overlay-map, ' x,y:value|level ' per tile) for the view named by ui/overlay; the chart
 * scales are derived from the committed reports.
 */
import { expect } from '@open-wc/testing';

import {
  city,
  tile,
  catalog,
  run,
  stats,
  doc,
  history,
  authoritative,
  nextDay,
} from './tiny-city-model.js';

const view = v => ["instance('ui')/overlay", `'${v}'`];
const demolish = (x, y) => tile(x, y, 'grass');

/** overlay-map as { 'x,y': 'value|level' } */
const entries = el =>
  Object.fromEntries(
    stats(el)
      ['overlay-map'].trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(e => e.split(':')),
  );

const serialized = (el, id) => new XMLSerializer().serializeToString(doc(el, id));

/** a road at row 6, two houses, a park, a factory, a shop without road, both plants */
const town = [
  tile(1, 6, 'road'),
  tile(2, 6, 'road'),
  tile(3, 6, 'road'),
  tile(1, 5, 'house'),
  tile(2, 5, 'house'),
  tile(1, 4, 'park'),
  tile(4, 5, 'factory'),
  tile(8, 8, 'shop'),
  tile(1, 12, 'solar'),
  tile(2, 12, 'water'),
];

const views = {
  build: town,
  none: [view('none')],
  pollution: [view('pollution')],
  amenity: [view('amenity')],
  road: [view('road')],
  utility: [view('utility')],
};

async function built() {
  const el = await city(views);
  await run(el, 'build');
  return el;
}

describe('Tiny City map views (Phase 7)', () => {
  it('shows nothing in the normal view', async () => {
    const el = await built();
    expect(stats(el)['overlay-map']).to.equal('');
  });

  it('pollution: sums factories within their radius, with a level per band', async () => {
    const el = await built();
    await run(el, 'pollution');
    const map = entries(el);
    // the factory at (4,5) pollutes 20 within distance 3
    expect(map['4,5']).to.equal('20|low');
    expect(map['1,5']).to.equal('20|low');
    expect(map['4,8']).to.equal('20|low');
    expect(map['4,9'], 'outside the radius').to.be.undefined;
    expect(map['12,12']).to.be.undefined;
  });

  it('pollution: adds up several factories and caps at the catalogue maximum', async () => {
    const el = await city({
      build: [
        tile(5, 5, 'factory'),
        tile(6, 5, 'factory'),
        tile(7, 5, 'factory'),
        tile(8, 5, 'factory'),
      ],
      pollution: [view('pollution')],
      heavy: [catalog('factory', 'pollution', 40)],
    });
    await run(el, 'build');
    await run(el, 'pollution');
    expect(entries(el)['6,5']).to.equal('80|high');
    await run(el, 'heavy');
    expect(entries(el)['6,5'], 'capped at pollution-max').to.equal('100|high');
  });

  it('amenity: a home’s own score, parks minus factories, only for homes', async () => {
    const el = await built();
    await run(el, 'amenity');
    const map = entries(el);
    expect(Object.keys(map).sort()).to.deep.equal(['1,5', '2,5']);
    // park +10 (within 2) and factory -20 (within 3): (1,5) is at distance 3 from the factory
    expect(map['1,5']).to.equal('-10|bad');
    expect(map['2,5']).to.equal('-10|bad');
  });

  it('road access: every building that needs a road, and whether it has one', async () => {
    const el = await built();
    await run(el, 'road');
    expect(entries(el)).to.deep.equal({
      '1,5': 'yes|good',
      '2,5': 'yes|good',
      '4,5': 'no|bad',
      '8,8': 'no|bad',
    });
  });

  it('utility: one city-wide coverage for every consumer, plants marked as suppliers', async () => {
    const el = await city({ ...views, unplug: [demolish(2, 12)] });
    await run(el, 'build');
    await run(el, 'utility');
    let map = entries(el);
    expect(map['1,12']).to.equal('S|supply');
    expect(map['2,12']).to.equal('S|supply');
    expect(map['1,5']).to.equal('100%|good');
    expect(map['8,8']).to.equal('100%|good');
    await run(el, 'unplug');
    map = entries(el);
    // no water anywhere: every consumer says the same, wherever it stands
    expect(map['1,5']).to.equal('0%|bad');
    expect(map['8,8']).to.equal('0%|bad');
    expect(map['2,12']).to.be.undefined;
  });

  it('follows the city: building and demolishing updates the view that is open', async () => {
    const el = await city({
      ...views,
      more: [tile(6, 6, 'house')],
      gone: [demolish(4, 5)],
    });
    await run(el, 'build');
    await run(el, 'road');
    await run(el, 'more');
    expect(entries(el)['6,6']).to.equal('no|bad');
    await run(el, 'pollution');
    expect(entries(el)['4,5']).to.equal('20|low');
    await run(el, 'gone');
    expect(entries(el)).to.deep.equal({});
  });

  it('switching views changes no persistent state', async () => {
    const el = await built();
    const before = [serialized(el, 'city'), serialized(el, 'history'), authoritative(el)];
    for (const v of ['pollution', 'amenity', 'road', 'utility', 'none']) {
      await run(el, v);
    }
    expect([serialized(el, 'city'), serialized(el, 'history'), authoritative(el)]).to.deep.equal(
      before,
    );
  });

  it('scales the charts from the committed reports', async () => {
    const el = await city({ ...views, day: [nextDay] });
    await run(el, 'build');
    for (let i = 0; i < 3; i += 1) await run(el, 'day');
    const reports = history(el);
    expect(reports).to.have.length(3);
    expect(Number(stats(el)['chart-population-max'])).to.equal(
      Math.max(100, ...reports.map(r => Number(r.population))),
    );
    expect(Number(stats(el)['chart-treasury-max'])).to.equal(
      Math.max(1, ...reports.map(r => Math.abs(Number(r.treasury)))),
    );
  });

  it('draws one bar per report, as tall as its value, debt kept apart', async () => {
    const el = await city({
      ...views,
      day: [nextDay],
      debt: [["instance('city')/treasury", "'-500'"]],
    });
    await run(el, 'build');
    await run(el, 'day');
    await run(el, 'day');
    await run(el, 'debt');
    await run(el, 'day');
    const reports = history(el);
    /** the heights (percent) of the bars in a polygon: the second point of each group of four */
    const heights = name => {
      const points = stats(el)[name].split(', ');
      expect(points, name).to.have.length(reports.length * 4);
      return reports.map((_, i) => 100 - parseFloat(points[i * 4 + 1].split(' ')[1]));
    };
    const max = stat => Number(stats(el)[stat]);
    heights('chart-population-shape').forEach((h, i) =>
      expect(h).to.be.closeTo((100 * reports[i].population) / max('chart-population-max'), 0.1),
    );
    const treasury = heights('chart-treasury-shape');
    const debt = heights('chart-debt-shape');
    reports.forEach((r, i) => {
      const share = (100 * Math.abs(r.treasury)) / max('chart-treasury-max');
      expect(treasury[i]).to.be.closeTo(r.treasury > 0 ? share : 0, 0.1);
      expect(debt[i]).to.be.closeTo(r.treasury < 0 ? share : 0, 0.1);
    });
    expect(reports.at(-1).treasury).to.be.a('string').and.match(/^-/);
  });
});
