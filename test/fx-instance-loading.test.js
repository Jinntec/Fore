/* eslint-disable no-unused-expressions */
import { fixtureSync, expect } from '@open-wc/testing';
import sinon from 'sinon';

import '../src/fx-instance.js';

const instance = markup => fixtureSync(markup);

describe('fx-instance loading', () => {
  let respond;
  beforeEach(() => {
    respond = () => new Response('');
    const realFetch = window.fetch.bind(window);
    sinon
      .stub(window, 'fetch')
      .callsFake(async (url, options) =>
        String(url).includes('instance-test') ? respond() : realFetch(url, options),
      );
  });
  afterEach(() => {
    sinon.restore();
    localStorage.removeItem('instance-test');
  });

  const reply = (body, type, status = 200) =>
    new Response(body, { status, headers: { 'content-type': type } });

  async function load(type, body, contentType) {
    respond = () => reply(body, contentType);
    const el = instance(`<fx-instance type="${type}" src="instance-test"></fx-instance>`);
    await el.init();
    return el;
  }

  it('parses an HTML response', async () => {
    const el = await load('html', '<p>hi</p>', 'text/html; charset=utf-8');
    expect(el.instanceData.querySelector('p').textContent).to.equal('hi');
  });

  it('keeps a text response as a string', async () => {
    const el = await load('text', 'hi', 'text/plain');
    expect(el.instanceData).to.equal('hi');
  });

  it('wraps a JSON response', async () => {
    const el = await load('json', '{"a": 1}', 'application/ld+json');
    expect(el.instanceData).to.deep.equal({ a: 1 });
    expect(el.getDefaultContext().__jsonlens__).to.be.true;
  });

  it('rejects an unknown content type', async () => {
    let failure;
    await load('xml', 'x', 'image/png').catch(error => (failure = error));
    expect(failure.message).to.include('image/png');
  });

  it('tells the user about a failed request', async () => {
    const alert = sinon.stub(window, 'alert');
    respond = () => reply('', 'text/plain', 404);
    const el = instance('<fx-instance src="instance-test"></fx-instance>');
    let failure;
    await el.init().catch(error => (failure = error));
    expect(failure.message).to.include('404');
    expect(alert.firstCall.args[0]).to.include('404');
  });

  it('reads the query string', async () => {
    const before = window.location.href;
    window.history.replaceState(null, '', '?name=Ada&year=1815');
    const el = instance('<fx-instance src="#querystring"></fx-instance>');
    await el.init();
    window.history.replaceState(null, '', before);
    expect(el.getDefaultContext().querySelector('year').textContent).to.equal('1815');
  });

  const local = (type, content = '') =>
    instance(`<fx-instance type="${type}" src="localStore:instance-test">${content}</fx-instance>`);

  it('falls back to the inline data if nothing is stored', async () => {
    const el = local('html', '<data><a>inline</a></data>');
    await el.init();
    expect(el.getDefaultContext().textContent).to.equal('inline');
  });

  ['xml', 'html'].forEach(type => {
    it(`starts empty if there is neither stored nor inline ${type} data`, async () => {
      const el = local(type);
      await el.init();
      expect(el.getDefaultContext().localName).to.equal('data');
      el.reset();
      expect(el.getDefaultContext().localName).to.equal('data');
    });
  });

  ['xml', 'html', 'json'].forEach(type => {
    it(`creates empty ${type} data when set to nothing`, () => {
      const el = instance(`<fx-instance type="${type}"></fx-instance>`);
      el.instanceData = null;
      expect(el.getInstanceData()).to.exist;
    });
  });

  it('restores JSON and text data on reset', async () => {
    const json = await load('json', '{"a": 1}', 'application/json');
    json.instanceData.a = 2;
    json.reset();
    expect(json.instanceData.a).to.equal(1);

    const text = await load('text', 'first', 'text/plain');
    text.setInstanceData('second');
    text.reset();
    expect(text.instanceData).to.equal('second');
  });

  it('complains about invalid credentials', () => {
    const error = sinon.stub(console, 'error');
    instance('<fx-instance credentials="always"></fx-instance>');
    expect(error.calledWithMatch('credentials')).to.be.true;
  });

  it('rejects "default" as the id of another instance', () => {
    const error = sinon.stub(console, 'error');
    const model = fixtureSync(
      '<div><fx-model><fx-instance></fx-instance><fx-instance id="default"></fx-instance></fx-model></div>',
    );
    expect(error.calledWithMatch('not the first')).to.be.true;
    expect(model).to.exist;
  });
});
