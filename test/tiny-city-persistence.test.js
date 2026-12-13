/* eslint-disable no-unused-expressions */
/**
 * Tiny City - Phase 6: saving and loading (persistence only; undo stays disabled, FORE-ISSUES #6).
 *
 * A save is one <tiny-city-save> document with the city and the history. An incoming document is staged
 * in the instance `import`, judged by derived nodes and only copied into the city when it is valid.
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
  expectFinite,
} from './tiny-city-model.js';

const imp = (el, name) => doc(el, 'import').querySelector(name).textContent;

/** a built-up city that has lived through two days, saved */
async function savedCity() {
  const el = await city({
    build: [
      tile(5, 6, 'road'),
      tile(6, 6, 'house'),
      tile(7, 6, 'house'),
      tile(6, 5, 'road'),
      tile(1, 12, 'solar'),
      tile(2, 12, 'water'),
    ],
    day: [nextDay],
    pack: [{ call: 'build-package' }],
  });
  await run(el, 'build');
  await run(el, 'day');
  await run(el, 'day');
  await run(el, 'pack');
  return el;
}

// these play a whole city: some take 10 s under coverage on a fast machine, more on a CI runner
describe('Tiny City saving and loading (Phase 6)', { timeout: 40_000 }, () => {
  it('builds a save from the persistent state only', async () => {
    const el = await savedCity();
    const save = doc(el, 'package').documentElement;
    expect(save.localName).to.equal('tiny-city-save');
    expect(save.getAttribute('format')).to.equal('tiny-city');
    expect(save.getAttribute('version')).to.equal('1');
    expect(Array.from(save.children).map(c => c.localName)).to.deep.equal(['city', 'history']);
    expect(save.querySelectorAll('tile')).to.have.length(144);
    expect(save.querySelectorAll('report')).to.have.length(2);
    // nothing derived, nothing transient
    const text = savedText(el);
    ['road-access', 'essential-cost', 'feedback', 'catalog'].forEach(n =>
      expect(text, n).not.to.contain(n),
    );
    // building the save a second time replaces it instead of piling up
    await run(el, 'pack');
    expect(doc(el, 'package').documentElement.children).to.have.length(2);
  });

  it('is quiet while nothing is staged', async () => {
    const el = await city();
    expect(imp(el, 'present')).to.equal('0');
    expect(imp(el, 'error')).to.equal('');
    expect(imp(el, 'valid')).to.equal('0');
  });

  it('accepts what it saved: the round trip restores the city, the history and the statistics', async () => {
    const saved = await savedCity();
    const before = {
      authoritative: authoritative(saved),
      history: history(saved),
      stats: stats(saved),
      tiles: new XMLSerializer().serializeToString(doc(saved, 'city')),
    };
    const text = savedText(saved);

    const el = await city({ load: [{ call: 'load-import' }] });
    await stage(el, text);
    expect(imp(el, 'error')).to.equal('');
    expect(imp(el, 'valid')).to.equal('1');
    expect(imp(el, 'summary')).to.match(/^day 3, treasury €[\d,]+, \d+ residents, 6 buildings$/);
    await run(el, 'load');
    expect(authoritative(el)).to.equal(before.authoritative);
    expect(history(el)).to.deep.equal(before.history);
    expect(new XMLSerializer().serializeToString(doc(el, 'city'))).to.equal(before.tiles);
    // derived state is recomputed, not copied
    expect(stats(el)).to.deep.equal(before.stats);
    expectFinite(el);
    // and the staging area is empty again
    expect(imp(el, 'present')).to.equal('0');
  });

  it('keeps playing after a load', async () => {
    const saved = await savedCity();
    const el = await city({ load: [{ call: 'load-import' }], day: [nextDay] });
    await stage(el, savedText(saved));
    await run(el, 'load');
    const day = Number(cityValue(el, 'day'));
    await run(el, 'day');
    expect(Number(cityValue(el, 'day'))).to.equal(day + 1);
    expect(history(el)).to.have.length(3);
  });

  describe('rejects malformed or unsupported saves and leaves the city alone', () => {
    /** a valid save text, edited by `change` on its parsed document */
    let valid;
    const validText = async () => {
      valid ||= savedText(await savedCity());
      return valid;
    };
    /** the valid save, edited by `change`; a change that returns a string replaces the whole text */
    const edited = async change => {
      const d = new DOMParser().parseFromString(await validText(), 'application/xml');
      const whole = change(d);
      return typeof whole === 'string' && whole.startsWith('<')
        ? whole
        : new XMLSerializer().serializeToString(d);
    };
    const first = (d, sel) => d.querySelector(sel);

    const cases = [
      [
        'an unsupported version',
        d => d.documentElement.setAttribute('version', '2'),
        /format version 2/,
      ],
      ['no version', d => d.documentElement.removeAttribute('version'), /format version/],
      ['a wrong root', () => '<other/>', /not a Tiny City save/],
      ['no history', d => first(d, 'history').remove(), /exactly one city/],
      [
        'a second city',
        d => d.documentElement.append(first(d, 'city').cloneNode(true)),
        /exactly one city/,
      ],
      ['a missing treasury', d => first(d, 'treasury').remove(), /missing a required value/],
      [
        'a treasury that is not a number',
        d => (first(d, 'treasury').textContent = 'lots'),
        /whole number/,
      ],
      ['a fractional day', d => (first(d, 'day').textContent = '2.5'), /whole number/],
      ['a day below 1', d => (first(d, 'day').textContent = '0'), /out of range/],
      ['a day above the limit', d => (first(d, 'day').textContent = '99999'), /out of range/],
      ['a negative population', d => (first(d, 'population').textContent = '-1'), /out of range/],
      [
        'an absurd treasury',
        d => (first(d, 'treasury').textContent = '99999999999'),
        /out of range/,
      ],
      [
        'a streak above the objective',
        d => (first(d, 'success-streak').textContent = '6'),
        /out of range/,
      ],
      [
        'an objective day after the current day',
        d => (first(d, 'objective-reached-day').textContent = '40'),
        /objective was reached/,
      ],
      ['a missing tile', d => first(d, 'tile').remove(), /144 tiles|12 × 12/],
      ['an extra tile', d => first(d, 'map').append(first(d, 'tile').cloneNode(true)), /12 × 12/],
      ['a wrong map size', d => first(d, 'map').setAttribute('width', '13'), /12 × 12/],
      ['a tile outside the map', d => first(d, 'tile').setAttribute('x', '13'), /coordinate/],
      ['a tile with no coordinate', d => first(d, 'tile').removeAttribute('y'), /coordinate/],
      ['a tile with a text coordinate', d => first(d, 'tile').setAttribute('x', 'a'), /coordinate/],
      ['two tiles on one field', d => first(d, 'tile').setAttribute('x', '2'), /same coordinates/],
      [
        'an unknown building',
        d => first(d, 'tile').setAttribute('type', 'castle'),
        /does not know/,
      ],
      ['a tile with no type', d => first(d, 'tile').removeAttribute('type'), /does not know/],
      ['a missing report', d => first(d, 'report').remove(), /one complete report/],
      [
        'a report with a missing figure',
        d => first(d, 'report').removeAttribute('income'),
        /one complete report/,
      ],
      [
        'a report figure that is not a number',
        d => first(d, 'report').setAttribute('treasury', 'x'),
        /one complete report/,
      ],
      [
        'reports out of order',
        d => d.querySelectorAll('report')[1].setAttribute('day', '1'),
        /not in order/,
      ],
      [
        'a foreign element in the history',
        d => first(d, 'history').append(d.createElement('script')),
        /one complete report/,
      ],
    ];

    cases.forEach(([name, change, message]) => {
      it(`rejects ${name}`, async () => {
        const el = await city({ load: [{ call: 'load-import' }] });
        const live = authoritative(el);
        const liveTiles = new XMLSerializer().serializeToString(doc(el, 'city'));
        const text = await edited(change);
        await stage(el, text);
        expect(imp(el, 'valid'), `${name}: ${imp(el, 'error')}`).to.equal('0');
        expect(imp(el, 'error')).to.match(message);
        await run(el, 'load');
        // nothing was copied: the city and the history are exactly as they were
        expect(authoritative(el)).to.equal(live);
        expect(new XMLSerializer().serializeToString(doc(el, 'city'))).to.equal(liveTiles);
        expect(history(el)).to.have.length(0);
        expect(imp(el, 'present'), 'the rejected file stays staged until it is discarded').to.equal(
          '1',
        );
      });
    });

    it('rejects text that is not XML and plain text', async () => {
      const el = await city();
      const file = doc(el, 'import').querySelector('file');
      file.textContent = 'just some text';
      el.getModel().updateModel();
      expect(imp(el, 'present')).to.equal('1');
      expect(imp(el, 'valid')).to.equal('0');
      expect(imp(el, 'error')).to.match(/not a Tiny City save/);
    });

    it('does not interpret what it reads: markup and expressions in a save stay data', async () => {
      const el = await city({ load: [{ call: 'load-import' }] });
      const hostile = await edited(d => {
        first(d, 'tile').setAttribute(
          'type',
          "{instance('city')/treasury}<script>window.__pwned=1</script>",
        );
      });
      await stage(el, hostile);
      expect(imp(el, 'valid')).to.equal('0');
      await run(el, 'load');
      expect(window.__pwned).to.be.undefined;
      expect(cityValue(el, 'treasury')).to.equal('10000');
    });
  });

  it('discards a staged save and leaves everything as it was', async () => {
    const saved = await savedCity();
    const el = await city({ discard: [{ call: 'discard-import' }] });
    const live = authoritative(el);
    await stage(el, savedText(saved));
    expect(imp(el, 'valid')).to.equal('1');
    await run(el, 'discard');
    expect(imp(el, 'present')).to.equal('0');
    expect(authoritative(el)).to.equal(live);
  });

  describe('browser storage', () => {
    const KEY = 'tiny-city/save';
    afterEach(() => localStorage.removeItem(KEY));

    it('saves in this browser and reads the save back into staging, then loads it', async () => {
      localStorage.removeItem(KEY);
      const first = await city({
        build: [tile(5, 6, 'road'), tile(6, 6, 'house')],
        pack: [{ call: 'build-package' }, { send: 'save-local' }],
      });
      await run(first, 'build');
      await run(first, 'pack');
      await new Promise(r => setTimeout(r, 200));
      expect(localStorage.getItem(KEY)).to.contain('<tiny-city-save');
      expect(doc(first, 'ui').querySelector('feedback').textContent).to.equal(
        'Saved day 1 in this browser.',
      );

      const second = await city({
        read: [{ call: 'discard-import' }, { send: 'read-local' }],
        load: [{ call: 'load-import' }],
      });
      await run(second, 'read');
      await new Promise(r => setTimeout(r, 200));
      expect(imp(second, 'present')).to.equal('1');
      expect(imp(second, 'error')).to.equal('');
      expect(imp(second, 'valid')).to.equal('1');
      expect(imp(second, 'summary')).to.contain('2 buildings');
      await run(second, 'load');
      expect(new XMLSerializer().serializeToString(doc(second, 'city'))).to.equal(
        new XMLSerializer().serializeToString(doc(first, 'city')),
      );
    });

    it('says so when nothing has been saved yet, and changes nothing', async () => {
      localStorage.removeItem(KEY);
      const el = await city({ read: [{ call: 'discard-import' }, { send: 'read-local' }] });
      const live = authoritative(el);
      await run(el, 'read');
      await new Promise(r => setTimeout(r, 200));
      expect(imp(el, 'present')).to.equal('0');
      expect(doc(el, 'ui').querySelector('feedback').textContent).to.equal(
        'No city has been saved in this browser yet.',
      );
      expect(authoritative(el)).to.equal(live);
    });

    it('stages a corrupt browser save as an invalid one instead of loading it', async () => {
      localStorage.setItem(
        KEY,
        '<tiny-city-save format="tiny-city" version="1"><city/><history/></tiny-city-save>',
      );
      const el = await city({
        read: [{ call: 'discard-import' }, { send: 'read-local' }],
        load: [{ call: 'load-import' }],
      });
      const live = authoritative(el);
      await run(el, 'read');
      await new Promise(r => setTimeout(r, 200));
      expect(imp(el, 'valid')).to.equal('0');
      await run(el, 'load');
      expect(authoritative(el)).to.equal(live);
    });
  });
});
