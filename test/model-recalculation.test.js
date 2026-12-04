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

// How fx-model still differs from a full recalculation, see doc/model-semantics.md. Pinned until
// decided: changing it changes what existing forms show.
describe('recalculation on the page, known differences', () => {
  it('keeps a value written to a calculated node until what it reads changes', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data><a>1</a><c></c></data
          ></fx-instance>
          <fx-bind ref="a"></fx-bind>
          <fx-bind ref="c" calculate="../a"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const c = itemAt(model, '$default/c[1]');
    await write(model, c, 'typed');
    expect(c.value).to.equal('typed');
  });

  it('does not select anew when a selected node stops matching the ref', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"
            ><data><a>1</a></data></fx-instance
          >
          <fx-bind ref="a[. > 0]" required="true()"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const [a] = model.modelItems;
    a.value = '0';
    model.addChanged(a);
    expect(model.refPredicateNeedsRebuild()).to.equal(false);
  });
});
