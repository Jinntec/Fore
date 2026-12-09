/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';

import '../index.js';
import * as xpath from '../src/xpath-evaluation.js';

async function form(markup) {
  const el = await fixture(markup);
  if (!el.ready) await oneEvent(el, 'ready');
  return el;
}

const data = {
  ui: { query: 'drama', count: 2, open: true },
  movies: [
    { title: 'Matrix', genre: 'scifi' },
    { title: 'Brazil', genre: 'drama' },
  ],
};

const jsonForm = () =>
  form(`
    <fx-fore>
      <fx-model>
        <fx-instance type="json">${JSON.stringify(data)}</fx-instance>
        <fx-instance type="json" id="other">{"name": "second"}</fx-instance>
      </fx-model>
      <fx-var name="ui" value="?ui"></fx-var>
      <fx-var name="movies" value="?movies"></fx-var>
      <fx-var name="made" value="map{'query': 'computed'}"></fx-var>
      <fx-var name="again" value="$ui?query"></fx-var>
      <fx-group>
        <span id="t-var">{$ui?query}</span>
        <span id="t-default">{$default?ui?query}</span>
        <span id="t-other">{$other?name}</span>
        <span id="t-made">{$made?query}</span>
        <span id="t-again">{$again}</span>
        <fx-output id="o-var" value="$ui?query"></fx-output>
        <fx-output id="o-default" value="$default?ui?query"></fx-output>
        <fx-output id="o-other" value="$other?name"></fx-output>
        <fx-output id="r-var" ref="$ui?query"></fx-output>
        <fx-control id="c-var" ref="$ui?query"></fx-control>
        <fx-control id="c-default" ref="$default?ui?count"></fx-control>
      </fx-group>
    </fx-fore>
  `);

