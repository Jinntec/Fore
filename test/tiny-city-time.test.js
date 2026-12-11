/* eslint-disable no-unused-expressions */
/**
 * Tiny City (demo/tiny-city) - Phase 4: time and economy.
 *
 * Next Day is the page's own `next-day` action, run through fx-call as the "Next day" button does;
 * construction goes through the page's `apply-tool` action (see tiny-city-model.js). Only for
 * setting up a situation quickly (a population, a lower goal) are values written directly.
 */
import { expect } from '@open-wc/testing';

import {
  city,
  tile,
  catalog,
  population,
  run,
  pick,
  doc,
  expectFinite,
  history,
  cityValue,
  nextDay,
  play,
} from './tiny-city-model.js';

const day = el => Number(cityValue(el, 'day'));
const treasury = el => Number(cityValue(el, 'treasury'));
const residents = el => Number(cityValue(el, 'population'));
const streak = el => Number(cityValue(el, 'success-streak'));
const feedback = el => doc(el, 'ui').querySelector('feedback').textContent;
const lastReport = el => history(el).at(-1);

/** a connected, supplied house: 500 + 50 + 1200 + 900; maintenance 5 + 1 + 10 + 8 = 24 */
const house = [
  ...play('house', 3, 5),
  ...play('road', 3, 6),
  ...play('solar', 12, 12),
  ...play('water', 11, 12),
];
/** a shop with 10 jobs, on a road extended from (3, 6) */
const shopOnRoad = [...play('road', 4, 6), ...play('shop', 4, 7)];
const goal = (attr, value) => [`instance('catalog')/objective/@${attr}`, `'${value}'`];
const limit = n => ["instance('catalog')/simulation/@migration-limit", `'${n}'`];

