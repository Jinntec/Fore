/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent } from '@open-wc/testing';

import '../index.js';

async function messageFixture(message) {
  const el = await fixture(`
    <fx-fore>
      <fx-model>
        <fx-instance type="html"><data><name>Ada</name></data></fx-instance>
      </fx-model>
      <fx-trigger><button>say</button>${message}</fx-trigger>
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  const action = el.querySelector('fx-message');
  const say = async () => {
    const sent = oneEvent(action, 'message');
    action.perform();
    return (await sent).detail;
  };
  return { el, action, say };
}

describe('fx-message action', () => {
  it('evaluates template expressions in its content', async () => {
    const { say } = await messageFixture('<fx-message>Hello {name}</fx-message>');
    expect((await say()).message).to.equal('Hello Ada');
  });

  it('evaluates its value attribute', async () => {
    const { say } = await messageFixture(
      `<fx-message value="concat('Bye ', name)" level="sticky"></fx-message>`,
    );
    const detail = await say();
    expect(detail.message).to.equal('Bye Ada');
    expect(detail.level).to.equal('sticky');
  });

  it('reports a value that cannot be evaluated', async () => {
    const { el, say } = await messageFixture('<fx-message value="((">fallback</fx-message>');
    let reported = false;
    el.addEventListener('error', () => (reported = true), true);
    expect((await say()).message).to.equal('fallback');
    expect(reported).to.be.true;
  });
});
