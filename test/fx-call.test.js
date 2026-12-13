/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';

import '../index.js';

async function callFixture(call) {
  const el = await fixture(`
    <fx-fore>
      <fx-model>
        <fx-instance type="html">
          <data>
            <count>0</count>
          </data>
        </fx-instance>
        <fx-function signature="local:remember($node as node()) as xs:boolean" type="text/javascript">
          window.fxCallSeen = $node.textContent;
          return true;
        </fx-function>
      </fx-model>
      <fx-setvalue id="increment" ref="count" value=". + 1"></fx-setvalue>
      <fx-trigger>
        <button>call</button>
        ${call}
      </fx-trigger>
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  return el;
}

const count = el => el.getModel().getDefaultContext().querySelector('count').textContent;

describe('fx-call', () => {
  it('performs the action with the given id', async () => {
    const el = await callFixture('<fx-call action="increment"></fx-call>');
    el.querySelector('button').click();
    await waitUntil(() => count(el) === '1');
  });

  it('reports a missing action', async () => {
    const el = await callFixture('<fx-call action="ghost"></fx-call>');
    const messages = [];
    const record = event => messages.push(event.detail.message);
    document.addEventListener('error', record, true);
    el.querySelector('button').click();
    await waitUntil(() => messages.length, 'no error was dispatched');
    document.removeEventListener('error', record, true);
    expect(messages[0]).to.equal("Action 'ghost' not found");
  });

  it('evaluates the function in the context of the default instance', async () => {
    const el = await callFixture('<fx-call function="local:remember(count)"></fx-call>');
    el.querySelector('button').click();
    await waitUntil(() => window.fxCallSeen === '0');
    delete window.fxCallSeen;
  });

  it('requires an action or a function', async () => {
    const el = await callFixture('<fx-call action="increment"></fx-call>');
    const action = el.querySelector('fx-call');
    action.removeAttribute('action');
    expect(() => action.connectedCallback()).to.throw('must specify');
  });
});

describe('fx-call executes the called action like any other', () => {
  it("honours the called action's own if", async () => {
    const el = await fixture(`
      <fx-fore>
        <fx-model><fx-instance type="html"><data><count>0</count></data></fx-instance></fx-model>
        <fx-action id="guarded" if="count &lt; 0">
          <fx-setvalue ref="count" value=". + 10"></fx-setvalue>
        </fx-action>
        <fx-setvalue id="increment" ref="count" value=". + 1"></fx-setvalue>
        <fx-trigger>
          <button>call</button>
          <fx-call action="guarded"></fx-call>
          <fx-call action="increment"></fx-call>
        </fx-trigger>
      </fx-fore>`);
    if (!el.ready) await oneEvent(el, 'ready');
    el.querySelector('button').click();
    await waitUntil(() => count(el) !== '0');
    expect(count(el)).to.equal('1');
  });

  it('runs the update cycle when nothing around it does', async () => {
    // with a delay, the iterations of a while loop after the first run on their own,
    // outside of the trigger that started them
    const el = await fixture(`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"><data><count>0</count><double>0</double></data></fx-instance>
          <fx-bind ref="double" calculate="../count * 2"></fx-bind>
        </fx-model>
        <fx-setvalue id="increment" ref="count" value=". + 1"></fx-setvalue>
        <fx-trigger>
          <button>call</button>
          <fx-call action="increment" while="count &lt; 3" delay="10"></fx-call>
        </fx-trigger>
      </fx-fore>`);
    if (!el.ready) await oneEvent(el, 'ready');
    el.querySelector('button').click();
    await waitUntil(() => count(el) === '3');
    const double = () => el.getModel().getDefaultContext().querySelector('double').textContent;
    await waitUntil(() => double() === '6', `double is ${double()}, not recalculated`);
  });
});

describe('fx-call with the same action id in several forms', () => {
  it('performs the action of its own form', async () => {
    const markup = `
      <fx-fore>
        <fx-model><fx-instance type="html"><data><count>0</count></data></fx-instance></fx-model>
        <fx-setvalue id="increment" ref="count" value=". + 1"></fx-setvalue>
        <fx-trigger><button>call</button><fx-call action="increment"></fx-call></fx-trigger>
      </fx-fore>`;
    const holder = await fixture(`<div>${markup}${markup}</div>`);
    const [first, second] = holder.querySelectorAll('fx-fore');
    await waitUntil(() => first.ready && second.ready);
    second.querySelector('button').click();
    await waitUntil(() => count(second) === '1');
    expect(count(first)).to.equal('0');
  });
});
