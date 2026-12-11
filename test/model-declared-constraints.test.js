// Constraints that are written down have to be checked, wherever they are written.
import { fixtureSync, html, oneEvent } from '@open-wc/testing';
import { expect } from 'vitest';
import '../index.js';

async function modelOf(markup) {
  const el = await fixtureSync(markup);
  await oneEvent(el, 'ready');
  return el.getModel();
}

describe('constraint on a JSON instance', () => {
  it('is validated', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="json">{"name": "", "count": 0}</fx-instance>
          <fx-bind ref="?name" constraint="string-length(.) > 0" alert="name missing"></fx-bind>
          <fx-bind ref="?count" constraint=". >= 0"></fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const [name, count] = model.modelItems;

    expect(model.revalidate()).to.equal(false);
    expect(name.constraint).to.equal(false);
    expect(name.alerts).to.deep.equal(['name missing']);
    expect(count.constraint).to.equal(true);

    name.value = 'x';
    expect(model.revalidate()).to.equal(true);
    count.value = -1;
    expect(model.revalidate()).to.equal(false);
    expect(count.constraint).to.equal(false);
  });
});

describe('facets of an inner fx-bind without ref', () => {
  it('adds its constraint to the outer bind', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"><data><a>x</a></data></fx-instance>
          <fx-bind ref="a" constraint="string-length(.) > 0" alert="empty">
            <fx-bind constraint="string-length(.) &lt; 3" alert="too long"></fx-bind>
          </fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const [a] = model.modelItems;

    expect(model.revalidate()).to.equal(true);
    a.value = 'long';
    expect(model.revalidate()).to.equal(false);
    expect(a.alerts).to.deep.equal(['too long']);
    a.value = '';
    expect(model.revalidate()).to.equal(false);
    expect(a.alerts).to.deep.equal(['empty']);
  });

  it('is validated if the outer bind has no constraint', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"><data><a>x</a></data></fx-instance>
          <fx-bind ref="a">
            <fx-bind ref="." constraint=". != 'no'" alert="not that"></fx-bind>
          </fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const [a] = model.modelItems;

    expect(model.revalidate()).to.equal(true);
    a.value = 'no';
    expect(model.revalidate()).to.equal(false);
    expect(a.alerts).to.deep.equal(['not that']);
  });

  it('does not take away required of the outer bind', async () => {
    const model = await modelOf(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"><data><a></a><b></b></data></fx-instance>
          <fx-bind ref="a" required="true()">
            <fx-bind constraint="true()"></fx-bind>
          </fx-bind>
          <fx-bind ref="b">
            <fx-bind required="true()"></fx-bind>
          </fx-bind>
        </fx-model>
      </fx-fore>
    `);
    const [a, b] = model.modelItems;

    expect(a.required).to.equal(true);
    expect(b.required).to.equal(true);
    expect(model.revalidate()).to.equal(false);
    a.value = 'x';
    expect(model.revalidate()).to.equal(false);
    b.value = 'x';
    expect(model.revalidate()).to.equal(true);
  });
});
