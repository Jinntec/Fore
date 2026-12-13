/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';
import {
  evaluateXPath,
  evaluateXPathToBoolean,
  evaluateXPathToFirstNode,
  evaluateXPathToNodes,
  evaluateXPathToString,
} from '../src/xpath-evaluation.js';

describe('Fore XPath functions', () => {
  let el;

  beforeAll(async () => {
    el = fixtureSync(html`
      <fx-fore data-flavour="plain">
        <fx-model>
          <fx-instance type="html">
            <data><name>fore</name></data>
          </fx-instance>
          <fx-instance id="j" type="json">{"a": 1}</fx-instance>
        </fx-model>
        <fx-group></fx-group>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
  });

  const context = () => el.getModel().getDefaultContext();
  const string = xpath => evaluateXPathToString(xpath, context(), el);

  it('opts into XPath error traces on the owning form', () => {
    const group = el.querySelector('fx-group');
    const messages = [];
    const capture = event => {
      event.stopPropagation();
      messages.push(event.detail.message);
    };
    group.addEventListener('error', capture);
    try {
      evaluateXPath('1 idiv 0', context(), group);
      el.setAttribute('xpath-debug', '');
      evaluateXPath('1 idiv 0', context(), group);
      expect(messages[0]).to.include('FOAR0001').and.not.include('at <idivOp>');
      expect(messages[1]).to.include('at <idivOp>');
    } finally {
      el.removeAttribute('xpath-debug');
      group.removeEventListener('error', capture);
    }
  });

  it('base64encode()', () => {
    expect(string("base64encode('fore')")).to.equal(btoa('fore'));
  });

  it('boolean-from-string()', () => {
    expect(evaluateXPathToBoolean("boolean-from-string('TRUE')", context(), el)).to.be.true;
    expect(evaluateXPathToBoolean("boolean-from-string('1')", context(), el)).to.be.true;
    expect(evaluateXPathToBoolean("boolean-from-string('yes')", context(), el)).to.be.false;
  });

  it('local-date() and local-dateTime()', () => {
    expect(string('local-date()')).to.equal(new Date().toLocaleDateString());
    expect(string('local-dateTime()')).to.contain(new Date().toLocaleDateString());
  });

  describe('uri functions', () => {
    let original;

    beforeAll(() => {
      original = window.location.href;
      window.history.replaceState(null, '', '/some/path/page.html?q=1&empty=#frag');
    });

    afterAll(() => window.history.replaceState(null, '', original));

    [
      ['uri()', () => window.location.href],
      ['uri-fragment()', () => '#frag'],
      ['uri-host()', () => window.location.host],
      ['uri-port()', () => window.location.port],
      ['uri-query()', () => '?q=1&empty='],
      ['uri-path()', () => '/some/path/page.html'],
      ['uri-relpath()', () => '/some/path/'],
      ['uri-scheme()', () => 'http:'],
      ['uri-scheme-specific-part()', () => window.location.href.replace(/^http:/, '')],
      ["uri-param('q')", () => '1'],
      ["uri-param('missing')", () => ''],
      ["uri-param('')", () => ''],
    ].forEach(([xpath, expected]) => {
      it(xpath, () => {
        expect(string(xpath)).to.equal(expected());
      });
    });
  });

  it('fore-attr() reads an attribute of the owning fx-fore', () => {
    const group = el.querySelector('fx-group');
    expect(evaluateXPathToString("fore-attr('data-flavour')", context(), group)).to.equal('plain');
    expect(evaluateXPathToString("fore-attr('nope')", context(), group)).to.equal('');
  });

  it('parse() turns a string into an element', () => {
    const parsed = evaluateXPathToFirstNode("parse('<a><b/></a>')", context(), el);
    expect(parsed.nodeName).to.equal('a');
    expect(parsed.firstElementChild.nodeName).to.equal('b');
  });

  it('log() serializes an instance', () => {
    expect(string("log('default')")).to.match(/<data[^>]*>\n  <name>fore<\/name>\n<\/data>/);
  });

  it('log() is empty for an unknown instance', () => {
    expect(string("log('nope')")).to.equal('');
  });

  it('logtree() renders an instance into the form, replacing an earlier tree', () => {
    string("logtree('default')");
    string("logtree('default')");
    const trees = el.querySelectorAll('.logtree');
    expect(trees).to.have.length(1);
    expect(
      trees[0].querySelector('details[data-path="data"] > details > summary').textContent,
    ).to.contain('<name>fore</name>');
    trees[0].remove();
  });

  it('index() is 1 for unknown repeats', () => {
    expect(string("index('nope')")).to.equal('1');
  });
});

describe('predicates on JSON instances', () => {
  let el;

  beforeAll(async () => {
    el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="json"
            >{"words": ["apple", "banana", "cherry"], "items": [{"n": "a", "q": 1, "big": 2, "done":
            false}, {"n": "b", "q": 5, "big": 10, "done": true}], "needle": "an", "min":
            3}</fx-instance
          >
        </fx-model>
        <fx-group></fx-group>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
  });

  const select = xpath =>
    evaluateXPathToNodes(
      xpath,
      el.getModel().getDefaultContext(),
      el.querySelector('fx-group'),
    ).map(n => n.value);
  const words = predicate => select(`instance('default')?words?*[${predicate}]`);
  const names = predicate => select(`instance('default')?items?*[${predicate}]`).map(v => v.n);

  it('keeps all or nothing for boolean predicates', () => {
    expect(words('true()')).to.have.length(3);
    expect(words('false()')).to.deep.equal([]);
  });

  it('filters with contains() and a literal', () => {
    expect(words("contains(., 'rr')")).to.deep.equal(['cherry']);
  });

  it('filters with contains() and a lookup into the instance', () => {
    expect(words("contains(., instance('default')?needle)")).to.deep.equal(['banana']);
  });

  it('keeps everything if the search term is empty', () => {
    expect(words("contains(., '')")).to.have.length(3);
  });

  it('compares string properties of the item', () => {
    expect(names("?n = 'a'")).to.deep.equal(['a']);
  });

  it('compares numeric properties of the item', () => {
    expect(names('?q > 3')).to.deep.equal(['b']);
    expect(names('?q = 1')).to.deep.equal(['a']);
    expect(names('?q + 1 = 6')).to.deep.equal(['b']);
  });

  it('compares numbers as numbers, not as strings', () => {
    // as strings "10" would be less than "3"
    expect(names("?big > instance('default')?min")).to.deep.equal(['b']);
    expect(names("instance('default')?min < ?big")).to.deep.equal(['b']);
  });

  it('compares boolean properties', () => {
    expect(names('?done = true()')).to.deep.equal(['b']);
    expect(names('?done = false()')).to.deep.equal(['a']);
  });

  it('compares against a value elsewhere in the instance', () => {
    expect(names("?q > instance('default')?min")).to.deep.equal(['b']);
  });

  it('selects nothing for a predicate that cannot be evaluated', () => {
    expect(names('?q >')).to.deep.equal([]);
  });
});
