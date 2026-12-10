// A page and the model without a page must do the same with the same insert: same data, same errors.
// A second layer of validation reads the page on a server, takes its model and runs the actions:
// what that does must never differ from what the page did. Every case runs `fx-insert` on a page
// and `insert()` of the model with the same attributes, and compares data and error messages.
import { oneEvent } from '@open-wc/testing';
import { expect } from 'vitest';
import '../index.js';
import { createModel } from '../src/model/create-model.js';

const XML =
  '<data><item x="1">a</item><item x="2">b</item><item x="3">c</item><group><entry>x</entry></group></data>';
const JSON_DATA = { rows: [{ n: 1 }, { n: 2 }, { n: 3 }], other: 'x' };

const describeXml = root =>
  Array.from(root.children)
    .map(child => {
      const attrs = Array.from(child.attributes)
        .map(a => `${a.name}=${a.value}`)
        .join(',');
      const inner = child.children.length
        ? `(${describeXml(child)})`
        : `:${child.textContent}`;
      return `${child.localName}${attrs ? `[${attrs}]` : ''}${inner}`;
    })
    .join(' ');

/** the attributes of the `fx-insert` as the specification `insert()` takes */
function specOf(attrs) {
  const a = Object.fromEntries(
    [...attrs.matchAll(/([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'))?/g)].map(m => [m[1], m[2] ?? m[3] ?? '']),
  );
  const spec = { ref: a.ref };
  if (a.at !== undefined) spec.at = a.at;
  if (a.position) spec.position = a.position;
  if (a.context) spec.context = a.context;
  if (a.origin) spec.origin = a.origin;
  if (a['keep-values'] !== undefined) spec.keepValues = true;
  return spec;
}

async function onPage({ instance, binds = '', attrs }, read) {
  const host = document.createElement('div');
  host.innerHTML =
    `<fx-fore><fx-model>${instance}${binds}</fx-model>` +
    `<fx-trigger id="t"><button>x</button><fx-insert ${attrs}></fx-insert></fx-trigger></fx-fore>`;
  const fore = host.querySelector('fx-fore');
  const errors = [];
  // the form stops `error` events at itself, so listen before it does
  host.addEventListener('error', event => errors.push(String(event.detail?.message ?? event.detail)), true);
  const ready = oneEvent(fore, 'ready');
  document.body.appendChild(host);
  await ready;
  try {
    await fore.querySelector('#t').performActions();
  } catch (error) {
    errors.push(error.message);
  }
  const data = read(fore.querySelector('fx-instance'));
  host.remove();
  return { data, errors };
}

function inModel({ definition, attrs }, read) {
  const model = createModel(definition, {});
  const changes = model.insert(specOf(attrs));
  return { data: read(model.getInstance('default')), errors: changes.errors.map(e => e.message) };
}

const readXml = instance => describeXml(instance.getInstanceData().documentElement);
const readJson = instance => JSON.stringify(instance.getInstanceData());

const XML_CASES = [
  ['default: after the last, emptied', 'ref="item"'],
  ['at before', 'ref="item" at="2" position="before"'],
  ['at after', 'ref="item" at="2" position="after"'],
  ['at after the last', 'ref="item" at="3" position="after"'],
  ['at beyond the last is the last', 'ref="item" at="5" position="after"'],
  ['at 0 is the first', 'ref="item" at="0" position="before"'],
  ['at as expression', 'ref="item" at="count(item) - 1" position="before"'],
  ['origin keeps values', 'ref="item" origin="item[1]"'],
  ['keep-values', 'ref="item" keep-values'],
  ['origin of another place', 'ref="item" origin="group/entry"'],
  ['nothing selected, context and origin', 'ref="nope" context="." origin="item[1]"'],
  ['nothing selected, origin', 'ref="nope" origin="item[1]"'],
  ['nothing selected, no origin', 'ref="nope"'],
  ['nothing selected, multi-step, origin', 'ref="group/missing" origin="item[1]"'],
  ['origin selects nothing', 'ref="item" origin="nope"'],
  ['context with ref and at', 'context="." ref="item" at="1" position="after"'],
  ['context with ref, before', 'context="group" ref="item" at="3" position="before"'],
];

describe('insert: the model does what a page does', () => {
  XML_CASES.forEach(([name, attrs]) => {
    it(`XML: ${name}`, async () => {
      const page = await onPage(
        { instance: `<fx-instance type="html">${XML}</fx-instance>`, attrs },
        readXml,
      );
      const doc = new DOMParser().parseFromString(XML, 'application/xml');
      const model = inModel({ definition: { instances: { default: { xml: doc } } }, attrs }, readXml);
      expect(model).toEqual(page);
    });
  });

  it('XML: readonly data is refused with the same message', async () => {
    const attrs = 'ref="item"';
    const bind = { ref: '/*', readonly: 'true()' };
    const page = await onPage(
      {
        instance: `<fx-instance type="html">${XML}</fx-instance>`,
        binds: `<fx-bind ref="${bind.ref}" readonly="${bind.readonly}"></fx-bind>`,
        attrs,
      },
      readXml,
    );
    const doc = new DOMParser().parseFromString(XML, 'application/xml');
    const model = inModel(
      { definition: { instances: { default: { xml: doc } }, binds: [bind] }, attrs },
      readXml,
    );
    expect(model).toEqual(page);
    expect(page.errors.length).toBe(1);
  });

  const JSON_CASES = [
    ['default: after the last, emptied', 'ref="?rows"'],
    ['at before', 'ref="?rows" at="2" position="before"'],
    ['at after', 'ref="?rows" at="2" position="after"'],
    ['at beyond the last', 'ref="?rows" at="9" position="after"'],
    ['first', 'ref="?rows" position="first"'],
    ['last', 'ref="?rows" position="last"'],
    ['next to a member', 'ref="?rows?2" position="before"'],
    ['literal origin', 'ref="?rows" origin=\'{"n": 9}\''],
    ['keep-values', 'ref="?rows" keep-values'],
    ['not an array', 'ref="?other"'],
  ];
  JSON_CASES.forEach(([name, attrs]) => {
    it(`JSON: ${name}`, async () => {
      const page = await onPage(
        { instance: `<fx-instance type="json">${JSON.stringify(JSON_DATA)}</fx-instance>`, attrs },
        readJson,
      );
      const model = inModel(
        {
          definition: { instances: { default: { json: structuredClone(JSON_DATA), type: 'json' } } },
          attrs,
        },
        readJson,
      );
      expect(model).toEqual(page);
    });
  });
});
