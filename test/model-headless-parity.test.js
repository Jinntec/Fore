// The model without a page and fx-model have to compute the same: same data, same binds, same writes.
import { fixtureSync, html, oneEvent } from '@open-wc/testing';
import { expect } from 'vitest';
import '../index.js';
import { createModel } from '../src/model/create-model.js';

// inline instance markup goes through the HTML parser: no self-closing elements
const DATA =
  '<data><qty>2</qty><price>5</price><total></total><note></note><mode>a</mode><pick></pick>' +
  '<item><n>1</n></item><item><n>-1</n></item></data>';

const BINDS = [
  { ref: 'qty', constraint: '. > 0', required: 'true()' },
  { ref: 'total', calculate: '../qty * ../price' },
  { ref: 'note', relevant: '../total > 20', required: '../qty > 5' },
  { ref: 'pick', calculate: "if (../mode = 'a') then string(../qty) else string(../price)" },
  { ref: 'item', readonly: '../qty > 5', binds: [{ ref: 'n', constraint: '. > 0' }] },
];

const WRITES = [
  ['qty', '6'],
  ['price', '7'],
  ['mode', 'b'],
  ['price', '9'],
  ['qty', ''],
  ['item[2]/n', '3'],
  ['qty', '1'],
];

const states = model =>
  model.modelItems
    .map(item => ({
      path: item.path,
      value: item.value,
      relevant: item.relevant,
      readonly: item.readonly,
      required: item.required,
      valid: item.constraint,
    }))
    .sort((a, b) => a.path.localeCompare(b.path));

const attributes = bind =>
  ['ref', 'calculate', 'readonly', 'required', 'relevant', 'constraint']
    .filter(name => bind[name])
    .map(name => `${name}="${bind[name].replaceAll('"', '&quot;')}"`)
    .join(' ');

const markup = binds =>
  binds.map(b => `<fx-bind ${attributes(b)}>${markup(b.binds ?? [])}</fx-bind>`).join('');

describe('model without a page', () => {
  it('computes what fx-model computes', async () => {
    const host = await fixtureSync(html`<div></div>`);
    host.innerHTML = `<fx-fore><fx-model><fx-instance type="html">${DATA}</fx-instance>${markup(
      BINDS,
    )}</fx-model></fx-fore>`;
    const fore = host.querySelector('fx-fore');
    await oneEvent(fore, 'ready');
    const onPage = fore.getModel();

    // the same data in a plain XML document
    const data = new DOMParser().parseFromString(DATA, 'application/xml');
    const headless = createModel(
      { instances: { default: { xml: data } }, binds: BINDS },
      { xmlDom: { createDocument: () => document.implementation.createDocument(null, 'xml') } },
    );

    const compare = step => {
      // fx-model creates items only for what binds or controls name
      const expected = states(onPage);
      expect(expected.length, step).to.be.at.least(8);
      const actual = states(headless).filter(s => expected.some(e => e.path === s.path));
      expect(actual, step).to.deep.equal(expected);
      expect(headless.validate().valid, step).to.equal(onPage.revalidate());
    };
    compare('initially');

    for (const [ref, value] of WRITES) {
      headless.setValue(ref, value);
      const target = ref.split('/').reduce((node, step) => {
        const [, name, position = '1'] = step.match(/^(\w+)(?:\[(\d+)\])?$/);
        return [...node.children].filter(c => c.localName === name)[position - 1];
      }, onPage.getDefaultContext());
      const item =
        onPage.getModelItem(target) ?? onPage.adoptNode({ target, instanceId: 'default', ref });
      item.value = value;
      onPage.addChanged(item);
      await onPage.recalculate();
      onPage.revalidate();
      compare(`after ${ref} = '${value}'`);
    }
  });
});