describe('lookups on variables', () => {
  [
    ['t-var', 'drama'],
    ['t-default', 'drama'],
    ['t-other', 'second'],
    ['t-made', 'computed'],
    ['t-again', 'drama'],
  ].forEach(([id, expected]) => {
    it(`shows ${expected} in the template #${id}`, async () => {
      const el = await jsonForm();
      await waitUntil(() => el.querySelector(`#${id}`).textContent === expected);
    });
  });

  [
    ['o-var', 'drama'],
    ['o-default', 'drama'],
    ['o-other', 'second'],
    ['r-var', 'drama'],
    ['c-var', 'drama'],
  ].forEach(([id, expected]) => {
    it(`shows ${expected} in #${id}`, async () => {
      const el = await jsonForm();
      await waitUntil(() => el.querySelector(`#${id}`).value === expected);
    });
  });

  [
    ['c-var', 'query', 'noir'],
    ['c-default', 'count', '7'],
  ].forEach(([id, key, value]) => {
    it(`edits the instance data through the ref of #${id}`, async () => {
      const el = await jsonForm();
      const control = el.querySelector(`#${id}`);
      await waitUntil(() => control.widget.value !== '');
      control.widget.value = value;
      control.widget.dispatchEvent(new Event('input'));
      control.widget.dispatchEvent(new Event('blur'));
      const ui = () => el.getModel().getDefaultInstance().instanceData.ui;
      await waitUntil(() => String(ui()[key]) === value);
    });
  });

  it('updates what shows an edited value', async () => {
    const el = await jsonForm();
    const control = el.querySelector('#c-var');
    await waitUntil(() => control.widget.value === 'drama');
    control.widget.value = 'noir';
    control.widget.dispatchEvent(new Event('input'));
    control.widget.dispatchEvent(new Event('blur'));
    await waitUntil(() => el.querySelector('#r-var').value === 'noir', 'fx-output ref');
    await waitUntil(
      () => el.querySelector('#t-default').textContent === 'noir',
      'template $default',
    );
    await waitUntil(() => el.querySelector('#t-var').textContent === 'noir', 'template $ui');
  });

  it('repeats over what a variable leads to', async () => {
    const el = await form(`
      <fx-fore>
        <fx-model><fx-instance type="json">${JSON.stringify(data)}</fx-instance></fx-model>
        <fx-var name="all" value="?movies"></fx-var>
        <fx-group>
          <fx-repeat id="a" ref="$default?movies?*"><template><fx-output ref="?title"></fx-output></template></fx-repeat>
          <fx-repeat id="b" ref="$all"><template><fx-output ref="?title"></fx-output></template></fx-repeat>
        </fx-group>
      </fx-fore>
    `);
    const titles = id => Array.from(el.querySelectorAll(`#${id} fx-output`), o => o.value);
    await waitUntil(() => titles('a').join() === 'Matrix,Brazil', 'repeat on $default');
    await waitUntil(() => titles('b').join() === 'Matrix,Brazil', 'repeat on $all');
  });

  describe('in every evaluation function', () => {
    let el;
    let scope;
    let root;
    beforeEach(async () => {
      el = await jsonForm();
      scope = el.querySelector('#t-var');
      root = el.getModel().getDefaultContext();
    });
    const run = (name, expr) => xpath[name](expr, root, scope);
    const raw = nodes => nodes.map(node => node.value);

    ['$ui?query', '$default?ui?query'].forEach(expr => {
      it(`resolves ${expr}`, () => {
        expect(raw(run('evaluateXPath', expr))).to.deep.equal(['drama']);
        expect(raw(run('evaluateXPathToNodes', expr))).to.deep.equal(['drama']);
        expect(run('evaluateXPathToFirstNode', expr).value).to.equal('drama');
        expect(run('evaluateXPathToString', expr)).to.equal('drama');
        expect(run('evaluateXPathToStrings', expr)).to.deep.equal(['drama']);
        expect(run('evaluateXPathToBoolean', expr)).to.be.true;
      });
    });

    it('resolves numbers', () => {
      expect(run('evaluateXPathToNumber', '$ui?count')).to.equal(2);
    });

    it('is empty for a missing key', () => {
      expect(run('evaluateXPath', '$ui?nothing')).to.deep.equal([]);
      expect(run('evaluateXPathToString', '$ui?nothing')).to.equal('');
      expect(run('evaluateXPathToBoolean', '$ui?nothing')).to.be.false;
    });

    it('returns the instance data for the variable itself', () => {
      expect(run('evaluateXPathToString', '$again')).to.equal('drama');
      expect(run('evaluateXPathToNodes', '$movies').map(n => n.get('title').value)).to.deep.equal([
        'Matrix',
        'Brazil',
      ]);
    });

    it('works on a variable holding the members of an array', () => {
      expect(run('evaluateXPathToStrings', '$movies?title')).to.deep.equal(['Matrix', 'Brazil']);
    });

    it('filters what a variable leads to', () => {
      const nodes = run('evaluateXPathToNodes', "$default?movies?*[?genre = 'drama']");
      expect(nodes.map(n => n.get('title').value)).to.deep.equal(['Brazil']);
    });

    [
      '$default?movies?*[contains(., $ui?query)]',
      '$default?movies?*[contains(., $made?nothing || $ui?query)]',
      '?movies?*[?genre = $ui?query]',
      '?movies?*[?genre = $default?ui?query]',
      '?movies?*[contains(., $again)]',
    ].forEach(expr => {
      it(`uses variables in the predicate of ${expr}`, () => {
        const nodes = run('evaluateXPathToNodes', expr);
        expect(nodes.map(n => n.get('title').value)).to.deep.equal(['Brazil']);
      });
    });

    it('leaves operators and functions to XPath', () => {
      expect(run('evaluateXPathToBoolean', "$ui?query = 'drama'")).to.be.true;
      expect(run('evaluateXPathToNumber', '$ui?count + 1')).to.equal(3);
      expect(run('evaluateXPathToString', "$ui?query || '!'")).to.equal('drama!');
      expect(run('evaluateXPathToStrings', 'count($default?movies?*)')).to.deep.equal(['2']);
      expect(run('evaluateXPath', "$made?query = 'computed'")).to.deep.equal([true]);
    });
  });

  it('looks up in XPath maps in a form with XML data', async () => {
    const el = await form(`
      <fx-fore>
        <fx-model><fx-instance type="html"><data></data></fx-instance></fx-model>
        <fx-var name="m" value="map{'query': 'drama'}"></fx-var>
        <fx-group><span id="t">{$m?query}</span></fx-group>
      </fx-fore>
    `);
    await waitUntil(() => el.querySelector('#t').textContent === 'drama');
  });
});
