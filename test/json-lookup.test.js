/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent } from '@open-wc/testing';

import '../index.js';
import { JSONNode, getLensForNode } from '../src/json/JSONNode.js';
import {
  evaluateXPath,
  evaluateXPathToBoolean,
  evaluateXPathToFirstNode,
  evaluateXPathToNodes,
  evaluateXPathToNumber,
  evaluateXPathToString,
  evaluateXPathToStrings,
} from '../src/xpath-evaluation.js';

const movies = {
  ui: { query: 'Ma', pick: 2, genres: ['scifi', 'drama'] },
  movies: [
    { title: 'Matrix', year: 1999, genre: 'scifi' },
    { title: 'Brazil', year: 1985, genre: 'drama' },
    { title: 'Magnolia', year: 1999, genre: 'drama' },
  ],
};

describe('JSON lookup expressions', () => {
  let el;
  let root;
  beforeEach(async () => {
    el = await fixture(`
      <fx-fore>
        <fx-model>
          <fx-instance type="json">${JSON.stringify(movies)}</fx-instance>
          <fx-instance type="json" id="other">{"name": "other", "count": 2}</fx-instance>
        </fx-model>
        <fx-repeat id="r" ref="instance('default')?movies?*">
          <template><fx-output ref="?title"></fx-output></template>
        </fx-repeat>
      </fx-fore>
    `);
    if (!el.ready) await oneEvent(el, 'ready');
    root = el.getModel().getDefaultContext();
  });

  const string = (expr, context = root) => evaluateXPathToString(expr, context, el);
  const strings = (expr, context = root) => evaluateXPathToStrings(expr, context, el);
  const first = (expr, context = root) => evaluateXPathToFirstNode(expr, context, el);
  const nodes = (expr, context = root) => evaluateXPathToNodes(expr, context, el);
  const number = (expr, context = root) => evaluateXPathToNumber(expr, context, el);
  const boolean = (expr, context = root) => evaluateXPathToBoolean(expr, context, el);
  const titles = list => list.map(node => node.get('title').value);

  it('follows keys and positions', () => {
    expect(string('?ui?query')).to.equal('Ma');
    expect(string('?movies?2?title')).to.equal('Brazil');
    expect(string('?movies[3]?title')).to.equal('Magnolia');
    expect(number('?movies?1?year')).to.equal(1999);
    expect(first('?movies?2').get('title').value).to.equal('Brazil');
  });

  it('addresses other instances', () => {
    expect(string("instance('other')?name")).to.equal('other');
    expect(number("instance('other')?count")).to.equal(2);
    expect(string("instance('default')?ui?query")).to.equal('Ma');
  });

  it('returns all members with *', () => {
    expect(titles(nodes('?movies?*'))).to.deep.equal(['Matrix', 'Brazil', 'Magnolia']);
    expect(first('?movies?*').get('title').value).to.equal('Matrix');
    expect(strings('?ui?genres?*')).to.deep.equal(['scifi', 'drama']);
  });

  it('resolves relative to a context node', () => {
    const brazil = first('?movies?2');
    expect(string('?title', brazil)).to.equal('Brazil');
    expect(strings('?year', brazil)).to.deep.equal(['1985']);
    expect(first('.', brazil)).to.equal(brazil);
    expect(nodes('.', brazil)).to.deep.equal([brazil]);
  });

  it('is empty for what does not exist', () => {
    expect(string('?nothing?here')).to.equal('');
    expect(first('?movies?9')).to.be.null;
    expect(nodes('?nothing')).to.deep.equal([]);
    expect(strings('?nothing')).to.deep.equal([]);
  });

  it('computes with lookups', () => {
    expect(number('?movies?1?year + 1')).to.equal(2000);
    expect(boolean("?ui?query = 'Ma'")).to.be.true;
    expect(boolean('?movies?1?year < 1990')).to.be.false;
    expect(string("concat(?ui?query, '!')")).to.equal('Ma!');
    expect(strings("concat(?ui?query, '!')")).to.deep.equal(['Ma!']);
    expect(evaluateXPath('count(?movies?*)', root, el)[0]).to.equal(3);
  });

  it('treats a question mark in a string literal as text', () => {
    expect(string("'really?'")).to.equal('really?');
    expect(strings("'really?'")).to.deep.equal(['really?']);
  });

  [
    ['?year = 1999', ['Matrix', 'Magnolia']],
    ['?year < 1990', ['Brazil']],
    ["?year >= 1999 and ?genre = 'drama'", ['Magnolia']],
    ["starts-with(?title, instance('default')?ui?query)", ['Matrix', 'Magnolia']],
    ["contains(lower-case(?title), 'ra')", ['Brazil']],
    ["?genre != 'drama'", ['Matrix']],
    ['true()', ['Matrix', 'Brazil', 'Magnolia']],
    ['false()', []],
  ].forEach(([predicate, expected]) => {
    it(`filters with [${predicate}]`, () => {
      const expr = `instance('default')?movies?*[${predicate}]`;
      expect(titles(nodes(expr))).to.deep.equal(expected);
      expect(first(expr)?.get('title').value).to.equal(expected[0]);
      expect(titles(evaluateXPath(expr, root, el))).to.deep.equal(expected);
    });
  });

  it('reports an unknown instance', () => {
    const messages = [];
    el.addEventListener('error', e => messages.push(e.detail.message), true);
    evaluateXPath("instance('ghost')?name", root, el);
    expect(messages.join()).to.include('ghost');
  });

  it('uses index() inside brackets', () => {
    el.querySelector('#r').setIndex(2);
    expect(string("?movies[index('r')]?title")).to.equal('Brazil');
    expect(string("?movies?*[?title = 'Brazil']?year")).to.equal('1985');
    expect(strings("index('r')")).to.deep.equal(['2']);
    expect(string("index('r')")).to.equal('2');
  });
});

