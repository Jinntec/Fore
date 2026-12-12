/* eslint-disable no-unused-expressions */
/**
 * Tiny City (demo/tiny-city) - Phase 2: reactive statistics.
 *
 * The model under test is the demo's own: its <fx-model> is taken from demo/tiny-city/index.html,
 * so these tests check the formulas the game uses, not a copy. Tiles and catalogue values are
 * changed directly with fx-setvalue; construction rules are covered by cypress/e2e/tiny-city.cy.ts.
 *
 * Each action changes inputs of one kind only (tiles, population or one catalogue value). This was
 * needed on `dev`, where a calculate joining two chains whose inputs change in the same action keeps
 * a stale value (demo/tiny-city/FORE-ISSUES.md #13). The merged model-changesets fixes that; the
 * Phase 3 tests (tiny-city-neighbourhood.test.js) change several inputs per action on purpose.
 */
import { expect } from '@open-wc/testing';

import {
  city,
  tile,
  catalog,
  population,
  run,
  stats,
  pick,
  expectFinite,
  authoritative,
} from './tiny-city-model.js';

describe('Tiny City statistics', () => {
  it('only calculates derived nodes: statistics and the transient staging areas', async () => {
    const el = await city();
    const refs = Array.from(el.querySelectorAll('fx-bind')).map(b => b.getAttribute('ref'));
    // 49 statistics, 5 judgements of a staged save and 2 of a rule draft; never city, history or catalogue
    expect(refs).to.have.length(56);
    expect(refs.filter(r => r.startsWith("instance('stats')/"))).to.have.length(49);
    refs.forEach(ref => expect(ref, ref).to.match(/^instance\('(stats|import|draft)'\)\//));
  });

  it('gives an empty city zero statistics and full coverage', async () => {
    const el = await city();
    expect(stats(el)).to.deep.equal({
      'installed-housing': '0',
      'installed-jobs': '0',
      'energy-demand': '0',
      'water-demand': '0',
      'energy-supply': '0',
      'water-supply': '0',
      'road-access': '  ',
      'road-tiles': '  ',
      'road-housing': '0',
      'road-jobs': '0',
      'energy-coverage': '1',
      'water-coverage': '1',
      'utility-coverage': '1',
      'effective-housing': '0',
      'effective-jobs': '0',
      workforce: '0',
      employment: '0',
      income: '0',
      expenses: '0',
      balance: '0',
      'employment-coverage': '1',
      'city-amenity': '0',
      happiness: '100',
      'unconnected-buildings': '0',
      overcrowding: '0',
      'target-population': '0',
      'projected-migration': '0',
      unemployment: '0',
      'objective-met': '0',
      // Phase 5.5: contextual guidance
      'home-cost': '500',
      'road-cost': '50',
      'energy-source-cost': '1200',
      'water-source-cost': '900',
      'essential-cost': '500',
      'essential-needs': 'House (€500)',
      'target-balance': '0',
      runway: '-1',
      'dead-end': '0',
      'start-risk': '0',
      'debt-state': '0',
      'loss-risk': '0',
      issues: '0',
      // Phase 7: nothing to show in the normal view; chart scales before the first day
      'overlay-map': '',
      'chart-population-max': '100',
      'chart-treasury-max': '1',
      'chart-population-shape': '',
      'chart-treasury-shape': '',
      'chart-debt-shape': '',
      // Phase 8: the shipped rules
      'custom-rules': '0',
    });
  });

  it('sums one building of each type from the catalogue (Phase 2 acceptance)', async () => {
    const el = await city({
      build: [
        tile(3, 3, 'house'),
        tile(5, 5, 'shop'),
        tile(7, 7, 'factory'),
        tile(9, 9, 'road'),
        tile(1, 12, 'park'),
        tile(12, 1, 'solar'),
        tile(12, 12, 'water'),
      ],
    });
    await run(el, 'build');
    expect(
      pick(
        el,
        'installed-housing',
        'installed-jobs',
        'energy-demand',
        'water-demand',
        'energy-supply',
        'water-supply',
        'expenses',
      ),
    ).to.deep.equal({
      'installed-housing': 10,
      'installed-jobs': 60,
      'energy-demand': 20,
      'water-demand': 10,
      'energy-supply': 50,
      'water-supply': 100,
      expenses: 64,
    });
    // nothing is next to the road: disconnected buildings provide no homes or jobs
    expect(
      pick(el, 'road-housing', 'road-jobs', 'effective-housing', 'effective-jobs'),
    ).to.deep.equal({
      'road-housing': 0,
      'road-jobs': 0,
      'effective-housing': 0,
      'effective-jobs': 0,
    });
    expect(pick(el, 'income', 'balance')).to.deep.equal({ income: 0, balance: -64 });
    expectFinite(el);
  });

  it('gives a building road access only through an orthogonally adjacent road, without wrapping', async () => {
    const el = await city({
      house: [tile(1, 1, 'house')],
      diagonal: [tile(2, 2, 'road')],
      wrapped: [tile(12, 1, 'road'), tile(1, 12, 'road')],
      adjacent: [tile(2, 1, 'road')],
      demolishRoad: [tile(2, 1, 'grass')],
    });
    await run(el, 'house');
    await run(el, 'diagonal');
    expect(pick(el, 'road-housing')['road-housing'], 'diagonal').to.equal(0);
    await run(el, 'wrapped');
    expect(pick(el, 'road-housing')['road-housing'], 'opposite edges').to.equal(0);
    await run(el, 'adjacent');
    expect(pick(el, 'road-housing')['road-housing'], 'adjacent').to.equal(10);
    await run(el, 'demolishRoad');
    expect(pick(el, 'road-housing')['road-housing'], 'road demolished').to.equal(0);
  });

  it('recalculates after construction and demolition, in both directions', async () => {
    const el = await city({
      town: [
        catalog('shop', 'jobs', 10),
        tile(3, 3, 'house'),
        tile(3, 4, 'road'),
        tile(4, 4, 'shop'),
        tile(10, 10, 'solar'),
        tile(11, 10, 'water'),
      ],
      demolishHouse: [tile(3, 3, 'grass')],
      rebuildHouse: [tile(3, 3, 'house')],
      demolishSolar: [tile(10, 10, 'grass')],
    });
    await run(el, 'town');
    expect(pick(el, 'effective-housing', 'effective-jobs', 'expenses')).to.deep.equal({
      'effective-housing': 10,
      'effective-jobs': 10,
      expenses: 5 + 1 + 8 + 10 + 8,
    });
    await run(el, 'demolishHouse');
    expect(pick(el, 'installed-housing', 'effective-housing', 'energy-demand')).to.deep.equal({
      'installed-housing': 0,
      'effective-housing': 0,
      'energy-demand': 3,
    });
    await run(el, 'rebuildHouse');
    expect(pick(el, 'effective-housing')['effective-housing']).to.equal(10);
    await run(el, 'demolishSolar');
    expect(pick(el, 'energy-coverage', 'effective-housing', 'effective-jobs')).to.deep.equal({
      'energy-coverage': 0,
      'effective-housing': 0,
      'effective-jobs': 0,
    });
    expectFinite(el);
  });

  it('follows building types placed after the model was built (house first, power later)', async () => {
    // at load the city is empty: no demand, no supply, no roads, no houses
    const el = await city({
      house: [tile(6, 6, 'house'), tile(6, 7, 'road')],
      water: [tile(1, 1, 'water')],
      solar: [tile(2, 1, 'solar')],
    });
    await run(el, 'house');
    expect(
      pick(el, 'energy-coverage', 'water-coverage', 'road-housing', 'effective-housing'),
    ).to.deep.equal({
      'energy-coverage': 0,
      'water-coverage': 0,
      'road-housing': 10,
      'effective-housing': 0,
    });
    await run(el, 'water');
    expect(pick(el, 'water-coverage', 'utility-coverage')).to.deep.equal({
      'water-coverage': 1,
      'utility-coverage': 0,
    });
    await run(el, 'solar');
    expect(pick(el, 'energy-coverage', 'utility-coverage', 'effective-housing')).to.deep.equal({
      'energy-coverage': 1,
      'utility-coverage': 1,
      'effective-housing': 10,
    });
  });

  it('recalculates after catalogue changes, also for types that were absent at load', async () => {
    const el = await city({
      factory: [
        tile(8, 8, 'factory'),
        tile(8, 9, 'road'),
        tile(1, 1, 'solar'),
        tile(2, 1, 'water'),
      ],
      moreJobs: [catalog('factory', 'jobs', 45)],
      dearer: [catalog('factory', 'maintenance', 40)],
      noRoadNeeded: [catalog('factory', 'requires-road', 'false')],
      demolishRoad: [tile(8, 9, 'grass')],
    });
    await run(el, 'factory');
    expect(pick(el, 'installed-jobs', 'effective-jobs', 'expenses')).to.deep.equal({
      'installed-jobs': 40,
      'effective-jobs': 40,
      expenses: 30 + 1 + 10 + 8,
    });
    await run(el, 'moreJobs');
    expect(pick(el, 'installed-jobs', 'road-jobs', 'effective-jobs')).to.deep.equal({
      'installed-jobs': 45,
      'road-jobs': 45,
      'effective-jobs': 45,
    });
    await run(el, 'dearer');
    expect(pick(el, 'expenses')['expenses']).to.equal(40 + 1 + 10 + 8);
    await run(el, 'noRoadNeeded');
    await run(el, 'demolishRoad');
    expect(pick(el, 'road-jobs')['road-jobs'], 'no road needed any more').to.equal(45);
  });

  it('scales effective capacity by the scarcer utility, exactly', async () => {
    const el = await city({
      town: [tile(3, 3, 'house'), tile(3, 4, 'road'), tile(10, 10, 'solar'), tile(11, 10, 'water')],
      // one house with 100 homes needing 100 energy, against a supply of 57:
      // 100 x 0.57 is 56.99999999999999 in floating point, the right answer is 57
      bigHouse: [catalog('house', 'housing', 100)],
      hungryHouse: [catalog('house', 'energy-demand', 100)],
      weakSolar: [catalog('solar', 'energy-supply', 57)],
      halfWater: [catalog('house', 'water-demand', 200)],
    });
    await run(el, 'town');
    await run(el, 'bigHouse');
    await run(el, 'hungryHouse');
    await run(el, 'weakSolar');
    expect(pick(el, 'energy-coverage', 'effective-housing')).to.deep.equal({
      'energy-coverage': 0.57,
      'effective-housing': 57,
    });
    await run(el, 'halfWater');
    expect(pick(el, 'water-coverage', 'utility-coverage', 'effective-housing')).to.deep.equal({
      'water-coverage': 0.5,
      'utility-coverage': 0.5,
      'effective-housing': 50,
    });
    expectFinite(el);
  });

  it('never divides by zero: supply without demand, demand without supply', async () => {
    const el = await city({
      solarOnly: [tile(1, 1, 'solar')],
      houseNoUtilities: [tile(1, 1, 'grass'), tile(5, 5, 'house'), tile(5, 6, 'road')],
    });
    await run(el, 'solarOnly');
    expect(pick(el, 'energy-coverage', 'water-coverage')).to.deep.equal({
      'energy-coverage': 1,
      'water-coverage': 1,
    });
    expectFinite(el);
    await run(el, 'houseNoUtilities');
    expect(pick(el, 'energy-coverage', 'water-coverage', 'effective-housing')).to.deep.equal({
      'energy-coverage': 0,
      'water-coverage': 0,
      'effective-housing': 0,
    });
    expectFinite(el);
  });

  it('chains population -> workforce -> employment -> income -> balance', async () => {
    const el = await city({
      town: [
        catalog('shop', 'jobs', 10),
        tile(4, 4, 'shop'),
        tile(4, 5, 'road'),
        tile(10, 10, 'solar'),
        tile(11, 10, 'water'),
      ],
      // the stored population changes only on a day transition (Phase 4); set here as authoritative input
      residents: [population(20)],
      fewer: [population(5)],
    });
    await run(el, 'town');
    expect(pick(el, 'effective-jobs', 'workforce', 'employment', 'income')).to.deep.equal({
      'effective-jobs': 10,
      workforce: 0,
      employment: 0,
      income: 0,
    });
    await run(el, 'residents');
    // workforce floor(20 x 0.6) = 12; employment min(12, 10) = 10; income 3 x 20 + 4 x 10
    expect(pick(el, 'workforce', 'employment', 'income', 'expenses', 'balance')).to.deep.equal({
      workforce: 12,
      employment: 10,
      income: 100,
      expenses: 8 + 1 + 10 + 8,
      balance: 100 - 27,
    });
    await run(el, 'fewer');
    // floor(5 x 0.6) = 3, exact in decimal arithmetic
    expect(pick(el, 'workforce', 'employment', 'income', 'balance')).to.deep.equal({
      workforce: 3,
      employment: 3,
      income: 27,
      balance: 0,
    });
  });

  it('chains tile -> road-jobs -> effective-jobs -> employment -> income -> balance', async () => {
    const el = await city({
      setup: [
        catalog('shop', 'jobs', 10),
        tile(4, 4, 'shop'),
        tile(10, 10, 'solar'),
        tile(11, 10, 'water'),
      ],
      residents: [population(20)],
      connect: [tile(4, 5, 'road')],
      disconnect: [tile(4, 5, 'grass')],
    });
    await run(el, 'setup');
    await run(el, 'residents');
    expect(pick(el, 'road-jobs', 'employment', 'income', 'balance')).to.deep.equal({
      'road-jobs': 0,
      employment: 0,
      income: 60,
      balance: 60 - 26,
    });
    await run(el, 'connect');
    expect(
      pick(el, 'road-jobs', 'effective-jobs', 'employment', 'income', 'balance'),
    ).to.deep.equal({
      'road-jobs': 10,
      'effective-jobs': 10,
      employment: 10,
      income: 100,
      balance: 100 - 27,
    });
    await run(el, 'disconnect');
    expect(pick(el, 'employment', 'income', 'balance')).to.deep.equal({
      employment: 0,
      income: 60,
      balance: 60 - 26,
    });
  });

  it('chains catalogue supply -> coverage -> effective jobs -> employment -> income', async () => {
    const el = await city({
      setup: [
        catalog('shop', 'jobs', 10),
        tile(4, 4, 'shop'),
        tile(4, 5, 'road'),
        tile(10, 10, 'solar'),
        tile(11, 10, 'water'),
      ],
      residents: [population(20)],
      weakSolar: [catalog('solar', 'energy-supply', 1)],
    });
    await run(el, 'setup');
    await run(el, 'residents');
    expect(pick(el, 'employment', 'income')).to.deep.equal({ employment: 10, income: 100 });
    await run(el, 'weakSolar');
    // energy 1 of 3: effective jobs floor(10 / 3) = 3
    expect(pick(el, 'effective-jobs', 'employment', 'income')).to.deep.equal({
      'effective-jobs': 3,
      employment: 3,
      income: 72,
    });
  });

  it('takes the economy rules from the catalogue', async () => {
    const el = await city({
      setup: [
        catalog('shop', 'jobs', 10),
        tile(4, 4, 'shop'),
        tile(4, 5, 'road'),
        tile(10, 10, 'solar'),
        tile(11, 10, 'water'),
      ],
      residents: [population(20)],
      residentIncome: [["instance('catalog')/economy/@income-per-resident", "'5'"]],
      share: [["instance('catalog')/economy/@workforce-share", "'0.25'"]],
    });
    await run(el, 'setup');
    await run(el, 'residents');
    await run(el, 'residentIncome');
    await run(el, 'share');
    // workforce floor(20 x 0.25) = 5; income 5 x 20 + 4 x 5
    expect(pick(el, 'workforce', 'employment', 'income')).to.deep.equal({
      workforce: 5,
      employment: 5,
      income: 120,
    });
  });

  it('counts a missing or invalid catalogue value as zero', async () => {
    const el = await city({
      setup: [tile(1, 1, 'house')],
      broken: [catalog('house', 'maintenance', 'lots'), catalog('house', 'housing', '')],
    });
    await run(el, 'setup');
    await run(el, 'broken');
    expect(pick(el, 'expenses', 'installed-housing')).to.deep.equal({
      expenses: 0,
      'installed-housing': 0,
    });
    expectFinite(el);
  });

  it('never changes day, treasury or population while recalculating', async () => {
    const el = await city({
      build: [tile(3, 3, 'house'), tile(3, 4, 'road'), tile(4, 4, 'factory'), tile(9, 9, 'solar')],
      editCatalog: [catalog('house', 'maintenance', 50)],
      demolish: [tile(3, 3, 'grass')],
    });
    const before = authoritative(el);
    expect(before).to.equal('1|10000|0');
    await run(el, 'build');
    await run(el, 'editCatalog');
    await run(el, 'demolish');
    await el.getModel().updateModel();
    await el.refresh(true);
    expect(authoritative(el)).to.equal(before);
  });

  it('lists the tiles of a connecting type as keys for the map drawing (Phase 5)', async () => {
    const el = await city({
      roads: [tile(3, 3, 'road'), tile(4, 3, 'road'), tile(4, 4, 'road'), tile(8, 8, 'house')],
      demolish: [tile(4, 3, 'grass')],
    });
    expect(stats(el)['road-tiles'], 'empty city').to.equal('  ');
    await run(el, 'roads');
    // only the roads themselves, not the tiles next to them (that is road-access) and not other buildings
    expect(stats(el)['road-tiles']).to.equal(' 3,3 4,3 4,4 ');
    await run(el, 'demolish');
    expect(stats(el)['road-tiles']).to.equal(' 3,3 4,4 ');
  });
});
