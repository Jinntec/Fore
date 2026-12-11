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
          <fx-instance type="html"
            ><data
              ><item><n></n></item></data
          ></fx-instance>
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
        <fx-model
          ><fx-instance type="html"
            ><data><a>1</a></data></fx-instance
          ></fx-model
        >
        <fx-control ref="a"></fx-control>
      </fx-fore>
    `);
    const [a] = model.modelItems;
    model.updateModel();
    expect(model.modelItems).to.deep.equal([a]);
  });
});

describe('actions which change the structure', () => {
  const settle = () => new Promise(resolve => setTimeout(resolve, 100));

  async function formOf(markup) {
    const el = await fixtureSync(markup);
    await oneEvent(el, 'ready');
    return el;
  }
  const click = async (el, id) => {
    el.querySelector(`#${id}`).click();
    await settle();
  };

  it('give new rows the facets of their binds, and compute them', async () => {
    const el = await formOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data
              ><item><n>1</n><twice></twice></item></data
          ></fx-instance>
          <fx-bind ref="item/n" required="true()"></fx-bind>
          <fx-bind ref="item/twice" calculate="number(../n) * 2"></fx-bind>
        </fx-model>
        <fx-repeat ref="item">
          <template><fx-control ref="n"></fx-control><fx-output ref="twice"></fx-output></template>
        </fx-repeat>
        <fx-trigger>
          <button id="first">add first</button>
          <fx-insert ref="item" at="1" position="before" keep-values></fx-insert>
          <fx-setvalue ref="item[1]/n" value="'21'"></fx-setvalue>
        </fx-trigger>
      </fx-fore>
    `);
    await click(el, 'first');

    const model = el.getModel();
    expect(model.getModelItem('$default/item[1]/n[1]').required).to.equal(true);
    expect(model.getModelItem('$default/item[1]/twice[1]').value).to.equal('42');
    expect(model.getModelItem('$default/item[2]/twice[1]').value).to.equal('2');
    const rows = Array.from(el.querySelectorAll('fx-repeatitem'));
    expect(rows.map(row => row.querySelector('fx-output').value)).to.deep.equal(['42', '2']);
    expect(rows.map(row => row.querySelector('fx-control').hasAttribute('required'))).to.deep.equal(
      [true, true],
    );
    // every control shows the item of its own row
    rows.forEach(row => {
      const control = row.querySelector('fx-control');
      expect(control.modelItem).to.equal(model.getModelItem(control.nodeset));
    });
  });

  it('keep every control on its node after a delete', async () => {
    const el = await formOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data
              ><item><n>1</n></item
              ><item><n>2</n></item></data
            ></fx-instance
          >
          <fx-bind ref="item/n" readonly=". = '2'"></fx-bind>
        </fx-model>
        <fx-repeat ref="item"
          ><template><fx-control ref="n"></fx-control></template
        ></fx-repeat>
        <fx-trigger
          ><button id="del">delete</button><fx-delete ref="item[1]"></fx-delete
        ></fx-trigger>
      </fx-fore>
    `);
    await click(el, 'del');

    const model = el.getModel();
    expect(model.modelItems.map(item => item.path).sort()).to.deep.equal([
      '$default/item[1]',
      '$default/item[1]/n[1]',
    ]);
    const control = el.querySelector('fx-control');
    expect(control.value).to.equal('2');
    expect(control.hasAttribute('readonly')).to.equal(true);
  });

  it('apply binds to an attribute which was added', async () => {
    const el = await formOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data><a></a></data
          ></fx-instance>
          <fx-bind ref="a/@state" required="true()"></fx-bind>
        </fx-model>
        <fx-trigger>
          <button id="set">set</button>
          <fx-setattribute ref="a" name="state" value="'new'"></fx-setattribute>
        </fx-trigger>
      </fx-fore>
    `);
    await click(el, 'set');
    expect(el.getModel().getModelItem('$default/a[1]/@state').required).to.equal(true);
  });
});
