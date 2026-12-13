// `fx-toggleboolean` and `fx-setattribute` on a page and in the model without a page do the same,
// and say the same.
import { expect } from 'vitest';
import {
  inModel,
  jsonDefinition,
  jsonInstance,
  onPage,
  readJson,
  readXml,
  xmlDefinition,
  xmlInstance,
  attributesOf,
} from './parity-helpers.js';

const both = async (tag, type, attrs, { json = false, bindsXml = '', binds = [] } = {}) => {
  const read = json ? readJson : readXml;
  const page = await onPage(
    {
      instance: json ? jsonInstance() : xmlInstance(),
      binds: bindsXml,
      action: `<${tag} ${attrs}></${tag}>`,
    },
    read,
  );
  const model = inModel(
    {
      definition: json ? jsonDefinition(binds) : xmlDefinition(binds),
      action: { type, ...attributesOf(attrs) },
    },
    read,
  );
  return { page, model };
};

describe('toggleboolean: the model does what a page does', () => {
  [
    ['false to true', 'ref="item[1]"'],
    ['true to false', 'ref="item[1]" '],
    ['an attribute', 'ref="item[1]/@x"'],
    ['nothing selected', 'ref="nope"'],
  ].forEach(([name, attrs]) => {
    it(`XML: ${name}`, async () => {
      const { page, model } = await both('fx-toggleboolean', 'toggleboolean', attrs);
      expect(model).toEqual(page);
    });
  });

  it('XML: readonly data is refused in the same words', async () => {
    const { page, model } = await both('fx-toggleboolean', 'toggleboolean', 'ref="item[1]"', {
      bindsXml: '<fx-bind ref="item[1]" readonly="true()"></fx-bind>',
      binds: [{ ref: 'item[1]', readonly: 'true()' }],
    });
    expect(model).toEqual(page);
    expect(page.errors.length).toBe(1);
  });
});

describe('setattribute: the model does what a page does', () => {
  [
    ['a new attribute', 'ref="item[1]" name="y" value="\'v\'"'],
    ['an existing attribute', 'ref="item[1]" name="x" value="\'v\'"'],
    ['from an expression', 'ref="item[1]" name="y" value="../item[2]/@x"'],
    ['from a node', 'ref="item[1]" name="y" value="../group/entry"'],
    ['a number', 'ref="item[1]" name="y" value="1 + 2"'],
    ['no value', 'ref="item[1]" name="y"'],
    ['a computed name', 'ref="item[1]" name="n{../item[2]/@x}" value="\'v\'"'],
    ['an empty name', 'ref="item[1]" name="{../nope}" value="\'v\'"'],
    ['an attribute is no element', 'ref="item[1]/@x" name="y" value="\'v\'"'],
    ['nothing selected', 'ref="nope" name="y" value="\'v\'"'],
  ].forEach(([name, attrs]) => {
    it(`XML: ${name}`, async () => {
      const { page, model } = await both('fx-setattribute', 'setattribute', attrs);
      expect(model).toEqual(page);
    });
  });

  [
    ['an existing attribute', 'ref="item[1]" name="x" value="\'v\'"', 'item[1]/@x'],
    ['a new attribute', 'ref="item[1]" name="y" value="\'v\'"', 'item[1]'],
  ].forEach(([name, attrs, readonlyRef]) => {
    it(`XML: readonly data is refused in the same words, ${name}`, async () => {
      const { page, model } = await both('fx-setattribute', 'setattribute', attrs, {
        bindsXml: `<fx-bind ref="${readonlyRef}" readonly="true()"></fx-bind>`,
        binds: [{ ref: readonlyRef, readonly: 'true()' }],
      });
      expect(model).toEqual(page);
      expect(page.errors.length).toBe(1);
    });
  });
});
