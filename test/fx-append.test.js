/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';

import '../index.js';

describe('fx-append', () => {
  async function appendFixture() {
    const el = await fixture(`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data>
              <task done="true"><title>first</title></task>
            </data>
          </fx-instance>
        </fx-model>
        <fx-repeat id="tasks" ref="task">
          <template>
            <fx-control ref="@done"></fx-control>
            <fx-control ref="title"></fx-control>
            <fx-output ref="."></fx-output>
          </template>
        </fx-repeat>
        <fx-trigger>
          <button>add</button>
          <fx-append repeat="tasks" ref="task"></fx-append>
        </fx-trigger>
      </fx-fore>
    `);
    if (!el.ready) await oneEvent(el, 'ready');
    const tasks = () => el.getModel().getDefaultContext().querySelectorAll('task');
    const repeat = el.querySelector('fx-repeat');
    return { el, repeat, tasks, add: () => el.querySelector('button').click() };
  }

  it('appends an empty entry shaped like the repeat template', async () => {
    const { tasks, add } = await appendFixture();
    add();
    await waitUntil(() => tasks().length === 2);
    const added = tasks()[1];
    expect(added.getAttribute('done')).to.equal('');
    expect(Array.from(added.children).map(c => c.localName)).to.deep.equal(['title']);
    expect(added.textContent).to.equal('');
    expect(tasks()[0].textContent).to.equal('first');
  });

  it('adds a repeat item and makes it the current one', async () => {
    const { repeat, add } = await appendFixture();
    add();
    await waitUntil(() => repeat.querySelectorAll('fx-repeatitem').length === 2);
    await waitUntil(() => repeat.index === 2);
  });
});
