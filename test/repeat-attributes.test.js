/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, oneEvent, waitUntil } from '@open-wc/testing';

import '../index.js';

describe('fx-repeat-attributes (data-ref)', () => {
  let el;
  let repeat;

  beforeEach(async () => {
    el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data>
              <item><name>a</name></item>
              <item><name>b</name></item>
              <item><name>c</name></item>
            </data>
          </fx-instance>
        </fx-model>
        <ul data-ref="item">
          <template>
            <li>
              <fx-output class="out" ref="name"></fx-output>
              <fx-control ref="name"></fx-control>
              <span class="expr">{name}</span>
              <fx-trigger class="remove"
                ><button>x</button><fx-delete ref="."></fx-delete
              ></fx-trigger>
            </li>
          </template>
        </ul>
        <fx-trigger id="append">
          <button>+</button>
          <fx-insert ref="item" keep-values></fx-insert>
        </fx-trigger>
        <fx-trigger id="before">
          <button>^</button>
          <fx-insert ref="item" at="1" position="before" keep-values></fx-insert>
        </fx-trigger>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
    repeat = el.querySelector('fx-repeat-attributes');
  });

  const rows = () => Array.from(repeat.querySelectorAll('.fx-repeatitem'));
  const names = () => rows().map(r => r.querySelector('.expr').textContent.trim());
  const dataNames = () =>
    Array.from(el.getModel().getDefaultContext().querySelectorAll('name'), n => n.textContent);
  const marked = () => rows().findIndex(r => r.hasAttribute('repeat-index'));
  const click = selector => el.querySelector(selector).performActions();

  it('renders one row per node and marks the first', () => {
    expect(names()).to.deep.equal(['a', 'b', 'c']);
    expect(marked()).to.equal(0);
    expect(repeat.getContextForRepeatItem(rows()[1]).textContent.trim()).to.equal('b');
  });

  it('keeps the template out of the light DOM', () => {
    expect(repeat.querySelector('template')).to.be.null;
    expect(repeat.shadowRoot.querySelector('template')).to.exist;
  });

  it('moves the index to the row that is clicked', () => {
    rows()[2].click();
    expect(marked()).to.equal(2);
    expect(repeat.getAttribute('index')).to.equal('3');
  });

  it('moves the index to the row that receives focus', () => {
    rows()[1].dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    expect(marked()).to.equal(1);
  });

  it('clamps the index to the available rows', () => {
    repeat.setIndex(99);
    expect(repeat.index).to.equal(3);
    repeat.setIndex(-1);
    expect(repeat.index).to.equal(1);
  });

  it('adds a row for an appended node and makes it current', async () => {
    await click('#append');
    await waitUntil(() => names().join() === 'a,b,c,c');
    expect(marked()).to.equal(3);
    expect(dataNames()).to.deep.equal(['a', 'b', 'c', 'c']);
  });

  it('adds the row at the position the node was inserted', async () => {
    await click('#before');
    await waitUntil(() => rows().length === 4);
    await waitUntil(() => names().join() === 'c,a,b,c');
    expect(marked()).to.equal(0);
  });

  it('writes edits in an inserted row to the inserted node', async () => {
    await click('#before');
    await waitUntil(() => rows().length === 4);
    await rows()[0].querySelector('fx-control').setValue('new');
    await waitUntil(() => names()[0] === 'new');
    expect(dataNames()).to.deep.equal(['new', 'a', 'b', 'c']);
    expect(names()).to.deep.equal(['new', 'a', 'b', 'c']);
  });

  it('keeps the structure of a node inserted without keep-values', async () => {
    el.querySelector('#before fx-insert').keepValues = false;
    await click('#before');
    await waitUntil(() => rows().length === 4);
    await waitUntil(() => names().join() === ',a,b,c');
    expect(dataNames()).to.deep.equal(['', 'a', 'b', 'c']);

    await rows()[0].querySelector('fx-control').setValue('new');
    await waitUntil(() => names()[0] === 'new');
    expect(dataNames()).to.deep.equal(['new', 'a', 'b', 'c']);
  });

  it('removes the row of a deleted node', async () => {
    await rows()[1].querySelector('fx-trigger.remove').performActions();
    await waitUntil(() => rows().length === 2);
    expect(names()).to.deep.equal(['a', 'c']);
    expect(dataNames()).to.deep.equal(['a', 'c']);
    expect(repeat.getContextForRepeatItem(rows()[1]).textContent.trim()).to.equal('c');
  });

  it('has no current row once all rows are deleted', async () => {
    for (let i = 3; i > 0; i -= 1) {
      await rows()[0].querySelector('fx-trigger.remove').performActions();
      await waitUntil(() => rows().length === i - 1);
    }
    expect(repeat.index).to.equal(0);
  });

  it('follows changes to the data on a forced refresh', async () => {
    const data = el.getModel().getDefaultContext();
    data.querySelector('item').remove();
    await el.refresh(true);
    expect(names()).to.deep.equal(['b', 'c']);

    const added = data.querySelector('item').cloneNode(true);
    added.querySelector('name').textContent = 'd';
    data.appendChild(added);
    await el.refresh(true);
    expect(names()).to.deep.equal(['b', 'c', 'd']);
  });
});

describe('fx-repeat-attributes inside a table', () => {
  it('keeps the table around the generated rows', async () => {
    const el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data>
              <item>a</item>
              <item>b</item>
            </data>
          </fx-instance>
        </fx-model>
        <table>
          <thead>
            <tr>
              <th>name</th>
            </tr>
          </thead>
          <tbody data-ref="item">
            <template>
              <tr>
                <td><fx-output ref="."></fx-output></td>
              </tr>
            </template>
          </tbody>
        </table>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
    const repeat = el.querySelector('fx-repeat-attributes');
    expect(repeat.querySelector('table thead th')).to.exist;
    expect(repeat.querySelectorAll('tbody > tr.fx-repeatitem')).to.have.length(2);
  });
});
