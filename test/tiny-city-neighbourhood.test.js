/* eslint-disable no-unused-expressions */
/**
 * Tiny City (demo/tiny-city) - Phase 3: neighbourhoods and happiness.
 *
 * The model under test is the demo's own (see tiny-city-model.js). Distances are Manhattan
 * distances on the 12 x 12 map; nothing wraps around the edges.
 *
 * Unlike the Phase 2 tests, some actions here change several inputs at once (tiles and population),
 * which the merged model-changesets recalculates correctly (FORE-ISSUES.md #13).
 */
import { expect } from '@open-wc/testing';

import {
  city,
  tile,
  catalog,
  population,
  run,
  pick,
  expectFinite,
  authoritative,
} from './tiny-city-model.js';

/** solar and water in the far corner: full supply for a few houses, no local effects near (6, 6) */
const utilities = [tile(1, 12, 'solar'), tile(2, 12, 'water')];
/** a connected house at (6, 6), its road to the left */
const connectedHouse = [tile(6, 6, 'house'), tile(5, 6, 'road')];

const amenity = el => pick(el, 'city-amenity')['city-amenity'];
const happiness = el => pick(el, 'happiness').happiness;

describe('Tiny City neighbourhoods and happiness', () => {
  it('gives a house +10 from a park within distance 2, nothing from distance 3, in both directions', async () => {
    const el = await city({
      house: [...connectedHouse, ...utilities],
      parkAt2: [tile(8, 6, 'park')],
      demolishPark: [tile(8, 6, 'grass')],
      parkAt3: [tile(9, 6, 'park')],
    });
    await run(el, 'house');
    expect(amenity(el), 'no park').to.equal(0);
    await run(el, 'parkAt2');
    expect(amenity(el), 'park at distance 2').to.equal(10);
    await run(el, 'demolishPark');
    expect(amenity(el), 'park demolished').to.equal(0);
    await run(el, 'parkAt3');
    expect(amenity(el), 'park at distance 3').to.equal(0);
  });

  it('takes 20 from a house for a factory within distance 3, nothing from distance 4, in both directions', async () => {
    const el = await city({
      house: [...connectedHouse, ...utilities],
      factoryAt3: [tile(6, 9, 'factory')],
      demolishFactory: [tile(6, 9, 'grass')],
      factoryAt4: [tile(6, 10, 'factory')],
    });
    await run(el, 'house');
    await run(el, 'factoryAt3');
    expect(amenity(el), 'factory at distance 3').to.equal(-20);
    await run(el, 'demolishFactory');
    expect(amenity(el), 'factory demolished').to.equal(0);
    await run(el, 'factoryAt4');
    expect(amenity(el), 'factory at distance 4').to.equal(0);
  });

  it('counts factories whether they operate or not', async () => {
    // the factory at (6, 9) has no road and no utilities of its own: it still pollutes
    const el = await city({ setup: [...connectedHouse, ...utilities, tile(6, 9, 'factory')] });
    await run(el, 'setup');
    expect(pick(el, 'unconnected-buildings')['unconnected-buildings']).to.equal(1);
    expect(amenity(el)).to.equal(-20);
  });

  it('measures Manhattan distance, not diagonal steps, and does not wrap around the edges', async () => {
    const el = await city({
      house: [...connectedHouse, ...utilities],
      diagonal1: [tile(7, 7, 'park')], // 1 + 1 = 2
      demolish: [tile(7, 7, 'grass')],
      diagonal2: [tile(8, 8, 'park')], // 2 + 2 = 4, although only two diagonal steps away
      edgeHouse: [tile(1, 3, 'house'), tile(1, 2, 'road'), tile(8, 8, 'grass')],
      oppositeEdge: [tile(12, 3, 'factory')], // 11 away; 1 if the map wrapped
    });
    await run(el, 'house');
    await run(el, 'diagonal1');
    expect(amenity(el), '(7, 7)').to.equal(10);
    await run(el, 'demolish');
    await run(el, 'diagonal2');
    expect(amenity(el), '(8, 8)').to.equal(0);
    await run(el, 'edgeHouse');
    await run(el, 'oppositeEdge');
    expect(amenity(el), 'factory at the opposite edge').to.equal(0);
  });

  it('sums overlapping effects and clamps a house to -40..20', async () => {
    const el = await city({
      house: [...connectedHouse, ...utilities],
      threeParks: [tile(7, 6, 'park'), tile(6, 5, 'park'), tile(6, 7, 'park')],
      oneFactory: [tile(6, 9, 'factory')],
      clearParks: [tile(7, 6, 'grass'), tile(6, 5, 'grass'), tile(6, 7, 'grass')],
      moreFactories: [tile(9, 6, 'factory'), tile(3, 6, 'factory')],
    });
    await run(el, 'house');
    await run(el, 'threeParks');
    expect(amenity(el), '3 x 10, clamped').to.equal(20);
    await run(el, 'oneFactory');
    expect(amenity(el), '30 - 20').to.equal(10);
    await run(el, 'clearParks');
    expect(amenity(el), '-20').to.equal(-20);
    await run(el, 'moreFactories');
    expect(amenity(el), '-60, clamped').to.equal(-40);
  });

  it('averages the local amenity over all houses, 0 without houses', async () => {
    const el = await city({
      parkedHouse: [tile(3, 3, 'house'), tile(4, 3, 'park')],
      pollutedHouse: [tile(10, 10, 'house'), tile(10, 12, 'factory')],
      quietHouse: [tile(3, 10, 'house')],
      demolishHouses: [tile(3, 3, 'grass'), tile(10, 10, 'grass'), tile(3, 10, 'grass')],
    });
    expect(amenity(el), 'empty city').to.equal(0);
    await run(el, 'parkedHouse');
    expect(amenity(el)).to.equal(10);
    await run(el, 'pollutedHouse');
    expect(amenity(el), '(10 - 20) / 2').to.equal(-5);
    await run(el, 'quietHouse');
    expect(amenity(el), '(10 - 20 + 0) / 3').to.be.closeTo(-10 / 3, 1e-9);
    expectFinite(el);
    await run(el, 'demolishHouses');
    expect(amenity(el), 'houses gone, park and factory remain').to.equal(0);
  });

  it('calculates employment coverage, 1 without a workforce', async () => {
    const el = await city({
      town: [catalog('shop', 'jobs', 10), tile(4, 4, 'shop'), tile(4, 5, 'road'), ...utilities],
      residents: [population(20)],
      noJobs: [tile(4, 4, 'grass')],
    });
    await run(el, 'town');
    expect(pick(el, 'employment-coverage')['employment-coverage'], 'no workforce').to.equal(1);
    await run(el, 'residents');
    // workforce 12, employment 10
    expect(pick(el, 'employment-coverage')['employment-coverage']).to.be.closeTo(10 / 12, 1e-9);
    // 40 + 25 x 10/12 + 20 + 15 + 0 = 95.83
    expect(happiness(el)).to.equal(96);
    await run(el, 'noJobs');
    expect(pick(el, 'employment-coverage', 'happiness')).to.deep.equal({
      'employment-coverage': 0,
      happiness: 75,
    });
  });

  it('combines coverages and amenity into happiness, clamped to 0..100', async () => {
    const el = await city({
      house: [...connectedHouse, ...utilities],
      park: [tile(7, 6, 'park')],
      residentsAndFactories: [
        population(10), // workforce 6, no jobs: employment coverage 0
        tile(7, 6, 'factory'),
        tile(6, 5, 'factory'),
        tile(6, 7, 'factory'), // 3 factories next to the house: -60, clamped to -40
        tile(1, 12, 'grass'),
        tile(2, 12, 'grass'), // no utilities: energy and water coverage 0
      ],
      harsherRule: [["instance('catalog')/happiness/@amenity-min", "'-60'"]],
    });
    expect(happiness(el), 'empty city: 40 + 25 + 20 + 15').to.equal(100);
    await run(el, 'house');
    expect(happiness(el), 'one supplied house').to.equal(100);
    await run(el, 'park');
    expect(happiness(el), '110, clamped').to.equal(100);
    await run(el, 'residentsAndFactories');
    expect(
      pick(el, 'employment-coverage', 'energy-coverage', 'water-coverage', 'city-amenity'),
    ).to.deep.equal({
      'employment-coverage': 0,
      'energy-coverage': 0,
      'water-coverage': 0,
      'city-amenity': -40,
    });
    expect(happiness(el), '40 - 40').to.equal(0);
    await run(el, 'harsherRule');
    expect(amenity(el)).to.equal(-60);
    expect(happiness(el), '-20, clamped').to.equal(0);
    expectFinite(el);
  });

  it('rounds happiness from the exact value, not from floating-point noise', async () => {
    // employment 2 of 7, energy 1 of 56: 40 + 25 x 2/7 + 20 x 1/56 + 15 = 62.5 exactly,
    // but 62.49999999999999 in floating point (found by searching consistent scenarios)
    const el = await city({
      setup: [
        catalog('shop', 'jobs', 112), // usable: floor(112 x 1/56) = 2
        catalog('shop', 'energy-demand', 56),
        catalog('solar', 'energy-supply', 1),
      ],
      town: [tile(4, 4, 'shop'), tile(4, 5, 'road'), ...utilities],
      residents: [population(12)], // workforce floor(7.2) = 7
    });
    await run(el, 'setup');
    await run(el, 'town');
    await run(el, 'residents');
    expect(pick(el, 'workforce', 'employment', 'energy-supply', 'energy-demand')).to.deep.equal({
      workforce: 7,
      employment: 2,
      'energy-supply': 1,
      'energy-demand': 56,
    });
    expect(happiness(el)).to.equal(63);
  });

  it('takes the amenity and happiness rules from the catalogue', async () => {
    const el = await city({
      house: [...connectedHouse, ...utilities, tile(9, 6, 'park'), tile(6, 10, 'factory')],
      parkReach: [catalog('park', 'amenity-radius', 3)],
      gentlerFactory: [
        catalog('factory', 'pollution', 5),
        catalog('factory', 'pollution-radius', 4),
      ],
      base: [["instance('catalog')/happiness/@base", "'20'"]],
    });
    await run(el, 'house');
    expect(amenity(el), 'park at 3, factory at 4: out of reach').to.equal(0);
    await run(el, 'parkReach');
    expect(amenity(el)).to.equal(10);
    await run(el, 'gentlerFactory');
    expect(amenity(el)).to.equal(5);
    await run(el, 'base');
    expect(happiness(el), '20 + 25 + 20 + 15 + 5').to.equal(85);
  });

  it('counts buildings without road access and residents above usable homes', async () => {
    const el = await city({
      house: [tile(6, 6, 'house'), ...utilities],
      shopAndPark: [tile(9, 9, 'shop'), tile(3, 3, 'park')],
      connectHouse: [tile(5, 6, 'road')],
      demolishRoad: [tile(5, 6, 'grass')],
      reconnect: [tile(6, 7, 'road')],
      residents: [population(15)],
      fewer: [population(4)],
    });
    await run(el, 'house');
    expect(pick(el, 'unconnected-buildings')['unconnected-buildings']).to.equal(1);
    await run(el, 'shopAndPark');
    expect(
      pick(el, 'unconnected-buildings')['unconnected-buildings'],
      'parks need no road',
    ).to.equal(2);
    await run(el, 'connectHouse');
    expect(pick(el, 'unconnected-buildings')['unconnected-buildings']).to.equal(1);
    await run(el, 'demolishRoad');
    expect(pick(el, 'unconnected-buildings')['unconnected-buildings']).to.equal(2);
    await run(el, 'reconnect');
    await run(el, 'residents');
    expect(pick(el, 'effective-housing', 'overcrowding')).to.deep.equal({
      'effective-housing': 10,
      overcrowding: 5,
    });
    await run(el, 'fewer');
    expect(pick(el, 'overcrowding').overcrowding).to.equal(0);
  });

  it('recalculates when one action changes tiles and population together', async () => {
    const el = await city({
      everything: [
        catalog('shop', 'jobs', 10),
        ...connectedHouse,
        ...utilities,
        tile(4, 4, 'shop'),
        tile(4, 5, 'road'),
        population(20),
      ],
    });
    await run(el, 'everything');
    // workforce 12, employment 10 (the shop); house amenity 0
    expect(pick(el, 'employment', 'income', 'happiness')).to.deep.equal({
      employment: 10,
      income: 100,
      happiness: 96,
    });
  });

  it('never changes day, treasury or population while recalculating', async () => {
    const el = await city({
      build: [...connectedHouse, ...utilities, tile(7, 6, 'park'), tile(6, 9, 'factory')],
      rules: [catalog('park', 'amenity', 15), ["instance('catalog')/happiness/@base", "'10'"]],
      demolish: [tile(7, 6, 'grass')],
    });
    const before = authoritative(el);
    await run(el, 'build');
    await run(el, 'rules');
    await run(el, 'demolish');
    await el.getModel().updateModel();
    await el.refresh(true);
    expect(authoritative(el)).to.equal(before);
    expectFinite(el);
  });
});
