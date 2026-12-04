/** a rebuild keeps the model item of a node, wherever the node moved to */
import { fixtureSync, html, oneEvent } from '@open-wc/testing';
import { expect } from 'vitest';

import '../index.js';

async function modelOf(markup) {
  const el = await fixtureSync(markup);
  await oneEvent(el, 'ready');
  return el.getModel();
}

describe('rebuild', () => {
  it('keeps the item of a node which moved, and writes `initial` once per node', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"><data><item><n></n></item></data></fx-instance>
          <fx-bind ref="item/n" initial="'new'"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const data = model.getDefaultContext();
    const [first] = model.modelItems;
    first.value = 'typed';

    const added = data.firstElementChild.cloneNode(true);
    added.firstElementChild.textContent = '';
    data.insertBefore(added, data.firstElementChild);
    model.updateModel();

    expect(model.getModelItem(first.node)).to.equal(first);
    expect(first.path).to.equal('$default/item[2]/n[1]');
    expect(first.value).to.equal('typed');
    expect(model.getModelItem('$default/item[1]/n[1]').value).to.equal('new');
  });

  it('keeps lazily created items of a model without binds', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model><fx-instance type="html"><data><a>1</a></data></fx-instance></fx-model>
        <fx-control ref="a"></fx-control>
      </fx-fore>
    `);
    const [a] = model.modelItems;
    model.updateModel();
    expect(model.modelItems).to.deep.equal([a]);
  });
});
