/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';
import sinon from 'sinon';

import '../index.js';

async function loadFixture(load) {
  const el = await fixture(`
    <fx-fore>
      <fx-model>
        <fx-instance type="html">
          <data>
            <page>snippet</page>
          </data>
        </fx-instance>
      </fx-model>
      <fx-trigger>
        <button>load</button>
        ${load}
      </fx-trigger>
      <div id="wrapper"><div id="target"><i>old</i></div></div>
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  const action = el.querySelector('fx-load');
  return {
    el,
    action,
    load: () => el.querySelector('button').click(),
    target: () => el.querySelector('#target'),
  };
}

function recordErrors() {
  const messages = [];
  const record = event => messages.push(event.detail.message);
  document.addEventListener('error', record, true);
  return { messages, stop: () => document.removeEventListener('error', record, true) };
}

const page = '<html><body><p class="loaded">loaded</p></body></html>';

describe('fx-load', () => {
  let errors;
  let fetched;
  beforeEach(() => {
    errors = recordErrors();
    const realFetch = window.fetch.bind(window);
    fetched = sinon.stub(window, 'fetch').callsFake((url, options) => {
      if (!String(url).includes('fx-load-test')) return realFetch(url, options);
      if (String(url).includes('missing')) {
        return Promise.resolve(new Response('<p>Not found</p>', { status: 404 }));
      }
      if (String(url).includes('fore')) {
        return Promise.resolve(
          new Response('<html><body><fx-fore id="inner"></fx-fore></body></html>'),
        );
      }
      return Promise.resolve(new Response(page));
    });
  });
  afterEach(() => {
    errors.stop();
    sinon.restore();
  });

  const requested = () =>
    fetched
      .getCalls()
      .map(c => String(c.args[0]))
      .filter(url => url.includes('fx-load-test'));

  it('replaces the content of the target with the loaded page', async () => {
    const { load, target } = await loadFixture(
      '<fx-load url="fx-load-test/{page}.html" attach-to="#target"></fx-load>',
    );
    load();
    await waitUntil(() => target().querySelector('.loaded'));
    expect(target().querySelector('i')).to.not.exist;
    expect(requested()).to.deep.equal(['fx-load-test/snippet.html']);
  });

  it('attaches the fx-fore of a loaded page', async () => {
    const { load, target } = await loadFixture(
      '<fx-load url="fx-load-test/fore.html" attach-to="#target"></fx-load>',
    );
    load();
    await waitUntil(() => target().querySelector('#inner'));
  });

  it('reports a failed request and keeps the target', async () => {
    const { load, target } = await loadFixture(
      '<fx-load url="fx-load-test/missing.html" attach-to="#target"></fx-load>',
    );
    load();
    await waitUntil(() => errors.messages.length);
    expect(errors.messages[0]).to.include('404');
    expect(target().querySelector('i')).to.exist;
  });

  it('refuses to attach content from another origin', async () => {
    const { load, target } = await loadFixture(
      '<fx-load url="https://example.com/fx-load-test.html" attach-to="#target"></fx-load>',
    );
    load();
    await waitUntil(() => errors.messages.length);
    expect(errors.messages[0]).to.include('cross-origin');
    expect(requested()).to.be.empty;
    expect(target().querySelector('i')).to.exist;
  });

  it('refuses to navigate to a script url', async () => {
    const open = sinon.stub(window, 'open');
    const { load } = await loadFixture(
      '<fx-load url="javascript:void(0)" attach-to="_blank"></fx-load>',
    );
    load();
    await waitUntil(() => errors.messages.length);
    expect(errors.messages[0]).to.include('non-http');
    expect(open.called).to.be.false;
  });

  it('opens a new window without requesting the url a second time', async () => {
    const open = sinon.stub(window, 'open');
    const { action, load } = await loadFixture(
      '<fx-load url="https://example.com/fx-load-test.html" attach-to="_blank"></fx-load>',
    );
    const loaded = oneEvent(action, 'loaded');
    load();
    await loaded;
    expect(open.firstCall.args[0]).to.equal('https://example.com/fx-load-test.html');
    expect(requested()).to.be.empty;
    expect(errors.messages).to.be.empty;
  });

  it('reports a missing url and template', async () => {
    const { load } = await loadFixture('<fx-load></fx-load>');
    load();
    await waitUntil(() => errors.messages.length);
    expect(errors.messages[0]).to.include('neither template');
  });

  it('waits for the awaited event of the loaded content', async () => {
    const { action, load, target } = await loadFixture(
      '<fx-load attach-to="#target" await="done"><template><b>new</b></template></fx-load>',
    );
    let loaded = false;
    action.addEventListener('loaded', () => (loaded = true));
    load();
    await waitUntil(() => target().querySelector('b'));
    expect(loaded).to.be.false;
    target()
      .querySelector('b')
      .dispatchEvent(new CustomEvent('done', { bubbles: true }));
    await waitUntil(() => loaded);
  });

  it('can replace the target itself while waiting', async () => {
    const { el, action, load } = await loadFixture(
      '<fx-load attach-to="#target" await="done" replace><template><b>new</b></template></fx-load>',
    );
    let loaded = false;
    action.addEventListener('loaded', () => (loaded = true));
    load();
    await waitUntil(() => el.querySelector('#wrapper > b'));
    expect(el.querySelector('#target')).to.not.exist;
    el.querySelector('#wrapper > b').dispatchEvent(new CustomEvent('done', { bubbles: true }));
    await waitUntil(() => loaded);
  });

  [
    [
      'a template',
      '<fx-load attach-to="#target" replace><template><b class="new">new</b></template></fx-load>',
      '.new',
    ],
    [
      'a url',
      '<fx-load url="fx-load-test/{page}.html" attach-to="#target" replace></fx-load>',
      '.loaded',
    ],
  ].forEach(([source, markup, selector]) => {
    it(`replaces the target itself with ${source}`, async () => {
      const { el, load } = await loadFixture(markup);
      load();
      await waitUntil(() => el.querySelector(`#wrapper > ${selector}`));
      expect(el.querySelector('#target')).to.not.exist;
    });
  });

  it('reports a target that does not exist', async () => {
    const { load } = await loadFixture(
      '<fx-load attach-to="#ghost"><template><b>new</b></template></fx-load>',
    );
    load();
    await waitUntil(() => errors.messages.length);
    expect(errors.messages[0]).to.include('#ghost');
  });
});
