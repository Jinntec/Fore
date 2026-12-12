/* eslint-disable no-unused-expressions */
/**
 * Tiny City - Phase 8: creative mode and scenarios. The rules (catalogue) can be edited in a draft that
 * is judged before it is copied into the game; a scenario is a save at day 1 with its own rules. Both are
 * validated against the shipped catalogue and data/limits.xml.
 */
import { expect } from '@open-wc/testing';

import {
  city,
  tile,
  run,
  stats,
  doc,
  history,
  cityValue,
  nextDay,
  stage,
  savedText,
  authoritative,
} from './tiny-city-model.js';

const draftRule = (path, value) => [`instance('draft')/catalog/${path}`, `'${value}'`];
const set = (type, attr, value) => [
  `instance('draft')/catalog/building[@type = '${type}']/@${attr}`,
  value,
];
const rule = (el, type, attr) =>
  doc(el, 'catalog').querySelector(`building[type="${type}"]`).getAttribute(attr);
const draftError = el => doc(el, 'draft').querySelector('rules-error').textContent;
const imp = (el, name) => doc(el, 'import').querySelector(name).textContent;
const price = n => ["instance('city')/treasury", `'${n}'`];
const xml = (el, id) => new XMLSerializer().serializeToString(doc(el, id));

/**
 * edits the draft and applies it in the panel's three separate steps (the judgement of the draft is
 * recalculated between them): pass the triggers' ids
 */
async function applyRules(el, edit) {
  await run(el, 'open');
  await run(el, edit);
  await run(el, 'apply');
}

const base = {
  build: [tile(5, 6, 'road'), tile(6, 6, 'house'), tile(7, 6, 'house')],
  day: [nextDay],
  open: [{ call: 'open-rules' }],
  apply: [{ call: 'apply-rules' }],
};

