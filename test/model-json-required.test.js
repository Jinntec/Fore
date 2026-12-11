import { fixtureSync, html, oneEvent } from '@open-wc/testing';
import { expect } from 'vitest';
import '../index.js';

describe('required on JSON instances', () => {
  it('is computed and validated', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="json">{"name": "", "count": 0}</fx-instance>
          <fx-bind ref="?name" required="true()"></fx-bind>
          <fx-bind ref="?count" required="true()"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    // this used to end with a TypeError in revalidate(), before the form was ready
    await oneEvent(el, 'ready');

    const model = el.getModel();
    const [name, count] = model.modelItems;
    expect(name.required).to.equal(true);
    expect(count.required).to.equal(true);
    expect(model.revalidate()).to.equal(false);

    name.value = 'x';
    // 0 is a value
    expect(model.revalidate()).to.equal(true);
  });
});
