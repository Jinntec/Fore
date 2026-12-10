// `fx-setvalue` on a page and `setvalue` in the model without a page do the same, and say the same.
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
  ['a literal', 'ref="item[1]" value="\'z\'"'],
  ['an expression', 'ref="item[2]" value="../group/entry"'],
  ['a number', 'ref="item[1]" value="1 + 2"'],
  ['a node', 'ref="item[1]" value="../item[3]"'],
  ['the text of the action', 'ref="item[1]" text="from text"'],
  ['nothing: empties', 'ref="item[1]"'],
  ['an attribute', 'ref="item[1]/@x" value="\'9\'"'],
  ['an attribute as value', 'ref="item[1]" value="../item[3]/@x"'],
  ['the same value', 'ref="item[1]" value="\'a\'"'],
  ['an element with children', 'ref="group" value="\'t\'"'],
  ['several nodes: the first', 'ref="item" value="\'z\'"'],
  ['nothing selected', 'ref="nope" value="\'z\'"'],
];
const JSON_CASES = [
  ['a string', 'ref="?other" value="\'y\'"'],
  ['a number keeps its type', 'ref="?rows?1?n" value="5"'],
  ['empties', 'ref="?other"'],
  ['a member', 'ref="?rows?2?n" value="instance(\'default\')?rows?3?n"'],
  ['nothing selected', 'ref="?missing" value="\'y\'"'],
];

const run = async (kind, attrs, bindsXml = '', binds = []) => {
  const { text, ...rest } = attributesOf(attrs);
  const action = { type: 'setvalue', ...rest, ...(text !== undefined ? { text } : {}) };
  const xml = kind === 'xml';
  const markup = attrs.replace(/ ?text="[^"]*"/, '');
  const page = await onPage(
    {
      instance: xml ? xmlInstance() : jsonInstance(),
      binds: bindsXml,
      action: `<fx-setvalue ${markup}>${text ?? ''}</fx-setvalue>`,
    },
    xml ? readXml : readJson,
  );
  const model = inModel(
    { definition: xml ? xmlDefinition(binds) : jsonDefinition(binds), action },
    xml ? readXml : readJson,
  );
  return { page, model };
};

describe('setvalue: the model does what a page does', () => {
  XML_CASES.forEach(([name, attrs]) => {
    it(`XML: ${name}`, async () => {
      const { page, model } = await run('xml', attrs);
      expect(model).toEqual(page);
    });
  });

  it('XML: readonly data is refused in the same words', async () => {
    const { page, model } = await run(
      'xml',
      'ref="item[1]" value="\'z\'"',
      '<fx-bind ref="item[1]" readonly="true()"></fx-bind>',
      [{ ref: 'item[1]', readonly: 'true()' }],
    );
    expect(model).toEqual(page);
    expect(page.errors).toEqual(["'item[1]' is readonly and cannot be written to"]);
  });

  it('XML: data readonly through an ancestor is refused in the same words', async () => {
    const { page, model } = await run(
      'xml',
      'ref="group/entry" value="\'z\'"',
      '<fx-bind ref="group" readonly="true()"></fx-bind>',
      [{ ref: 'group', readonly: 'true()' }],
    );
    expect(model).toEqual(page);
    expect(page.errors.length).toBe(1);
  });

  JSON_CASES.forEach(([name, attrs]) => {
    it(`JSON: ${name}`, async () => {
      const { page, model } = await run('json', attrs);
      expect(model).toEqual(page);
    });
  });

  it('JSON: readonly data is refused in the same words', async () => {
    const { page, model } = await run(
      'json',
      'ref="?other" value="\'y\'"',
      '<fx-bind ref="?other" readonly="true()"></fx-bind>',
      [{ ref: '?other', readonly: 'true()' }],
    );
    expect(model).toEqual(page);
    expect(page.errors).toEqual(["'?other' is readonly and cannot be written to"]);
  });
});