describe('Tiny City creative mode (Phase 8)', () => {
  it('starts with the shipped rules and an empty, invalid-to-apply draft', async () => {
    const el = await city();
    expect(stats(el)['custom-rules']).to.equal('0');
    expect(draftError(el)).to.equal('');
    expect(doc(el, 'draft').querySelector('valid').textContent).to.equal('0');
  });

  it('accepts the shipped rules as a draft, and applying them changes nothing', async () => {
    const el = await city(base);
    await run(el, 'open');
    expect(draftError(el)).to.equal('');
    expect(doc(el, 'draft').querySelector('valid').textContent).to.equal('1');
    await run(el, 'apply');
    expect(stats(el)['custom-rules']).to.equal('0');
    expect(doc(el, 'draft').querySelector('catalog')).to.be.null;
  });

  it('changes the palette and the statistics when applied, not before', async () => {
    const el = await city({ ...base, edit: [set('house', 'housing', 30)] });
    await run(el, 'build');
    await run(el, 'open');
    await run(el, 'edit');
    expect(stats(el)['installed-housing'], 'a draft is not the game').to.equal('20');
    await run(el, 'apply');
    expect(stats(el)['installed-housing']).to.equal('60');
    expect(stats(el)['custom-rules']).to.equal('1');
  });

  it('changing a park radius affects nearby houses', async () => {
    const el = await city({
      ...base,
      build: [tile(6, 6, 'house'), tile(6, 10, 'park')],
      widen: [set('park', 'amenity-radius', 4)],
    });
    await run(el, 'build');
    expect(stats(el)['city-amenity']).to.equal('0');
    await applyRules(el, 'widen');
    expect(stats(el)['city-amenity']).to.equal('10');
  });

  it('changing a cost affects future purchases only', async () => {
    const el = await city({
      ...base,
      dearer: [set('house', 'cost', 900), set('house', 'maintenance', 50)],
      again: [{ call: 'apply-tool' }],
      choose: [
        ["instance('ui')/tool", "'house'"],
        ["instance('ui')/x", '9'],
        ["instance('ui')/y", '9'],
      ],
    });
    await run(el, 'build');
    await run(el, 'day');
    const spent = authoritative(el);
    const reports = history(el);
    await applyRules(el, 'dearer');
    // the treasury and the finished days are exactly as they were
    expect(authoritative(el)).to.equal(spent);
    expect(history(el)).to.deep.equal(reports);
    const treasury = Number(cityValue(el, 'treasury'));
    await run(el, 'choose');
    await run(el, 'again');
    expect(Number(cityValue(el, 'treasury'))).to.equal(treasury - 900);
  });

  describe('rejects invalid rules and keeps the game as it is', () => {
    [
      [
        'a negative cost',
        set('house', 'cost', -1),
        /cost of building house must be a whole number/,
      ],
      ['a fraction', set('house', 'cost', '1.5'), /whole number/],
      ['text', set('house', 'cost', "'cheap'"), /whole number/],
      ['an empty field', set('house', 'cost', "''"), /whole number/],
      ['a radius beyond the map', set('park', 'amenity-radius', 25), /from 0 to 24/],
      [
        'a share above 1',
        draftRule('economy/@workforce-share', '1.2'),
        /workforce-share of economy must be a number from 0 to 1/,
      ],
      ['a goal of nobody', draftRule('objective/@population', 0), /from 1 to 100000/],
      [
        'a renamed building',
        set('house', 'label', "'Palace'"),
        /label of building house may not be changed/,
      ],
      ['markup in a sprite', set('house', 'sprite', "'&lt;x&gt;'"), /may not be changed/],
      [
        'another building type',
        set('house', 'type', "'castle'"),
        /exactly the sections and buildings/,
      ],
      ['another format version', draftRule('persistence/@format-version', 2), /may not be changed/],
    ].forEach(([name, edit, message]) => {
      it(`rejects ${name}`, async () => {
        const el = await city({ ...base, edit: [edit] });
        const before = xml(el, 'catalog');
        await run(el, 'open');
        await run(el, 'edit');
        expect(draftError(el)).to.match(message);
        expect(doc(el, 'draft').querySelector('valid').textContent).to.equal('0');
        await run(el, 'apply');
        expect(xml(el, 'catalog')).to.equal(before);
      });
    });

    it('says nothing is wrong again once the value is repaired', async () => {
      const el = await city({
        ...base,
        bad: [set('house', 'cost', -1)],
        good: [set('house', 'cost', 600)],
      });
      await run(el, 'open');
      await run(el, 'bad');
      expect(draftError(el)).not.to.equal('');
      await run(el, 'good');
      expect(draftError(el)).to.equal('');
      await run(el, 'apply');
      expect(rule(el, 'house', 'cost')).to.equal('600');
    });
  });

  describe('scenarios', { timeout: 40_000 }, () => {
    /** a scenario with cheap houses, a built road and €1,234, taken from a game in progress */
    let cached;
    async function scenarioText() {
      cached ||= await makeScenario();
      return cached;
    }
    async function makeScenario() {
      const el = await city({
        ...base,
        cheap: [set('house', 'cost', 100), set('park', 'amenity-radius', 5)],
        money: [price(1234)],
        export: [{ call: 'build-scenario' }],
      });
      await applyRules(el, 'cheap');
      await run(el, 'build');
      await run(el, 'day');
      await run(el, 'day');
      await run(el, 'money');
      await run(el, 'export');
      return savedText(el);
    }

    const loader = {
      ...base,
      load: [{ call: 'load-import' }],
      startOver: [{ call: 'restart' }],
    };

    it('is a day-1 starting point with its own rules', async () => {
      const text = await scenarioText();
      const d = new DOMParser().parseFromString(text, 'application/xml');
      expect(d.documentElement.getAttribute('scenario')).to.equal('true');
      expect(d.querySelector('city > day').textContent).to.equal('1');
      expect(d.querySelector('city > population').textContent).to.equal('0');
      expect(d.querySelector('city > treasury').textContent).to.equal('1234');
      expect(d.querySelectorAll('report')).to.have.length(0);
      expect(d.querySelector('catalog > building[type="house"]').getAttribute('cost')).to.equal(
        '100',
      );
    });

    it('loads with its rules and resets to its own start, again and again', async () => {
      const el = await city(loader);
      await stage(el, await scenarioText());
      expect(imp(el, 'error')).to.equal('');
      expect(imp(el, 'summary')).to.contain('with its own rules (scenario)');
      await run(el, 'load');
      expect(rule(el, 'house', 'cost')).to.equal('100');
      expect(cityValue(el, 'treasury')).to.equal('1234');
      const start = [xml(el, 'city'), xml(el, 'catalog')];
      for (let i = 0; i < 2; i += 1) {
        await run(el, 'build');
        await run(el, 'day');
        expect(history(el)).to.have.length(1);
        await run(el, 'startOver');
        expect([xml(el, 'city'), xml(el, 'catalog')]).to.deep.equal(start);
        expect(history(el)).to.have.length(0);
        expect(stats(el)['custom-rules']).to.equal('1');
      }
    });

    it('keeps the rules with a saved game, and a plain save brings back the standard rules', async () => {
      const el = await city({ ...loader, pack: [{ call: 'build-package' }] });
      await run(el, 'pack');
      const plain = savedText(el);
      expect(plain).not.to.contain('<catalog');
      await stage(el, await scenarioText());
      await run(el, 'load');
      await run(el, 'pack');
      expect(savedText(el)).to.contain('<catalog');
      await stage(el, plain);
      await run(el, 'load');
      expect(rule(el, 'house', 'cost')).to.equal('500');
      expect(stats(el)['custom-rules']).to.equal('0');
      // and it is no scenario any more: restart is the standard start
      await run(el, 'startOver');
      expect(cityValue(el, 'treasury')).to.equal('10000');
    });

    [
      [
        'an out-of-range value',
        d => d.querySelector('catalog > economy').setAttribute('income-per-resident', '-5'),
        /income-per-resident of economy/,
      ],
      [
        'an added attribute',
        d => d.querySelector('catalog > building').setAttribute('onclick', 'x()'),
        /do not have the expected values/,
      ],
      [
        'an added element',
        d => d.querySelector('catalog').append(d.createElement('script')),
        /exactly the sections and buildings/,
      ],
      [
        'text inside a rule',
        d => (d.querySelector('catalog > economy').textContent = '{1+1}'),
        /values only/,
      ],
      [
        'a changed label',
        d =>
          d.querySelector('catalog > building[type="shop"]').setAttribute('label', '{instance()}'),
        /may not be changed/,
      ],
      [
        'a second set of rules',
        d => d.documentElement.append(d.querySelector('catalog').cloneNode(true)),
        /at most one set of rules/,
      ],
    ].forEach(([name, edit, message]) => {
      it(`rejects a scenario with ${name}`, async () => {
        const d = new DOMParser().parseFromString(await scenarioText(), 'application/xml');
        edit(d);
        const el = await city(loader);
        const before = [xml(el, 'city'), xml(el, 'catalog')];
        await stage(el, new XMLSerializer().serializeToString(d));
        expect(imp(el, 'valid'), imp(el, 'error')).to.equal('0');
        expect(imp(el, 'error')).to.match(message);
        await run(el, 'load');
        expect([xml(el, 'city'), xml(el, 'catalog')]).to.deep.equal(before);
      });
    });
  });
});
