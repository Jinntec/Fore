/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';
import sinon from 'sinon';

import '../index.js';

async function refreshFixture(attributes) {
  const el = await fixture(`
    <fx-fore>
      <fx-model>
        <fx-instance type="html"><data><name>Ada</name></data></fx-instance>
      </fx-model>
      <fx-control id="control" ref="name">
        <input class="widget">
        <fx-trigger id="inside"><button>refresh</button><fx-refresh ${attributes}></fx-refresh></fx-trigger>
      </fx-control>
      <fx-output id="output" ref="name"></fx-output>
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  const control = el.querySelector('#control');
  const output = el.querySelector('#output');
  const spies = {
    fore: sinon.spy(el, 'refresh'),
    control: sinon.spy(control, 'refresh'),
    output: sinon.spy(output, 'refresh'),
  };
  const action = el.querySelector('fx-refresh');
  return { spies, run: () => action.perform() };
}

describe('fx-refresh', () => {
  afterEach(() => sinon.restore());

  it('refreshes the form', async () => {
    const { spies, run } = await refreshFixture('');
    await run();
    expect(spies.fore.calledOnce).to.be.true;
  });

  it('can force the refresh of the form', async () => {
    const { spies, run } = await refreshFixture('force');
    await run();
    expect(spies.fore.calledOnceWith(true)).to.be.true;
  });

  it('refreshes only the control it sits in', async () => {
    const { spies, run } = await refreshFixture('self');
    await run();
    expect(spies.control.calledWith(true)).to.be.true;
    expect(spies.fore.called).to.be.false;
  });

  ['control="output"', 'selector="#output"'].forEach(attribute => {
    it(`refreshes the element named by ${attribute}`, async () => {
      const { spies, run } = await refreshFixture(attribute);
      await run();
      await waitUntil(() => spies.output.calledWith(true));
      expect(spies.fore.called).to.be.false;
    });
  });

  ['control="ghost"', 'selector="#ghost"'].forEach(attribute => {
    it(`does nothing if ${attribute} matches nothing`, async () => {
      const { spies, run } = await refreshFixture(attribute);
      await run();
      expect(spies.fore.called).to.be.false;
      expect(spies.output.called).to.be.false;
    });
  });
});

describe('fx-refresh with a control id', () => {
  it('leaves a control of the same id in another form alone', async () => {
    const holder = await fixture(`
      <div>
        <fx-fore>
          <fx-model><fx-instance type="html"><data><a>other</a></data></fx-instance></fx-model>
          <fx-output id="elsewhere" ref="a"></fx-output>
        </fx-fore>
        <fx-fore>
          <fx-model></fx-model>
          <fx-trigger><button>refresh</button><fx-refresh control="elsewhere"></fx-refresh></fx-trigger>
        </fx-fore>
      </div>`);
    const [first, second] = holder.querySelectorAll('fx-fore');
    await waitUntil(() => first.ready && second.ready);
    const refresh = sinon.spy(holder.querySelector('#elsewhere'), 'refresh');
    await second.querySelector('fx-trigger').performActions();
    expect(refresh.called).to.be.false;
  });
});
