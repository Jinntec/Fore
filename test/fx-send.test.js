/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';
import sinon from 'sinon';

import '../index.js';

async function sendFixture(send, model = '') {
  const el = await fixture(`
    <fx-fore>
      <fx-model>
        <fx-instance type="html"><data><name>Ada</name><key>send-test</key></data></fx-instance>
        <fx-submission id="store" url="localStore:send-test" method="post" replace="none"></fx-submission>
        ${model}
      </fx-model>
      <fx-trigger><button>send</button>${send}</fx-trigger>
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  return { el, send: () => el.querySelector('button').click() };
}

describe('fx-send', () => {
  const messages = [];
  const record = event => messages.push(event.detail.message);
  beforeEach(() => {
    messages.length = 0;
    document.addEventListener('error', record, true);
  });
  afterEach(() => {
    document.removeEventListener('error', record, true);
    sinon.restore();
    localStorage.removeItem('send-test');
    localStorage.removeItem('send-test-other');
  });

  it('activates the submission', async () => {
    const { send } = await sendFixture('<fx-send submission="store"></fx-send>');
    send();
    await waitUntil(() => localStorage.getItem('send-test'));
  });

  it('can override the url of the submission for this send', async () => {
    const { el, send } = await sendFixture(
      '<fx-send submission="store" url="localStore:{key}-other"></fx-send>',
    );
    send();
    await waitUntil(() => localStorage.getItem('send-test-other'));
    expect(localStorage.getItem('send-test')).to.be.null;
    await el.querySelector('#store').submit();
    expect(localStorage.getItem('send-test')).to.include('Ada');
  });

  it('passes a target on to the submission', async () => {
    const { el, send } = await sendFixture(
      '<fx-send submission="store" target="{name}.xml"></fx-send>',
    );
    const submission = el.querySelector('#store');
    const submit = sinon.stub(submission, 'submit').callsFake(async () => {
      expect(submission.parameters.get('target')).to.equal('Ada.xml');
    });
    send();
    await waitUntil(() => submit.called);
    await submit.firstCall.returnValue;
  });

  it('sends over a connection', async () => {
    const { el, send } = await sendFixture(
      '<fx-send connection="socket"></fx-send>',
      '<div id="socket"></div>',
    );
    const channel = el.querySelector('#socket');
    channel.send = sinon.spy();
    send();
    await waitUntil(() => channel.send.called);
  });

  ['submission', 'connection'].forEach(kind => {
    it(`reports a missing ${kind}`, async () => {
      const { send } = await sendFixture(`<fx-send ${kind}="ghost"></fx-send>`);
      send();
      await waitUntil(() => messages.length);
      expect(messages[0]).to.equal(`<fx-${kind} id="ghost"> not found`);
    });
  });
});
