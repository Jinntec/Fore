import { fixture, html, oneEvent } from '@open-wc/testing';
import '../../index.js';

it('real Fore reports errors while it only reads the references of an expression', async () => {
  const errors = [];
  const listener = e => errors.push(e.detail?.message);
  document.addEventListener('error', listener, true);
  const el = await fixture(html`
    <fx-fore>
      <fx-model>
        <fx-instance type="html">
          <data><total></total><note></note></data>
        </fx-instance>
        <fx-bind ref="note" relevant="../total > 20"></fx-bind>
      </fx-model>
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  document.removeEventListener('error', listener, true);
  // current behaviour, to be fixed: the value of `total` is empty while references are collected
  expect(errors.length).to.equal(2);
  expect(errors[0]).to.contain('FORG0001');
});
