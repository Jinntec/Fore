// `fx-insertchild` (creating an element by name) on a page and `insertchild` in the model without a
// page do the same, and say the same. `fx-append` builds its node from the markup of a repeat, which
// a model has not got: it is page only.
import { expect } from 'vitest';
import { attributesOf, inModel, onPage, readXml, xmlDefinition, xmlInstance } from './parity-helpers.js';

const CASES = [
  ['last by default', 'parent="group" child="added"'],
  ['first', 'parent="group" child="added" position="first"'],
  ['last', 'parent="group" child="added" position="last"'],
  ['into the root element', 'parent="." child="added"'],
  ['a computed name', 'parent="group" child="n{../item[2]/@x}"'],
  ['a name with a dot and dash', 'parent="group" child="a.b-c"'],
  ['an invalid name', 'parent="group" child="1bad"'],
  ['a name with a blank', 'parent="group" child="a b"'],
  ['an empty computed name', 'parent="group" child="{../nope}"'],
  ['parent is an attribute', 'parent="item[1]/@x" child="added"'],
  ['parent selects nothing', 'parent="nope" child="added"'],
];

const both = async (attrs, { bindsXml = '', binds = [] } = {}) => {
  const page = await onPage(
    {
      instance: xmlInstance(),
      binds: bindsXml,
      action: `<fx-insertchild ${attrs}></fx-insertchild>`,
    },
    readXml,
  );
  const model = inModel(
    { definition: xmlDefinition(binds), action: { type: 'insertchild', ...attributesOf(attrs) } },
    readXml,
  );
  return { page, model };
};

describe('insertchild: the model does what a page does', () => {
  CASES.forEach(([name, attrs]) => {
    it(`XML: ${name}`, async () => {
      const { page, model } = await both(attrs);
      expect(model).toEqual(page);
    });
  });

  it('XML: readonly data is refused in the same words', async () => {
    const { page, model } = await both('parent="group" child="added"', {
      bindsXml: '<fx-bind ref="group" readonly="true()"></fx-bind>',
      binds: [{ ref: 'group', readonly: 'true()' }],
    });
    expect(model).toEqual(page);
    expect(page.errors).toEqual(["'group' is readonly and cannot be inserted into"]);
  });
});
