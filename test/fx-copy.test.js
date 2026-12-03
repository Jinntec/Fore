/* eslint-disable no-unused-expressions */
import { html, fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';
import sinon from 'sinon';

import '../index.js';

async function copyFixture(ref) {
  const el = await fixture(html`
    <fx-fore>
      <fx-model>
        <fx-instance type="html">
          <data>
            <item code="a1">first <b>item</b></item>
          </data>
        </fx-instance>
      </fx-model>
      <fx-trigger>
        <button>copy</button>
        <fx-copy ref="${ref}"></fx-copy>
      </fx-trigger>
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  return el;
}

describe('fx-copy', () => {
  let writeText;
  beforeEach(() => {
    writeText = sinon.stub(navigator.clipboard, 'writeText').resolves();
  });
  afterEach(() => sinon.restore());

  async function copy(ref) {
    const el = await copyFixture(ref);
    el.querySelector('button').click();
    await waitUntil(() => writeText.called);
    return writeText.firstCall.args[0];
  }

  it('copies the value of an attribute', async () => {
    expect(await copy('item/@code')).to.equal('a1');
  });

  it('copies an element as XML', async () => {
    expect(await copy('item/b')).to.match(/^<b[^>]*>item<\/b>$/);
  });

  it('copies the value of a text node', async () => {
    expect(await copy('item/text()[1]')).to.equal('first ');
  });

  it('copies an atomic value', async () => {
    expect(await copy('string(item/@code)')).to.equal('a1');
  });

  it('copies a JSON object as JSON', async () => {
    const el = await fixture(`
      <fx-fore>
        <fx-model>
          <fx-instance type="json">{"item": {"code": "a1"}, "name": "first"}</fx-instance>
        </fx-model>
        <fx-trigger id="object"><button>object</button><fx-copy ref="?item"></fx-copy></fx-trigger>
        <fx-trigger id="string"><button>string</button><fx-copy ref="?name"></fx-copy></fx-trigger>
      </fx-fore>
    `);
    if (!el.ready) await oneEvent(el, 'ready');
    el.querySelector('#object button').click();
    await waitUntil(() => writeText.callCount === 1);
    el.querySelector('#string button').click();
    await waitUntil(() => writeText.callCount === 2);
    expect(JSON.parse(writeText.firstCall.args[0])).to.deep.equal({ code: 'a1' });
    expect(writeText.secondCall.args[0]).to.equal('first');
  });

  it('writes nothing if the ref matches nothing', async () => {
    const el = await copyFixture('missing');
    el.querySelector('button').click();
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(writeText.called).to.be.false;
  });
});
