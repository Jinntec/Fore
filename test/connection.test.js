/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, oneEvent } from '@open-wc/testing';
import sinon from 'sinon';

import '../index.js';

class FakeSocket extends EventTarget {
  static OPEN = 1;

  static instances = [];

  constructor(url) {
    super();
    this.url = url;
    this.readyState = FakeSocket.OPEN;
    this.sent = [];
    this.closed = false;
    FakeSocket.instances.push(this);
  }

  send(message) {
    this.sent.push(message);
  }

  close() {
    this.closed = true;
    this.readyState = 3;
  }

  receive(data) {
    this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

describe('fx-connection', () => {
  let RealSocket;

  beforeAll(() => {
    RealSocket = window.WebSocket;
    window.WebSocket = FakeSocket;
  });

  afterAll(() => {
    window.WebSocket = RealSocket;
  });

  beforeEach(() => {
    FakeSocket.instances = [];
  });

  async function setup(heartbeat = 0) {
    const el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data><msg>hello</msg></data>
          </fx-instance>
        </fx-model>
        <fx-connection
          url="ws://example.invalid/a"
          ref="msg"
          heartbeat="${heartbeat}"
        ></fx-connection>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
    const connection = el.querySelector('fx-connection');
    return { el, connection, socket: () => FakeSocket.instances.at(-1) };
  }

  it('connects to its url once the model is constructed', async () => {
    const { connection, socket } = await setup();
    expect(socket().url).to.equal('ws://example.invalid/a');
    expect(connection.url).to.equal('ws://example.invalid/a');
    expect(connection.messageformat).to.equal('json');
  });

  it('opens only one socket on startup', async () => {
    await setup();
    expect(FakeSocket.instances).to.have.length(1);
  });

  it('does not connect before the model is constructed', async () => {
    const el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data></data>
          </fx-instance>
        </fx-model>
        <fx-connection url="ws://example.invalid/a"></fx-connection>
      </fx-fore>
    `);
    el.querySelector('fx-connection').url = 'ws://example.invalid/b';
    expect(FakeSocket.instances).to.have.length(0);
    await oneEvent(el, 'ready');
    expect(FakeSocket.instances.map(socket => socket.url)).to.deep.equal([
      'ws://example.invalid/b',
    ]);
  });

  it('reconnects once when re-inserted', async () => {
    const { el, connection, socket } = await setup(100);
    const clock = sinon.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      connection.remove();
      el.append(connection);
      expect(FakeSocket.instances).to.have.length(2);
      expect(socket().closed).to.be.false;
      clock.tick(150);
      expect(socket().sent).to.deep.equal(['']);
    } finally {
      clock.restore();
    }
  });

  it('does not connect while removed from the document', async () => {
    const { connection } = await setup();
    connection.remove();
    connection.url = 'ws://example.invalid/b';
    expect(FakeSocket.instances).to.have.length(1);
  });

  it('connects when added to a form that is already running', async () => {
    const { el, socket } = await setup();
    const added = document.createElement('fx-connection');
    added.setAttribute('url', 'ws://example.invalid/late');
    el.append(added);
    expect(FakeSocket.instances).to.have.length(2);
    expect(socket().url).to.equal('ws://example.invalid/late');
  });

  it('ignores the model of a nested form', async () => {
    const { el } = await setup();
    // fx-fore sets attributes in its constructor, so it has to come from the parser
    const holder = document.createElement('div');
    holder.innerHTML = '<fx-fore><fx-model></fx-model></fx-fore>';
    const ready = oneEvent(holder.firstElementChild, 'ready');
    el.append(holder);
    await ready;
    expect(FakeSocket.instances).to.have.length(1);
  });

  it('closes the old socket and reconnects when the url changes', async () => {
    const { connection, socket } = await setup();
    const first = socket();
    connection.url = 'ws://example.invalid/b';
    expect(first.closed).to.be.true;
    expect(socket().url).to.equal('ws://example.invalid/b');
  });

  it('closes the socket when removed from the document', async () => {
    const { connection, socket } = await setup();
    connection.remove();
    expect(socket().closed).to.be.true;
  });

  it('re-dispatches open and close of the socket', async () => {
    const { connection, socket } = await setup();
    const seen = [];
    connection.addEventListener('open', () => seen.push('open'));
    connection.addEventListener('close', () => seen.push('close'));
    socket().dispatchEvent(new Event('open'));
    socket().dispatchEvent(new Event('close'));
    expect(seen).to.deep.equal(['open', 'close']);
  });

  [
    ['json', { a: 1 }, '{"a":1}'],
    ['json', '{"b":2}', '{"b":2}'],
    ['text', 'plain', 'plain'],
    ['text', { textContent: 'content' }, 'content'],
    ['xml', '<a/>', '<a/>'],
    ['xml', new DOMParser().parseFromString('<a><b/></a>', 'application/xml'), '<a><b/></a>'],
  ].forEach(([format, data, expected]) => {
    it(`sends ${expected} in ${format} format`, async () => {
      const { connection, socket } = await setup();
      connection.messageformat = format;
      connection.send(data);
      expect(socket().sent).to.deep.equal([expected]);
    });
  });

  it('sends the bound node if no data is given', async () => {
    const { connection, socket } = await setup();
    connection.messageformat = 'text';
    connection.send();
    expect(socket().sent).to.deep.equal(['hello']);
  });

  it('refuses to send without an open socket', async () => {
    const { connection, socket } = await setup();
    socket().readyState = 0;
    expect(() => connection.send('x')).to.throw('WebSocket is not connected');
  });

  it('rejects an unsupported message format', async () => {
    const { connection } = await setup();
    connection.messageformat = 'yaml';
    expect(() => connection.send('x')).to.throw('Unsupported message format: yaml');
    expect(() => connection._onMessage({ data: 'x' })).to.throw('Unsupported message format');
  });

  [
    ['json', '{"a":1}', { a: 1 }],
    ['text', 'hi', 'hi'],
  ].forEach(([format, data, expected]) => {
    it(`dispatches channel-message for incoming ${format}`, async () => {
      const { connection, socket } = await setup();
      connection.messageformat = format;
      const received = oneEvent(connection, 'channel-message');
      socket().receive(data);
      expect((await received).detail.message).to.deep.equal(expected);
    });
  });

  it('sends heartbeats configured by attribute', async () => {
    const clock = sinon.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const { socket } = await setup(100);
      clock.tick(250);
      expect(socket().sent).to.deep.equal(['', '']);
    } finally {
      clock.restore();
    }
  });

  it('keeps sending heartbeats after reconnecting', async () => {
    const { connection, socket } = await setup();
    const clock = sinon.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      connection.heartbeat = 100;
      connection.url = 'ws://example.invalid/b';
      clock.tick(150);
      expect(socket().sent).to.deep.equal(['']);
    } finally {
      clock.restore();
    }
  });

  it('ignores a replaced socket, but still announces that it closed', async () => {
    const { connection, socket } = await setup();
    const first = socket();
    connection.url = 'ws://example.invalid/b';
    const seen = [];
    ['open', 'channel-message', 'close'].forEach(type =>
      connection.addEventListener(type, () => seen.push(type)),
    );
    first.dispatchEvent(new Event('open'));
    first.receive('{}');
    first.dispatchEvent(new Event('close'));
    expect(seen).to.deep.equal(['close']);
  });

  it('sends heartbeats in the given interval and stops them with 0', async () => {
    const { connection, socket } = await setup();
    const clock = sinon.useFakeTimers();
    try {
      connection.heartbeat = 100;
      connection.heartbeat = 50;
      clock.tick(120);
      expect(socket().sent).to.deep.equal(['', '']);
      expect(connection.heartbeat).to.equal(50);
      connection.heartbeat = 0;
      clock.tick(500);
      expect(socket().sent).to.have.length(2);
    } finally {
      clock.restore();
    }
  });
});
