import { fixture, html, oneEvent } from '@open-wc/testing';
import '../../index.js';

it('computes the same states as the Node spike', async () => {
  const el = await fixture(html`
    <fx-fore>
      <fx-model>
        <fx-instance type="html">
          <data><qty>2</qty><price>5</price><total></total><note></note></data>
        </fx-instance>
        <fx-bind ref="qty" constraint=". > 0" required="true()"></fx-bind>
        <fx-bind ref="total" calculate="../qty * ../price"></fx-bind>
        <fx-bind ref="note" relevant="../total > 20"></fx-bind>
      </fx-model>
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  const model = el.getModel();
  const state = () =>
    model.modelItems
      .filter(mi => ['qty', 'total', 'note'].includes(mi.node.localName))
      .map(mi => [mi.node.localName, mi.value, mi.relevant])
      .sort();

  expect(state()).to.deep.equal([
    ['note', '', false],
    ['qty', '2', true],
    ['total', '10', true],
  ]);
  const qty = model.modelItems.find(mi => mi.node.localName === 'qty');
  qty.value = '6';
  model.changed.push(qty);
  await model.recalculate();
  model.revalidate();
  expect(state()).to.deep.equal([
    ['note', '', true],
    ['qty', '6', true],
    ['total', '30', true],
  ]);
});
