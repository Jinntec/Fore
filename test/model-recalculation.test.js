// Found by the property tests of the model (test-node/model-properties.test.js): after a change,
// fx-model has to end up where a full recalculation would.
import { fixtureSync, html, oneEvent } from '@open-wc/testing';
import { expect } from 'vitest';
import '../index.js';

async function modelOf(markup) {
  const el = await fixtureSync(markup);
  await oneEvent(el, 'ready');
  return el.getModel();
}

const itemAt = (model, path) => model.modelItems.find(item => item.path === path);

async function write(model, item, value) {
  item.value = value;
  model.addChanged(item);
  await model.recalculate();
  model.revalidate();
}

describe('recalculation after a change', () => {
  it('follows a facet reading its own, empty node', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data><a></a><b>x</b></data></fx-instance
          >
          <fx-bind ref="a" relevant=". != ../b"></fx-bind>
          <fx-bind ref="b"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const a = itemAt(model, '$default/a[1]');
    expect(a.relevant).to.equal(true);
    await write(model, a, 'x');
    expect(a.relevant).to.equal(false);
  });

  it('follows what an expression reads once it no longer fails', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data><a></a><b>1</b><c></c></data
          ></fx-instance>
          <fx-bind ref="a"></fx-bind>
          <fx-bind ref="b"></fx-bind>
          <fx-bind ref="c" calculate="concat(xs:integer(../a), ../b)"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const [a, b, c] = ['a', 'b', 'c'].map(name => itemAt(model, `$default/${name}[1]`));
    await write(model, a, '2');
    expect(c.value).to.equal('21');
    await write(model, b, '3');
    expect(c.value).to.equal('23');
  });

  it('follows plain paths and the context item on JSON instances', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="json">{"a": 1, "b": 0, "copy": 0}</fx-instance>
          <fx-bind ref="?a" relevant=". > 0"></fx-bind>
          <fx-bind ref="?copy" calculate="../b"></fx-bind>
          <fx-bind ref="?b"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const [a, b, copy] = ['a', 'b', 'copy'].map(name => itemAt(model, `$default/${name}`));
    await write(model, b, 7);
    expect(copy.value).to.equal(7);
    await write(model, a, -1);
    expect(a.relevant).to.equal(false);
  });

  it('takes several constraints on one node which read nothing or each other', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data><i>1</i><i>2</i></data></fx-instance
          >
          <fx-bind ref="i" constraint="true()"></fx-bind>
          <fx-bind ref="i" constraint="count(../i) = 2"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    expect(model.modelItems).to.have.length(2);
    expect(model.revalidate()).to.equal(true);
  });

  it('shows the alerts of all binds again once their constraints hold', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data><a>ab</a></data></fx-instance
          >
          <fx-bind ref="a" constraint="string-length(.) > 1" alert="short"></fx-bind>
          <fx-bind ref="a" constraint="string-length(.) &lt; 4" alert="long"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const [a] = model.modelItems;
    await write(model, a, 'a');
    expect(a.alerts).to.deep.equal(['short']);
    await write(model, a, 'abc');
    expect(a.alerts).to.deep.equal(['short', 'long']);
  });
});