describe('JSONNode editing', () => {
  const wrap = value => new JSONNode(value);

  it('inserts into arrays and objects', () => {
    const list = wrap([1, 3]);
    list.insert(2, 1);
    list.insert(4);
    expect(list.value).to.deep.equal([1, 2, 3, 4]);
    expect(list.children.map(c => c.keyOrIndex)).to.deep.equal([0, 1, 2, 3]);

    const map = wrap({});
    map.insert('x', 'a');
    expect(map.get('a').value).to.equal('x');
  });

  it('rejects what cannot be inserted', () => {
    expect(() => wrap({}).insert(1)).to.throw('string key');
    expect(() => wrap('text').insert(1)).to.throw('primitive');
  });

  it('deletes from arrays and objects', () => {
    const root = wrap({ list: [1, 2], name: 'n' });
    root.get('list').get(0).delete();
    root.get('name').delete();
    expect(root.value).to.deep.equal({ list: [2] });
    root.delete();
    expect(root.value).to.deep.equal({ list: [2] });
  });

  it('wraps values that are no lens nodes yet', () => {
    const parent = wrap({ a: 1 });
    const child = parent.get('a');
    expect(getLensForNode(child)).to.equal(child);
    expect(getLensForNode(1, parent, 'a', 'data').getPath()).to.equal('$data/a');
  });
});

describe('fx-var with JSON data', () => {
  // converting a lens node for FontoXPath used to recurse until the stack overflowed, which
  // left the form unready without any error message
  ["instance('default')?ui", "instance('default')?ui?query"].forEach(value => {
    it(`lets the form initialize with the value ${value}`, async () => {
      const el = await fixture(`
        <fx-fore>
          <fx-model><fx-instance type="json">{"ui": {"query": "Ma"}}</fx-instance></fx-model>
          <fx-var name="v" value="${value}"></fx-var>
        </fx-fore>
      `);
      if (!el.ready) await oneEvent(el, 'ready');
      expect(el.querySelector('fx-var[name="v"]')._rawValues).to.have.lengthOf(1);
    });
  });
});