describe('Tiny City time and economy', () => {
  it('advances an empty city by one day without changing money or inhabitants', async () => {
    const el = await city({ next: [nextDay] });
    await run(el, 'next');
    expect([day(el), treasury(el), residents(el), streak(el)]).to.deep.equal([2, 10000, 0, 0]);
    expect(history(el)).to.deep.equal([
      {
        day: '1',
        income: '0',
        expenses: '0',
        balance: '0',
        happiness: '100',
        'effective-housing': '0',
        target: '0',
        'population-before': '0',
        migration: '0',
        population: '0',
        treasury: '10000',
        'objective-met': '0',
        streak: '0',
      },
    ]);
    expect(feedback(el)).to.equal(
      'Day 1 completed: income €0, maintenance €0, balance €0. Nobody moved.',
    );
  });

  it('settles the first day of a supplied house: maintenance 24, no income, 10 arrivals', async () => {
    const el = await city({ build: house, next: [nextDay] });
    await run(el, 'build');
    expect(treasury(el)).to.equal(10000 - 2650);
    await run(el, 'next');
    expect(lastReport(el)).to.include({
      income: '0',
      expenses: '24',
      balance: '-24',
      happiness: '100',
      target: '10',
      migration: '10',
      population: '10',
      treasury: String(10000 - 2650 - 24),
    });
    expect([treasury(el), residents(el)]).to.deep.equal([10000 - 2650 - 24, 10]);
    expect(feedback(el)).to.equal(
      'Day 1 completed: income €0, maintenance €24, balance −€24. 10 residents moved in.',
    );
  });

  it('does not let new arrivals earn income on the day they arrive', async () => {
    const el = await city({ build: [...house, ...shopOnRoad], next: [nextDay] });
    await run(el, 'build');
    await run(el, 'next'); // 0 -> 10 residents; the day was settled with 0 residents
    expect(lastReport(el)).to.include({ income: '0', 'population-before': '0', population: '10' });
    await run(el, 'next'); // settled with the 10 residents of the morning: 3 x 10 + 4 x 6 employed
    expect(lastReport(el)).to.include({ income: '54', 'population-before': '10' });
  });

  it('moves residents out when the target falls, and in up to the migration limit', async () => {
    const el = await city({ build: house, next: [nextDay] });
    await run(el, 'build');
    await run(el, 'next'); // happiness 100: target 10, +10
    expect(residents(el)).to.equal(10);
    // 10 residents, a workforce of 6 and no jobs: employment coverage 0, happiness 75, target 7
    expect(pick(el, 'happiness', 'target-population', 'projected-migration')).to.deep.equal({
      happiness: 75,
      'target-population': 7,
      'projected-migration': -3,
    });
    await run(el, 'next');
    expect(lastReport(el)).to.include({ migration: '-3', population: '7', target: '7' });
    expect(feedback(el)).to.contain('3 residents moved out.');
  });

  it('moves exactly to the target when it is within the limit, and respects the catalogue limit', async () => {
    const el = await city({
      build: [...house, ...play('house', 2, 6), ...play('house', 4, 6)], // both next to the road at (3, 6)
      wideLimit: [limit(50)],
      narrowLimit: [limit(4)],
      next: [nextDay],
    });
    await run(el, 'build');
    expect(pick(el, 'effective-housing', 'happiness', 'target-population')).to.deep.equal({
      'effective-housing': 30,
      happiness: 100,
      'target-population': 30,
    });
    await run(el, 'wideLimit');
    await run(el, 'next');
    expect(residents(el), 'target 30 within a limit of 50').to.equal(30);
    // 30 residents, no jobs: happiness 75, target floor(30 x 75 / 100) = 22
    await run(el, 'narrowLimit');
    await run(el, 'next');
    expect(lastReport(el)).to.include({ target: '22', migration: '-4', population: '26' });
  });

  it('never makes the population negative', async () => {
    const el = await city({
      strandedResidents: [population(5)], // no homes at all: target 0
      next: [nextDay],
    });
    await run(el, 'strandedResidents');
    expect(pick(el, 'projected-migration')['projected-migration']).to.equal(-5);
    await run(el, 'next');
    expect(residents(el)).to.equal(0);
    await run(el, 'next');
    expect(lastReport(el)).to.include({ migration: '0', population: '0' });
  });

  it('empties an overcrowded city gradually after demolition', async () => {
    const el = await city({
      // three connected houses along the road at (3, 6), and a shop on it with 10 jobs
      build: [
        catalog('shop', 'jobs', 10),
        ...house,
        ...play('house', 2, 6),
        ...play('house', 4, 6),
        ...play('shop', 3, 7),
      ],
      residents: [population(30)],
      demolish: [...play('demolish', 2, 6), ...play('demolish', 4, 6)],
      next: [nextDay],
    });
    await run(el, 'build');
    await run(el, 'residents');
    await run(el, 'demolish');
    expect(pick(el, 'effective-housing', 'overcrowding')).to.deep.equal({
      'effective-housing': 10,
      overcrowding: 20,
    });
    const populations = [];
    for (let i = 0; i < 3; i++) {
      await run(el, 'next');
      populations.push(residents(el));
    }
    // at most 10 leave per day: 30 (target 8) -> 20 (target 9) -> 10 (target 10, 6 workers, 10 jobs)
    expect(populations).to.deep.equal([20, 10, 10]);
    expect(history(el).map(r => r.target)).to.deep.equal(['8', '9', '10']);
    expect(pick(el, 'overcrowding').overcrowding).to.equal(0);
  });

  it('lets the treasury go negative and time go on, but blocks paid construction', async () => {
    const el = await city({
      build: house,
      poor: [["instance('city')/treasury", "'10'"]],
      next: [nextDay],
      buildAnother: play('house', 8, 5),
      demolish: play('demolish', 3, 6),
    });
    await run(el, 'build');
    await run(el, 'poor');
    await run(el, 'next');
    expect(treasury(el)).to.equal(10 - 24);
    await run(el, 'next');
    expect(day(el)).to.equal(3);
    await run(el, 'buildAnother');
    // day 1: 10 - 24 = -14; day 2: 10 residents without jobs earn 30: -14 + 30 - 24 = -8
    expect(treasury(el)).to.equal(-8);
    expect(feedback(el)).to.equal('Not enough money: a house costs €500, the treasury holds −€8.');
    expect(doc(el, 'city').querySelector('tile[x="8"][y="5"]').getAttribute('type')).to.equal(
      'grass',
    );
    await run(el, 'demolish');
    expect(feedback(el)).to.equal('Demolished the road at column 3, row 6.');
    await run(el, 'next');
    expect(day(el)).to.equal(4);
  });

  it('keeps the reports in order and every figure an integer', async () => {
    const el = await city({ build: [...house, ...shopOnRoad], next: [nextDay] });
    await run(el, 'build');
    for (let i = 0; i < 4; i++) await run(el, 'next');
    const reports = history(el);
    expect(reports.map(r => r.day)).to.deep.equal(['1', '2', '3', '4']);
    // the report's results are the next report's starting point
    for (let i = 1; i < reports.length; i++) {
      expect(reports[i]['population-before']).to.equal(reports[i - 1].population);
      expect(Number(reports[i].treasury)).to.equal(
        Number(reports[i - 1].treasury) + Number(reports[i].balance),
      );
    }
    reports.forEach(r =>
      Object.entries(r).forEach(([name, value]) =>
        expect(value, `${r.day}/${name}`).to.match(/^-?\d+$/),
      ),
    );
    expect(String(treasury(el))).to.equal(reports.at(-1).treasury);
    expectFinite(el);
  });

  it('resets the city, the goal and the history to the initial scenario', async () => {
    const el = await city({
      build: house,
      next: [nextDay],
      reset: [{ reset: 'city' }, { reset: 'history' }, { reset: 'ui' }],
    });
    await run(el, 'build');
    await run(el, 'next');
    await run(el, 'next');
    await run(el, 'reset');
    expect([day(el), treasury(el), residents(el), streak(el)]).to.deep.equal([1, 10000, 0, 0]);
    expect(cityValue(el, 'objective-reached-day')).to.equal('');
    expect(history(el)).to.deep.equal([]);
    expect(doc(el, 'city').querySelectorAll('tile[type="grass"]')).to.have.length(144);
    expect(pick(el, 'happiness', 'expenses').expenses).to.equal(0);
  });

  it('judges the goal on post-turn values, counts the streak, resets it and records the first win', async () => {
    const el = await city({
      build: [...house, ...shopOnRoad],
      easierGoal: [
        goal('population', 10),
        goal('happiness', 80),
        goal('balance', -1000),
        goal('days', 3),
      ],
      next: [nextDay],
      closeShop: play('demolish', 4, 7),
    });
    await run(el, 'build');
    await run(el, 'easierGoal');
    // before the day: no inhabitants, the goal is not met
    expect(pick(el, 'objective-met')['objective-met']).to.equal(0);
    await run(el, 'next');
    // after the day: 10 inhabitants, 6 workers employed, happiness 100: met on the post-turn values
    expect(lastReport(el)).to.include({
      'population-before': '0',
      population: '10',
      'objective-met': '1',
      streak: '1',
    });
    await run(el, 'next');
    expect(streak(el)).to.equal(2);
    expect(cityValue(el, 'objective-reached-day')).to.equal('');
    await run(el, 'next');
    expect(streak(el)).to.equal(3);
    expect(cityValue(el, 'objective-reached-day')).to.equal('3');
    expect(feedback(el)).to.match(/^Goal reached on day 3: 3 days in a row/);

    // continued play: the win stays recorded, the streak goes on, the message is not repeated
    await run(el, 'next');
    expect(streak(el)).to.equal(4);
    expect(feedback(el)).to.match(/^Day 4 completed/);
    // without the shop, happiness falls to 75, below the goal of 80: the streak resets
    await run(el, 'closeShop');
    await run(el, 'next');
    expect(lastReport(el)).to.include({ 'objective-met': '0', streak: '0' });
    expect(cityValue(el, 'objective-reached-day')).to.equal('3');
  });

  it('uses the post-turn happiness, not the pre-turn one', async () => {
    // before the day: 0 residents, happiness 100. After it: 10 residents without jobs, happiness 75
    const el = await city({
      build: house,
      goalNeedsHappy: [
        goal('population', 10),
        goal('happiness', 80),
        goal('balance', -1000),
        goal('days', 1),
      ],
      next: [nextDay],
    });
    await run(el, 'build');
    await run(el, 'goalNeedsHappy');
    await run(el, 'next');
    expect(lastReport(el)).to.include({
      happiness: '100',
      population: '10',
      'objective-met': '0',
      streak: '0',
    });
    expect(pick(el, 'happiness').happiness).to.equal(75);
  });

  it('takes economy and migration rules from the catalogue', async () => {
    const el = await city({
      build: house,
      rules: [limit(3), ["instance('catalog')/economy/@income-per-resident", "'5'"]],
      next: [nextDay],
    });
    await run(el, 'build');
    await run(el, 'rules');
    await run(el, 'next');
    expect(residents(el)).to.equal(3);
    await run(el, 'next');
    expect(lastReport(el)).to.include({ income: '15' }); // 5 x 3 residents
  });

  it('never advances time, changes the city or writes history while only recalculating', async () => {
    const el = await city({
      build: house,
      next: [nextDay],
      catalogue: [catalog('house', 'housing', 20)],
    });
    await run(el, 'build');
    await run(el, 'next');
    const snapshot = () => [day(el), treasury(el), residents(el), streak(el), history(el).length];
    const before = snapshot();
    await run(el, 'catalogue');
    await el.getModel().updateModel();
    await el.refresh(true);
    await el.getModel().updateModel();
    expect(snapshot()).to.deep.equal(before);
    expect(pick(el, 'target-population', 'projected-migration')).to.deep.equal({
      'target-population': 15, // 20 homes x 75 / 100: 10 residents, no jobs
      'projected-migration': 5,
    });
  });

  it('warns about missing jobs only when there are workers without one', async () => {
    const el = await city({ build: house, next: [nextDay], shop: shopOnRoad });
    expect(pick(el, 'unemployment').unemployment, 'empty city').to.equal(0);
    await run(el, 'build');
    await run(el, 'next');
    expect(pick(el, 'workforce', 'unemployment')).to.deep.equal({ workforce: 6, unemployment: 6 });
    await run(el, 'shop');
    expect(pick(el, 'unemployment').unemployment).to.equal(0);
  });
});