describe('binds whose selection depends on values', () => {
  it('let go of a selected node which stops matching, and take it again', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data><a>1</a></data></fx-instance
          >
          <fx-bind ref="a[. > 0]" required="true()" readonly="false()"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const [a] = model.modelItems;
    await write(model, a, '0');
    // the same item: controls hold on to it
    expect(model.modelItems).to.deep.equal([a]);
    expect(a.required).to.equal(false);

    await write(model, a, '2');
    expect(itemAt(model, '$default/a[1]')).to.equal(a);
    expect(a.required).to.equal(true);
  });

  it('follow calculated values', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data><n>1</n><big></big><flag></flag></data
          ></fx-instance>
          <fx-bind ref="n"></fx-bind>
          <fx-bind ref="big" calculate="../n > 5"></fx-bind>
          <fx-bind ref="flag[../big = 'true']" required="true()"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    await write(model, itemAt(model, '$default/n[1]'), '9');
    expect(itemAt(model, '$default/flag[1]').required).to.equal(true);
    await write(model, itemAt(model, '$default/n[1]'), '2');
    expect(itemAt(model, '$default/flag[1]').required).to.equal(false);
  });

  it('follow values on JSON instances', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="json">{"rows": [{"n": 1}, {"n": 7}]}</fx-instance>
          <fx-bind ref="?rows?*[?n > 5]" required="true()"></fx-bind>
          <fx-bind ref="?rows?*?n"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const first = itemAt(model, '$default/rows[1]/n');
    expect(itemAt(model, '$default/rows[1]')).to.equal(undefined);
    await write(model, first, 8);
    expect(itemAt(model, '$default/rows[1]').required).to.equal(true);
    await write(model, first, 0);
    expect(itemAt(model, '$default/rows[1]').required).to.equal(false);
  });

  it('refresh the controls when an action changes what is selected', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data><a>1</a></data></fx-instance
          >
          <fx-bind ref="a[. > 0]" required="true()"></fx-bind>
        </fx-model>
        <fx-control ref="a"></fx-control>
        <fx-trigger><button>go</button><fx-setvalue ref="a" value="'0'"></fx-setvalue></fx-trigger>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
    const control = el.querySelector('fx-control');
    expect(control.hasAttribute('required')).to.equal(true);
    await el.querySelector('fx-trigger').performActions();
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(control.hasAttribute('required')).to.equal(false);
  });

  it('computes in dependency order after several writes', async () => {
    // `locked` reads `sum`, which reads `y`; `b` is written first, `y` second
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data><a>1</a><b>2</b><y>1</y><sum></sum></data
          ></fx-instance>
          <fx-bind ref="sum" calculate="../y + 1"></fx-bind>
          <fx-bind ref="a" readonly="../sum > 5 or ../b = 'x'"></fx-bind>
          <fx-bind ref="b"></fx-bind>
          <fx-bind ref="y"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const a = itemAt(model, '$default/a[1]');
    expect(a.readonly).to.equal(false);
    [
      ['$default/b[1]', 'y'],
      ['$default/y[1]', '9'],
    ].forEach(([path, value]) => {
      const item = itemAt(model, path);
      item.value = value;
      model.addChanged(item);
    });
    await model.recalculate();
    expect(itemAt(model, '$default/sum[1]').value).to.equal('10');
    expect(a.readonly).to.equal(true);
  });
});

describe('the update cycle the debugger shows', () => {
  const form = html`
    <fx-fore>
      <fx-model>
        <fx-instance type="html"
          ><data><qty>2</qty><total></total></data
        ></fx-instance>
        <fx-bind ref="total" calculate="../qty * 10"></fx-bind>
      </fx-model>
      <fx-trigger>
        <button></button>
        <fx-setvalue ref="qty">7</fx-setvalue>
      </fx-trigger>
    </fx-fore>
  `;

  it('is noted for updateModel() and for the cycle of an action', async () => {
    const el = await fixtureSync(form);
    await oneEvent(el, 'ready');
    const model = el.getModel();
    model.updateModel();
    const first = model.debugInfo.lastCycle;
    expect(first.computes).to.be.greaterThan(0);
    expect(first.revalidateMs).to.be.a('number');
    expect(first.rebuildMs).to.be.greaterThan(0);

    // an action runs recalculate and revalidate, but no updateModel()
    const updates = model.debugInfo.updateModelCount;
    const done = oneEvent(el, 'refresh-done');
    await el.querySelector('fx-trigger').performActions();
    await done;
    expect(model.debugInfo.updateModelCount).to.equal(updates);
    const second = model.debugInfo.lastCycle;
    expect(second).to.not.equal(first);
    expect(second.timestamp).to.be.greaterThan(first.timestamp);
    expect(second.computes).to.be.greaterThan(0);
    expect(second.revalidateMs).to.be.a('number');
    expect(second.totalMs).to.be.at.least(second.recalculateMs);
    expect(second.modelItemCount).to.equal(model.modelItems.length);
  });

  it('does not count the validation of a part of the data', async () => {
    const el = await fixtureSync(form);
    await oneEvent(el, 'ready');
    const model = el.getModel();
    model.updateModel();
    const before = { ...model.debugInfo.lastCycle };
    model.revalidate(model.getDefaultContext());
    expect(model.debugInfo.lastCycle).to.deep.equal(before);
  });
});
