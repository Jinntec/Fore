import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';

import '../index.js';
import { evaluateXPath, evaluateXPathToStrings } from '../src/xpath-evaluation.js';

async function form(markup) {
  const el = await fixture(markup);
  if (!el.ready) await oneEvent(el, 'ready');
  return el;
}

const value = (el, id) => el.querySelector(`#${id}`).value;

const forms = {
  json: { data: '{"ui": {"q": "drama"}}', path: '?ui?q' },
  html: { data: '<data><ui><q>drama</q></ui></data>', path: 'ui/q' },
};

const editable = (type, { data, path }) => `
  <fx-fore>
    <fx-model><fx-instance type="${type}">${data}</fx-instance></fx-model>
    <fx-var name="v" value="${path}"></fx-var>
    <fx-group>
      <fx-control id="c" ref="${path}"></fx-control>
      <fx-output id="plain" value="${path}"></fx-output>
      <fx-output id="computed" value="concat(${path}, '!')"></fx-output>
      <fx-output id="variable" value="$v"></fx-output>
    </fx-group>
    <fx-output id="outside" value="${path}"></fx-output>
    <fx-trigger><button>set</button><fx-setvalue ref="${path}" value="'set'"></fx-setvalue></fx-trigger>
  </fx-fore>`;

describe('fx-output with a value expression', () => {
  Object.entries(forms).forEach(([type, setup]) => {
    it(`follows edits and actions with ${type} data`, async () => {
      const el = await form(editable(type, setup));
      const shows = text =>
        waitUntil(
          () =>
            ['plain', 'variable', 'outside'].every(id => value(el, id) === text) &&
            value(el, 'computed') === `${text}!`,
          `all outputs show ${text}`,
        );
      await shows('drama');
      const { widget } = el.querySelector('#c');
      widget.value = 'noir';
      widget.dispatchEvent(new Event('input'));
      widget.dispatchEvent(new Event('blur'));
      await shows('noir');
      el.querySelector('button').click();
      await shows('set');
    });
  });

  it('notices added nodes', async () => {
    const el = await form(`
      <fx-fore>
        <fx-model><fx-instance type="html"><data><i>a</i></data></fx-instance></fx-model>
        <fx-output id="count" value="count(i)"></fx-output>
        <fx-trigger><button>add</button><fx-insert ref="i"></fx-insert></fx-trigger>
      </fx-fore>`);
    await waitUntil(() => value(el, 'count') === '1');
    el.querySelector('button').click();
    await waitUntil(() => value(el, 'count') === '2');
  });
});

describe('forms with different data on one page', () => {
  it('works with a JSON form and an XML form', async () => {
    const holder = await fixture(
      `<div>${editable('json', forms.json)}${editable('html', forms.html)}</div>`,
    );
    const [, xml] = holder.querySelectorAll('fx-fore');
    await waitUntil(() => value(xml, 'plain') === 'drama');
    await waitUntil(() => xml.querySelector('#c').value === 'drama');
  });
});

describe('lookups continuing after ?*', () => {
  const data = {
    movies: [
      { title: 'Matrix', tags: ['a', 'b'] },
      { title: 'Brazil', tags: ['c'] },
    ],
    matrix: [
      [1, 2],
      [3, 4],
    ],
  };
  let el;
  beforeEach(async () => {
    el = await form(
      `<fx-fore><fx-model><fx-instance type="json">${JSON.stringify(data)}</fx-instance></fx-model></fx-fore>`,
    );
  });
  const strings = expr => evaluateXPathToStrings(expr, el.getModel().getDefaultContext(), el);

  [
    ['?movies?*?title', ['Matrix', 'Brazil']],
    ['$default?movies?*?title', ['Matrix', 'Brazil']],
    ['instance()?movies?*?tags', ['a', 'b', 'c']],
    ['?movies?*?tags?*', ['a', 'b', 'c']],
    ['?movies?*?tags?1', ['a', 'c']],
    ['?matrix?*?*', ['1', '2', '3', '4']],
    ['?movies?*?nothing', []],
  ].forEach(([expr, expected]) => {
    it(`resolves ${expr}`, () => expect(strings(expr)).to.deep.equal(expected));
  });

  it('returns nodes bound to the data', () => {
    const [first] = evaluateXPath('?movies?*?title', el.getModel().getDefaultContext(), el);
    first.set('Alien');
    expect(el.getModel().getDefaultInstance().instanceData.movies[0].title).to.equal('Alien');
  });
});
