/* eslint-disable no-unused-expressions */
/**
 * Tiny City - Phase 5.5: contextual guidance (TINY-CITY.md, Contextual guidance).
 *
 * The guidance is derived statistics only: essential cost, dead end, start risk, debt state, loss
 * risk, runway, target balance and the issue count. These tests drive the demo's real model, change
 * the authoritative state directly (tiles, treasury, population) and read the stats instance.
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
  history,
  nextDay,
} from './tiny-city-model.js';

const treasury = n => ["instance('city')/treasury", `'${n}'`];

/** a connected house at (6, 6) on a road at (5, 6) */
const house = [tile(6, 6, 'house'), tile(5, 6, 'road')];
const solar = tile(1, 12, 'solar');
const water = tile(2, 12, 'water');

const guidance = el =>
  pick(
    el,
    'essential-cost',
    'dead-end',
    'start-risk',
    'debt-state',
    'loss-risk',
    'runway',
    'issues',
  );

describe('Tiny City guidance (Phase 5.5)', () => {
  it('has no guidance for an empty city: an empty city is not a failing city', async () => {
    const el = await city();
    expect(guidance(el)).to.deep.equal({
      'essential-cost': 500, // the cheapest home: only a lower bound of what a start costs
      'dead-end': 0,
      'start-risk': 0,
      'debt-state': 0,
      'loss-risk': 0,
      runway: -1,
      issues: 0,
    });
    expect(pick(el, 'target-balance')['target-balance']).to.equal(0);
    expectFinite(el);
  });

  it('reads the price of each essential from the catalogue, not from the page', async () => {
    const el = await city({
      cheaper: [
        catalog('solar', 'cost', 1000),
        catalog('water', 'cost', 700),
        catalog('road', 'cost', 40),
        catalog('house', 'cost', 450),
      ],
    });
    expect(
      pick(el, 'home-cost', 'road-cost', 'energy-source-cost', 'water-source-cost'),
    ).to.deep.equal({
      'home-cost': 500,
      'road-cost': 50,
      'energy-source-cost': 1200,
      'water-source-cost': 900,
    });
    await run(el, 'cheaper');
    expect(
      pick(el, 'home-cost', 'road-cost', 'energy-source-cost', 'water-source-cost'),
    ).to.deep.equal({
      'home-cost': 450,
      'road-cost': 40,
      'energy-source-cost': 1000,
      'water-source-cost': 700,
    });
  });

  it('adds up what a house still needs: road, energy, water, each at its cheapest price', async () => {
    const el = await city({
      unconnected: [tile(6, 6, 'house')],
      connected: [tile(5, 6, 'road')],
      energy: [solar],
      water: [water],
    });
    await run(el, 'unconnected');
    expect(stats(el)['essential-cost']).to.equal(String(50 + 1200 + 900));
    expect(stats(el)['essential-needs']).to.equal(
      'Road (€50), Solar farm (€1200), Water tower (€900)',
    );
    await run(el, 'connected');
    expect(stats(el)['essential-cost']).to.equal('2100');
    expect(stats(el)['essential-needs']).to.equal('Solar farm (€1200), Water tower (€900)');
    await run(el, 'energy');
    expect(stats(el)['essential-cost']).to.equal('900');
    expect(stats(el)['essential-needs']).to.equal('Water tower (€900)');
    await run(el, 'water');
    expect(stats(el)['essential-cost']).to.equal('0');
    expect(stats(el)['essential-needs']).to.equal('');
  });

  it('shows a dead end only when nobody lives here and no legal move can start the city', async () => {
    const el = await city({
      houses: house,
      poor: [treasury(2099)],
      exactly: [treasury(2100)],
      poorDay: [treasury(0)],
      inhabited: [population(10), treasury(0)],
      negative: [population(10), treasury(-300)],
    });
    await run(el, 'houses');
    // plenty of money: not a dead end
    expect(guidance(el)).to.include({ 'dead-end': 0, 'essential-cost': 2100 });
    await run(el, 'poor');
    expect(stats(el)['dead-end']).to.equal('1');
    expect(pick(el, 'issues').issues).to.be.greaterThan(0);
    // exactly enough is enough: the lower bound is not exceeded
    await run(el, 'exactly');
    expect(stats(el)['dead-end']).to.equal('0');
    await run(el, 'poorDay');
    expect(stats(el)['dead-end']).to.equal('1');
    // false positives: with residents the city earns money and can still be rescued by demolition
    await run(el, 'inhabited');
    expect(stats(el)['dead-end']).to.equal('0');
    await run(el, 'negative');
    expect(stats(el)['dead-end'], 'a negative treasury is not a dead end').to.equal('0');
    expectFinite(el);
  });

  it('never calls an empty city, or one that can afford its start, a dead end', async () => {
    const el = await city({
      broke: [treasury(0)],
      home: [tile(6, 6, 'house'), tile(5, 6, 'road'), treasury(10000)],
    });
    expect(stats(el)['dead-end']).to.equal('0');
    // no house yet and no money for one is a dead end, but any building at all changes the bound
    await run(el, 'broke');
    expect(stats(el)['dead-end'], 'no money, no home').to.equal('1');
    await run(el, 'home');
    expect(stats(el)['dead-end']).to.equal('0');
  });

  it('warns before the dead end: the upkeep eats the start-up money within the guidance window', async () => {
    const el = await city({
      // 14 houses cost 70 a day; a road tile each row keeps them connected
      ...{
        houses: [
          ...Array.from({ length: 14 }, (_, i) =>
            tile(1 + i - (i > 11 ? 12 : 0), i > 11 ? 8 : 6, 'house'),
          ),
        ],
      },
      roads: [...Array.from({ length: 12 }, (_, i) => tile(1 + i, 7, 'road'))],
      plenty: [treasury(9000)],
      tight: [treasury(2100 + 70 * 5 + 120)],
      tighter: [treasury(2100 + 70 * 2)],
    });
    await run(el, 'houses');
    await run(el, 'roads');
    await run(el, 'plenty');
    expect(guidance(el)).to.include({ 'start-risk': 0, 'dead-end': 0 });
    await run(el, 'tight');
    const near = guidance(el);
    expect(near.runway).to.be.within(0, 5);
    expect(near['start-risk']).to.equal(1);
    expect(near['dead-end']).to.equal(0);
    await run(el, 'tighter');
    expect(guidance(el)).to.include({ 'start-risk': 1, 'dead-end': 0 });
    await run(el, 'plenty');
    expect(stats(el)['start-risk'], 'the warning disappears when the money is there').to.equal('0');
  });

  it('tells a recoverable negative treasury from a growing debt, and clears it on recovery', async () => {
    const el = await city({
      town: [
        tile(6, 6, 'house'),
        tile(5, 6, 'road'),
        tile(7, 6, 'house'),
        tile(8, 6, 'road'),
        solar,
        water,
        tile(5, 7, 'shop'),
        tile(6, 7, 'road'),
      ],
      earning: [population(20), treasury(-100)],
      losing: [
        population(2),
        tile(10, 10, 'factory'),
        tile(10, 8, 'factory'),
        tile(9, 9, 'road'),
        tile(9, 11, 'road'),
      ],
      recovered: [treasury(5000)],
    });
    await run(el, 'town');
    await run(el, 'earning');
    // 20 residents: 60 + employed workers; maintenance below that
    const earning = pick(el, 'balance', 'debt-state', 'dead-end');
    expect(earning.balance).to.be.greaterThan(0);
    expect(earning['debt-state']).to.equal(1); // negative treasury, positive balance: recovering
    expect(earning['dead-end']).to.equal(0);
    await run(el, 'losing'); // a factory that has no workers to employ: upkeep above income
    expect(pick(el, 'balance').balance).to.be.lessThan(0);
    expect(stats(el)['debt-state']).to.equal('2');
    await run(el, 'recovered');
    expect(stats(el)['debt-state'], 'the warning goes with the debt').to.equal('0');
  });

  it('separates a temporary loss (residents are on their way) from a lasting one', async () => {
    const el = await city({
      // a connected, supplied house with room for 10 and a shop: nobody lives here yet, so the day's balance is
      // negative, but at the target population it is positive
      start: [...house, solar, water, tile(5, 7, 'shop'), tile(6, 7, 'road'), treasury(30)],
      // many factories and no homes to feed them: the loss is lasting
      lasting: [
        tile(1, 1, 'factory'),
        tile(1, 2, 'factory'),
        tile(1, 3, 'factory'),
        tile(1, 4, 'road'),
        population(10),
        treasury(120),
      ],
      rich: [treasury(100000)],
    });
    await run(el, 'start');
    const temporary = pick(el, 'balance', 'target-balance', 'loss-risk', 'runway');
    expect(temporary.balance).to.be.lessThan(0);
    expect(
      temporary['target-balance'],
      'the target population pays for the upkeep',
    ).to.be.greaterThan(0);
    expect(temporary['loss-risk'], 'a temporary loss is not a warning').to.equal(0);
    await run(el, 'lasting');
    const lasting = pick(el, 'balance', 'target-balance', 'loss-risk', 'runway', 'debt-state');
    expect(lasting['target-balance']).to.be.lessThan(0);
    expect(lasting['debt-state']).to.equal(0);
    expect(lasting.runway).to.be.within(0, 5);
    expect(lasting['loss-risk']).to.equal(1);
    await run(el, 'rich');
    expect(stats(el)['loss-risk'], 'enough runway: no warning').to.equal('0');
  });

  it('counts what needs attention and reaches 0 when everything is fine', async () => {
    const el = await city({
      noRoad: [tile(6, 6, 'house')],
      fix: [tile(5, 6, 'road'), solar, water],
    });
    await run(el, 'noRoad');
    // unconnected building, no energy, no water
    expect(stats(el).issues).to.equal('3');
    await run(el, 'fix');
    expect(stats(el).issues).to.equal('0');
  });

  it('never changes authoritative state, and costs nothing in the simulation', async () => {
    const el = await city({
      build: [...house, treasury(1500)],
      next: [nextDay],
    });
    await run(el, 'build');
    const before = authoritative(el);
    // recalculation (guidance included) is read-only
    expect(guidance(el)['dead-end']).to.equal(1);
    expect(authoritative(el)).to.equal(before);
    await run(el, 'next');
    // a dead end still lets time pass: the day is committed, nobody moves in, the city only pays upkeep
    expect(history(el)).to.have.length(1);
    expect(history(el)[0]).to.include({ migration: '0', population: '0' });
    expectFinite(el);
  });
});
