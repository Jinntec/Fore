/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, oneEvent, aTimeout } from '@open-wc/testing';
import sinon from 'sinon';

import '../index.js';
import { Fore } from '../src/fore.js';

describe('event listeners of actions', () => {
  async function setup() {
    const el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data><n>0</n></data>
          </fx-instance>
        </fx-model>
        <div id="host">
          <fx-setvalue event="ping" ref="n" value=". + 1"></fx-setvalue>
        </div>
        <div id="other"></div>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
    const host = el.querySelector('#host');
    const other = el.querySelector('#other');
    const action = el.querySelector('fx-setvalue');
    const count = () => el.getModel().getDefaultContext().querySelector('n').textContent;
    return { el, host, other, action, count };
  }

  function withTarget(el, target) {
    const action = document.createElement('fx-setvalue');
    action.setAttribute('event', 'fore-test-ping');
    action.setAttribute('target', target);
    action.setAttribute('ref', 'n');
    action.setAttribute('value', '. + 1');
    el.append(action);
    return action;
  }

  it('runs a re-inserted action once', async () => {
    const { host, action, count } = await setup();
    action.remove();
    host.append(action);
    action.remove();
    host.append(action);
    await Fore.dispatch(host, 'ping', {});
    expect(count()).to.equal('1');
  });

  it('runs an action once after its parent was moved', async () => {
    const { host, other, count } = await setup();
    other.append(host);
    await Fore.dispatch(host, 'ping', {});
    expect(count()).to.equal('1');
  });

  it('only listens on the new parent of a moved action', async () => {
    const { host, other, action, count } = await setup();
    other.append(action);
    await Fore.dispatch(host, 'ping', {});
    expect(count()).to.equal('0');
    await Fore.dispatch(other, 'ping', {});
    expect(count()).to.equal('1');
  });

  it('stops listening once removed', async () => {
    const { host, action, count } = await setup();
    action.remove();
    await Fore.dispatch(host, 'ping', {});
    expect(count()).to.equal('0');
  });

  [
    ['#document', () => document],
    ['#window', () => window],
    ['other', el => el.querySelector('#other')],
  ].forEach(([target, resolve]) => {
    it(`adds and removes its listener on target "${target}"`, async () => {
      const { el, count } = await setup();
      const action = withTarget(el, target);
      const fire = async () => {
        const event = new CustomEvent('fore-test-ping');
        event.listenerPromises = [];
        resolve(el).dispatchEvent(event);
        await Promise.all(event.listenerPromises);
        return event.listenerPromises.length;
      };
      action.remove();
      el.append(action);
      expect(await fire()).to.equal(1);
      expect(count()).to.equal('1');
      action.remove();
      expect(await fire()).to.equal(0);
    });
  });

  it('runs a re-inserted fx-construct-done once per model construction', async () => {
    const { el, count } = await setup();
    const model = el.getModel();
    const holder = document.createElement('div');
    holder.innerHTML =
      '<fx-construct-done><fx-setvalue ref="n" value=". + 1"></fx-setvalue></fx-construct-done>';
    const action = holder.firstElementChild;
    // not bubbling, so that fx-fore does not initialise again
    const construct = async () => {
      model.dispatchEvent(new CustomEvent('model-construct-done', { detail: { model } }));
      await aTimeout(50);
    };

    model.append(action);
    action.remove();
    model.append(action);
    await construct();
    expect(count()).to.equal('1');

    action.remove();
    await construct();
    expect(count()).to.equal('1');
  });

  it('reloads once for a re-inserted fx-reload', async () => {
    const { el } = await setup();
    const action = document.createElement('fx-reload');
    // must be replaced before anything is dispatched, as it would reload the test page
    const reload = sinon.stub(action, '_reloadPage');
    el.append(action);
    action.remove();
    el.append(action);
    await Fore.dispatch(action, 'reload', {});
    expect(reload.callCount).to.equal(1);
  });

  it('removes an fx-load whose target does not exist', async () => {
    const { el } = await setup();
    const load = document.createElement('fx-load');
    load.setAttribute('event', 'ping');
    load.setAttribute('target', 'nowhere');
    el.append(load);
    expect(() => load.disconnectedCallback()).not.to.throw();
    load.remove();
  });
});
