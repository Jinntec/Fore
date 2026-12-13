/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';

describe('fx-insert on JSON instances', () => {
  let el;

  beforeEach(async () => {
    el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="json"
            >{"list": [{"t": "a", "n": 1}, {"t": "b", "n": 2}], "empty": [], "proto": {"t": "p"},
            "scalar": 3}</fx-instance
          >
        </fx-model>
        <template id="shared">{"t": "shared"}</template>
        <fx-repeat id="list" ref="instance('default')?list?*">
          <template><fx-output ref="?t"></fx-output></template>
        </fx-repeat>
        <fx-trigger><button>x</button><fx-insert ref="?list"></fx-insert></fx-trigger>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
  });

  const data = () => el.getModel().getInstance('default').nodeset.value;
  const titles = () => data().list.map(m => m.t);

  /** configures the single fx-insert and runs it */
  function insert(attributes = {}, template) {
    const action = el.querySelector('fx-insert');
    Object.entries(attributes).forEach(([k, v]) => action.setAttribute(k, v));
    if (template !== undefined) {
      const tpl = document.createElement('template');
      tpl.innerHTML = template;
      action.appendChild(tpl);
    }
    action.ref = action.getAttribute('ref');
    action.position = action.getAttribute('position') || 'after';
    action.origin = action.getAttribute('origin');
    action.keepValues = action.hasAttribute('keep-values');
    return action.perform();
  }

  it('appends an emptied clone of the last item by default', async () => {
    await insert();
    expect(data().list[2]).to.deep.equal({ t: '', n: '' });
  });

  it('keeps the values of the clone with keep-values', async () => {
    await insert({ 'keep-values': '' });
    expect(data().list[2]).to.deep.equal({ t: 'b', n: 2 });
    expect(data().list[2]).to.not.equal(data().list[1]);
  });

  it('inserts an empty object into an empty array', async () => {
    await insert({ ref: '?empty' });
    expect(data().empty).to.deep.equal([{}]);
  });

  it('uses a JSON literal as origin', async () => {
    await insert({ origin: '{"t": "lit"}' });
    expect(titles()).to.deep.equal(['a', 'b', 'lit']);
  });

  it('copies the node selected by a lens origin', async () => {
    await insert({ origin: '?proto' });
    expect(titles()).to.deep.equal(['a', 'b', 'p']);
    expect(data().list[2]).to.not.equal(data().proto);
  });

  it('falls back to the emptied last item if origin selects nothing', async () => {
    await insert({ origin: '?nothing' });
    expect(data().list[2]).to.deep.equal({ t: '', n: '' });
  });

  it('uses an inline template', async () => {
    await insert({}, '{"t": "inline"}');
    expect(titles()).to.deep.equal(['a', 'b', 'inline']);
  });

  it('uses a template referenced by id', async () => {
    await insert({ template: 'shared' });
    expect(titles()).to.deep.equal(['a', 'b', 'shared']);
  });

  it('rejects a template without valid JSON', async () => {
    let error;
    await insert({}, '{nope').catch(e => {
      error = e;
    });
    expect(error.message).to.contain('does not contain valid JSON');
  });

  [
    [{ position: 'first' }, ['new', 'a', 'b']],
    [{ position: 'last' }, ['a', 'b', 'new']],
    [{ at: '1' }, ['a', 'new', 'b']],
    [{ at: '2', position: 'before' }, ['a', 'new', 'b']],
    [{ at: '1 + 0', position: 'before' }, ['new', 'a', 'b']],
    [{ at: '0', position: 'before' }, ['new', 'a', 'b']],
    [{ at: '99' }, ['a', 'b', 'new']],
    [{ ref: '?list?1' }, ['a', 'new', 'b']],
    [{ ref: '?list?2', position: 'before' }, ['a', 'new', 'b']],
  ].forEach(([attributes, expected]) => {
    it(`inserts at the right place for ${JSON.stringify(attributes)}`, async () => {
      await insert({ origin: '{"t": "new"}', ...attributes });
      expect(titles()).to.deep.equal(expected);
    });
  });

  it('moves the index of the repeat named in at="index(...)" to the new item', async () => {
    const repeat = el.querySelector('#list');
    repeat.setIndex(1);
    await insert({ at: "index('list')", origin: '{"t": "new"}' });
    expect(titles()).to.deep.equal(['a', 'new', 'b']);
    expect(repeat.getAttribute('index')).to.equal('2');
  });

  it('dispatches an insert event with the 1-based position', async () => {
    let detail;
    el.getModel()
      .getInstance('default')
      .addEventListener('insert', e => {
        detail = e.detail;
      });
    await insert({ position: 'first' });
    expect(detail.index).to.equal(1);
    expect(detail.insertedNodes.keyOrIndex).to.equal(0);
    expect(detail.insertedParent.value).to.equal(data().list);
  });

  [
    [{ ref: '?scalar' }, "'?scalar' selects no array"],
    [{ ref: '?missing' }, "'?missing' selects no array"],
    [{ ref: '?list?*' }, "'?list?*' selects no array"],
  ].forEach(([attributes, message]) => {
    it(`refuses ref="${attributes.ref}" with the message of the model`, async () => {
      const messages = [];
      el.querySelector('fx-insert').addEventListener('error', e => messages.push(e.detail.message));
      await insert(attributes);
      expect(messages).to.deep.equal([message]);
      expect(titles()).to.deep.equal(['a', 'b']);
    });
  });

  it('rejects a ref that is no lens path', async () => {
    let error;
    await insert({ ref: 'list' }).catch(e => {
      error = e;
    });
    expect(error.message).to.contain('must be a JSON lens path');
  });
});
