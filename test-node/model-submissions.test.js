// Submissions run on a model in plain Node, with the network and storage handed in.
import * as slimdom from 'slimdom';

import { createModel } from '../src/model/create-model.js';
import { httpFromFetch } from '../src/model/submission.js';

const xmlDom = {
  createDocument: () => slimdom.parseXmlDocument('<xml/>'),
  parseXml: text => slimdom.parseXmlDocument(text),
  serialize: node => slimdom.serializeToWellFormedString(node),
};
const xml = source => slimdom.parseXmlDocument(source);
const dataOf = model =>
  slimdom.serializeToWellFormedString(model.getInstance('default').getInstanceData());

/** an `http` adapter which remembers what it was asked and answers as told */
function server(answer = { status: 200, headers: {}, body: '' }) {
  const requests = [];
  const http = async request => {
    requests.push(request);
    return typeof answer === 'function' ? answer(request) : answer;
  };
  return { http, requests };
}

function order(submissions, options = {}) {
  return createModel(
    {
      instances: {
        default: {
          xml: xml('<order id="7"><qty>2</qty><note>hi</note><secret>x</secret><status/></order>'),
        },
      },
      binds: [
        { ref: 'qty', constraint: '. > 0', required: 'true()' },
        { ref: 'secret', relevant: 'false()' },
      ],
      submissions,
    },
    { xmlDom, ...options },
  );
}

