// `fx-delete` on a page and `delete` in the model without a page do the same, and say the same.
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

const XML_CASES = [
  ['all items', 'ref="item"'],
  ['one item', 'ref="item[2]"'],
  ['by predicate', 'ref="item[@x > 1]"'],
  ['nothing selected', 'ref="nope"'],
  ['attribute', 'ref="item[1]/@x"'],
  ['nested', 'ref="group/entry"'],
  ['the group', 'ref="group"'],
  ['the root element stays', 'ref="/*"'],
  ['the context stays (root)', 'ref="."'],
];
const JSON_CASES = [
  ['one member', 'ref="?rows?2"'],
  ['all members', 'ref="?rows?*"'],
  ['a member property', 'ref="?rows?1?n"'],
  ['a property of the root', 'ref="?other"'],
  ['nothing selected', 'ref="?missing"'],
];

const run = async (kind, attrs, bindsXml = '', binds = []) => {
  const action = { type: 'delete', ...attributesOf(attrs) };
  const xml = kind === 'xml';
  const page = await onPage(
    {
      instance: xml ? xmlInstance() : jsonInstance(),
      binds: bindsXml,
      action: `<fx-delete ${attrs}></fx-delete>`,
    },
    xml ? readXml : readJson,
  );
  const model = inModel(
    { definition: xml ? xmlDefinition(binds) : jsonDefinition(binds), action },
    xml ? readXml : readJson,
  );
  return { page, model };
};

describe('delete: the model does what a page does', () => {
  XML_CASES.forEach(([name, attrs]) => {
    it(`XML: ${name}`, async () => {
      const { page, model } = await run('xml', attrs);
      expect(model).toEqual(page);
    });
  });

  it('XML: readonly nodes stay and are reported in the same words', async () => {
    const { page, model } = await run(
      'xml',
      'ref="item"',
      '<fx-bind ref="item[@x = 2]" readonly="true()"></fx-bind>',
      [{ ref: 'item[@x = 2]', readonly: 'true()' }],
    );
    expect(model).toEqual(page);
    expect(page.errors).toEqual(["'item' is readonly and cannot be deleted"]);
  });

  JSON_CASES.forEach(([name, attrs]) => {
    it(`JSON: ${name}`, async () => {
      const { page, model } = await run('json', attrs);
      expect(model).toEqual(page);
    });
  });

  it('JSON: readonly members stay and are reported in the same words', async () => {
    const { page, model } = await run(
      'json',
      'ref="?rows?*"',
      '<fx-bind ref="?rows?2" readonly="true()"></fx-bind>',
      [{ ref: '?rows?2', readonly: 'true()' }],
    );
    expect(model).toEqual(page);
    expect(page.errors.length).toBe(1);
  });
});
