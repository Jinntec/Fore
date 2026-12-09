/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';
import sinon from 'sinon';

import '../index.js';

async function confirmFixture() {
  const el = await fixture(`
    <fx-fore>
      <fx-model>
        <fx-instance type="html"><data><state>old</state></data></fx-instance>
      </fx-model>
      <fx-trigger>
        <button>change</button>
        <fx-confirm message="Really?">
          <fx-setvalue ref="state" value="'new'"></fx-setvalue>
        </fx-confirm>
      </fx-trigger>
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  return {
    change: () => el.querySelector('button').click(),
    state: () => el.getModel().getDefaultContext().textContent.trim(),
  };
}

describe('fx-confirm', () => {
  afterEach(() => sinon.restore());

  it('runs its actions after the user confirmed', async () => {
    const confirm = sinon.stub(window, 'confirm').returns(true);
    const { change, state } = await confirmFixture();
    change();
    await waitUntil(() => state() === 'new');
    expect(confirm.firstCall.args[0]).to.equal('Really?');
  });

  it('does nothing if the user cancelled', async () => {
    const confirm = sinon.stub(window, 'confirm').returns(false);
    const { change, state } = await confirmFixture();
    change();
    await waitUntil(() => confirm.called);
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(state()).to.equal('old');
  });
});
