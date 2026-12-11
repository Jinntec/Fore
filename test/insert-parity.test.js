// A page and the model without a page must do the same with the same insert: same data, same errors.
// A second layer of validation reads the page on a server, takes its model and runs the actions:
// what that does must never differ from what the page did. Every case runs `fx-insert` on a page
// and `insert()` of the model with the same attributes, and compares data and error messages.
import { expect } from 'vitest';
import {
  attributesOf,
  inModel,
  jsonDefinition,
  jsonInstance,
  onPage,
  readJson,
  readXml,
  xmlDefinition,
  xmlInstance,
} from './parity-helpers.js';

/** the attributes of the `fx-insert` as the action definition the model runs */
function actionOf(attrs) {
  const { 'keep-values': keep, ...rest } = attributesOf(attrs);
  return { type: 'insert', ...rest, ...(keep !== undefined ? { keepValues: true } : {}) };
}

const runBoth = async (kind, attrs, bindsXml = '', binds = []) => {
  const xml = kind === 'xml';
  const read = xml ? readXml : readJson;
  const page = await onPage(
    {
      instance: xml ? xmlInstance() : jsonInstance(),
      binds: bindsXml,
      action: `<fx-insert ${attrs}></fx-insert>`,
    },
    read,
  );
  const model = inModel(
    { definition: xml ? xmlDefinition(binds) : jsonDefinition(binds), action: actionOf(attrs) },
    read,
  );
  return { page, model };
};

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
      const { page, model } = await runBoth('xml', attrs);
      expect(model).toEqual(page);
    });
  });

  it('XML: readonly data is refused with the same message', async () => {
    const { page, model } = await runBoth(
      'xml',
      'ref="item"',
      '<fx-bind ref="/*" readonly="true()"></fx-bind>',
      [{ ref: '/*', readonly: 'true()' }],
    );
    expect(model).toEqual(page);
    expect(page.errors).toEqual(["'item' is readonly and cannot be inserted into"]);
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
      const { page, model } = await runBoth('json', attrs);
      expect(model).toEqual(page);
    });
  });
});