describe('submissions', () => {
  it('sends the relevant data and runs `done` after the answer', async () => {
    const { http, requests } = server({ status: 200, headers: {}, body: '' });
    const model = order(
      {
        save: {
          resource: 'https://example.org/orders/{@id}',
          method: 'post',
          headers: { 'X-Token': "'abc'" },
          done: [{ type: 'setvalue', ref: 'status', text: 'saved' }],
        },
      },
      { http },
    );
    const changes = await model.submit('save');
    expect(requests).toEqual([
      {
        url: 'https://example.org/orders/7',
        method: 'POST',
        headers: { 'content-type': 'application/xml; charset=UTF-8', 'x-token': 'abc' },
        body: '<order id="7"><qty>2</qty><note>hi</note><status/></order>',
      },
    ]);
    expect(dataOf(model)).toContain('<status>saved</status>');
    expect(changes.errors).toEqual([]);
  });

  it('keeps or empties nonrelevant data if told to', async () => {
    const { http, requests } = server();
    const model = order(
      {
        keep: { resource: '/a', method: 'put', nonrelevant: 'keep' },
      },
      { http },
    );
    await model.submit('keep');
    expect(requests[0].body).toContain('<secret>x</secret>');
  });

  it('does not send invalid data: `error` runs instead', async () => {
    const { http, requests } = server();
    const model = order(
      {
        save: {
          resource: '/orders',
          method: 'post',
          error: [{ type: 'setvalue', ref: 'status', value: "concat($status, ':', $message)" }],
        },
      },
      { http },
    );
    model.setValue('qty', 0);
    const changes = await model.submit('save');
    expect(requests).toEqual([]);
    expect(dataOf(model)).toContain('<status>0:validation failed</status>');
    expect(changes.errors).toEqual([{ expr: 'submission save', message: 'validation failed' }]);
    // a get does not validate
    const { http: other, requests: seen } = server();
    const reading = order({ load: { resource: '/orders' } }, { http: other });
    reading.setValue('qty', 0);
    await reading.submit('load');
    expect(seen).toHaveLength(1);
  });

  it('replaces an instance by the answer, and the binds select anew', async () => {
    const { http } = server({
      status: 200,
      headers: { 'content-type': 'application/xml' },
      body: '<order id="8"><qty>0</qty><note/><secret/><status/></order>',
    });
    const model = order({ fetch: { resource: '/o/8', replace: 'instance' } }, { http });
    expect(model.item('qty').constraint).toBe(true);
    const changes = await model.submit('fetch');
    expect(dataOf(model)).toContain('id="8"');
    expect(model.item('qty').value).toBe('0');
    expect(model.item('qty').constraint).toBe(false);
    expect(changes.structure.filter(c => c.type === 'remove').length).toBeGreaterThan(0);
    expect(changes.structure.filter(c => c.type === 'add').length).toBeGreaterThan(0);
    expect(model.validate().valid).toBe(false);
  });

  it('replaces JSON instances and parts of XML ones', async () => {
    const { http } = server({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: '{"rows":[{"a":"1"}]}',
    });
    const json = createModel(
      {
        instances: { default: { json: { rows: [] }, type: 'json' } },
        binds: [{ ref: '?rows?*?a', required: 'true()' }],
        submissions: { fetch: { resource: '/rows', replace: 'instance' } },
      },
      { xmlDom, http },
    );
    await json.submit('fetch');
    expect(json.item('?rows?1?a').value).toBe('1');
    expect(json.item('?rows?1?a').required).toBe(true);

    const part = server({
      status: 200,
      headers: { 'content-type': 'application/xml' },
      body: '<note>replaced</note>',
    });
    const model = order(
      { fetch: { resource: '/n', replace: 'instance', targetref: 'note' } },
      { http: part.http },
    );
    await model.submit('fetch');
    expect(dataOf(model)).toContain('<note>replaced</note>');
  });

  it('lists failures, and runs `error` with the status', async () => {
    const { http } = server({ status: 503, headers: {}, body: '' });
    const model = order(
      {
        save: {
          resource: '/orders',
          method: 'post',
          error: [{ type: 'setvalue', ref: 'status', value: '$status' }],
        },
      },
      { http },
    );
    const changes = await model.submit('save');
    expect(dataOf(model)).toContain('<status>503</status>');
    expect(changes.errors[0].expr).toBe('submission save');

    const broken = order(
      { save: { resource: '/orders', method: 'post' } },
      {
        http: async () => {
          throw new Error('offline');
        },
      },
    );
    expect((await broken.submit('save')).errors[0].message).toBe('offline');
    expect((await order({ save: { resource: '/x' } }).submit('save')).errors[0].message).toBe(
      'no http adapter given',
    );
  });

  it('echoes and uses storage', async () => {
    const stored = new Map();
    const storage = {
      getItem: key => stored.get(key) ?? null,
      setItem: (key, value) => stored.set(key, value),
      removeItem: key => stored.delete(key),
    };
    const model = order(
      {
        echo: { resource: '#echo', method: 'post', replace: 'instance', instance: 'copy' },
        save: { resource: 'localStore:order', method: 'post' },
        load: { resource: 'localStore:order', method: 'get', replace: 'instance' },
        take: { resource: 'localStore:order', method: 'consume', replace: 'instance' },
      },
      { storage },
    );
    await model.submit('save');
    expect(stored.get('order')).toContain('<qty>2</qty>');
    model.setValue('qty', 5);
    await model.submit('load');
    expect(model.item('qty').value).toBe('2');
    await model.submit('take');
    expect(stored.has('order')).toBe(false);
    expect((await model.submit('take')).errors[0].message).toMatch(/Error reading key order/);
    expect((await model.submit('echo')).errors[0].message).toMatch(/instance not found: copy/);
  });

  it('is only sent by actions which may wait', () => {
    const model = order({ save: { resource: '/orders', method: 'post' } });
    const changes = model.run({ type: 'send', submission: 'save' });
    expect(changes.errors[0].message).toMatch(/runAsync/);
  });

  it('makes an adapter from fetch', async () => {
    const calls = [];
    const http = httpFromFetch(async (url, init) => {
      calls.push([url, init]);
      return new Response('{"ok":true}', {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const answer = await http({ url: '/x', method: 'POST', headers: {}, body: 'b' });
    expect(answer).toEqual({
      status: 201,
      headers: { 'content-type': 'application/json' },
      body: '{"ok":true}',
    });
    expect(calls[0][0]).toBe('/x');
  });

  it('sends what the actions before it wrote', async () => {
    const { http, requests } = server();
    const model = order({ save: { resource: '/orders', method: 'post' } }, { http });
    await model.runAsync([
      { type: 'setvalue', ref: 'qty', text: '9' },
      { type: 'send', submission: 'save' },
    ]);
    expect(requests[0].body).toContain('<qty>9</qty>');
  });
});
