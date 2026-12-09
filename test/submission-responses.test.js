/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';
import sinon from 'sinon';

import '../index.js';

const instances = {
  html: '<fx-instance type="html"><data><name>Ada</name></data></fx-instance>',
  json: '<fx-instance type="json">{"name": "Ada"}</fx-instance>',
};

async function submissionFixture(attributes, { instance = 'html', content = '' } = {}) {
  const el = await fixture(`
    <fx-fore>
      <fx-model>
        ${instances[instance]}
        <fx-submission id="s" ${attributes}>${content}</fx-submission>
      </fx-model>
      <div id="out">old</div>
      <img id="image" alt="">
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  const submission = el.querySelector('#s');
  const events = [];
  ['submit-done', 'submit-error'].forEach(name =>
    submission.addEventListener(name, e => events.push({ name, detail: e.detail })),
  );
  const root = () => el.getModel().getDefaultContext();
  return { el, submission, events, root };
}

const reply = (body, type, init = {}) =>
  new Response(body, { headers: type ? { 'content-type': type } : {}, ...init });

describe('fx-submission responses', () => {
  let respond;
  let requests;
  beforeEach(() => {
    requests = [];
    const realFetch = window.fetch.bind(window);
    sinon.stub(window, 'fetch').callsFake(async (url, options) => {
      if (!String(url).includes('submission-test')) return realFetch(url, options);
      requests.push({ url: String(url), options });
      return respond();
    });
    respond = () => reply('<data><name>Grace</name></data>', 'application/xml');
  });
  afterEach(() => {
    sinon.restore();
    localStorage.removeItem('submission-test');
    document.querySelectorAll('[download]').forEach(link => link.remove());
  });

  describe('network', () => {
    it('replaces the instance with an XML response', async () => {
      const { submission, events, root } = await submissionFixture(
        'url="submission-test" method="get" replace="instance"',
      );
      await submission.submit();
      expect(root().textContent).to.equal('Grace');
      expect(events.map(e => e.name)).to.deep.equal(['submit-done']);
      expect(requests[0].options.body).to.be.undefined;
    });

    it('replaces a JSON instance with a JSON response', async () => {
      respond = () => reply('{"name": "Grace"}', 'application/problem+json');
      const { el, submission } = await submissionFixture(
        'url="submission-test" method="get" replace="instance"',
        { instance: 'json' },
      );
      await submission.submit();
      expect(el.getModel().getDefaultInstance().instanceData).to.deep.equal({ name: 'Grace' });
    });

    it('sends the data with the headers of its fx-header children', async () => {
      const { submission } = await submissionFixture(
        'url="submission-test" method="post" replace="none"',
        { content: `<fx-header name="X-Token" value="'secret'"></fx-header>` },
      );
      await submission.submit();
      const { options } = requests[0];
      expect(options.method).to.equal('post');
      expect(options.headers.get('x-token')).to.equal('secret');
      expect(options.body).to.include('<name>Ada</name>');
    });

    it('inserts the response at targetref', async () => {
      const { submission, root } = await submissionFixture(
        'url="submission-test" method="get" replace="instance" targetref="name" responsemediatype="text/plain"',
      );
      respond = () => reply('Grace', 'text/plain');
      await submission.submit();
      expect(root().querySelector('name').textContent).to.equal('Grace');
    });

    it('appends the response into the node selected by into', async () => {
      respond = () => reply('<extra>x</extra>', 'application/xml');
      const { submission, root } = await submissionFixture(
        'url="submission-test" method="get" replace="instance" into="."',
      );
      await submission.submit();
      expect(Array.from(root().children).map(c => c.localName)).to.deep.equal(['name', 'extra']);
    });

    [404, 500].forEach(status => {
      it(`reports status ${status} and keeps the data`, async () => {
        respond = () => reply('no', 'text/plain', { status });
        const { submission, events, root } = await submissionFixture(
          'url="submission-test" method="get" replace="instance"',
        );
        await submission.submit();
        expect(events.map(e => e.name)).to.deep.equal(['submit-error']);
        expect(events[0].detail.status).to.equal(status);
        expect(root().textContent).to.equal('Ada');
      });
    });

    it('reports a request that fails', async () => {
      respond = () => Promise.reject(new TypeError('offline'));
      const { submission, events } = await submissionFixture('url="submission-test" method="get"');
      await submission.submit();
      expect(events[0].detail.error).to.equal('offline');
    });

    it('reports an unknown method without sending', async () => {
      const { el, submission } = await submissionFixture('url="submission-test" method="patch"');
      const error = oneEvent(submission, 'error');
      submission.submit();
      expect((await error).detail.message).to.include('patch');
      expect(requests).to.be.empty;
      expect(el).to.exist;
    });
  });

  describe('replace="target"', () => {
    it('writes an HTML response into the target', async () => {
      respond = () => reply('<b>new</b>', 'text/html; charset=utf-8');
      const { el, submission } = await submissionFixture(
        'url="submission-test" method="get" replace="target" target="#out"',
      );
      await submission.submit();
      expect(el.querySelector('#out b').textContent).to.equal('new');
    });

    it('shows an SVG response as an image', async () => {
      respond = () => reply('<svg xmlns="http://www.w3.org/2000/svg"/>', 'image/svg+xml');
      const { el, submission, events } = await submissionFixture(
        'url="submission-test" method="get" replace="target" target="#image" responsemediatype="image/svg+xml"',
      );
      await submission.submit();
      expect(el.querySelector('#image').src).to.match(/^blob:/);
      expect(events.map(e => e.name)).to.deep.equal(['submit-done']);
    });

    it('reports a missing target', async () => {
      respond = () => reply('<b>new</b>', 'text/html');
      const { submission, events } = await submissionFixture(
        'url="submission-test" method="get" replace="target" target="#nowhere"',
      );
      await submission.submit();
      expect(events[0].detail.message).to.include('#nowhere');
    });
  });

  describe('replace="download"', () => {
    async function download(type, body) {
      respond = () => reply(body, type);
      let link;
      sinon.stub(HTMLAnchorElement.prototype, 'click').callsFake(function click() {
        link = { name: this.getAttribute('download'), href: this.href };
      });
      const { submission, events } = await submissionFixture(
        'url="submission-test" method="get" replace="download" target="file.out"',
      );
      await submission.submit();
      const content = await (await window.fetch(link.href)).text();
      return { link, content, events };
    }

    [
      ['text/plain', 'plain text'],
      ['application/xml', '<data><name>Grace</name></data>'],
      ['application/json', '{"name":"Grace"}'],
      ['application/octet-stream', 'binary'],
    ].forEach(([type, body]) => {
      it(`offers ${type} content for download`, async () => {
        const { link, content, events } = await download(type, body);
        expect(link.name).to.equal('file.out');
        expect(content).to.equal(body);
        expect(events.map(e => e.name)).to.deep.equal(['submit-done']);
        expect(document.querySelector('[download]')).to.not.exist;
      });
    });

    it('leaves other download links of the page alone', async () => {
      const own = document.createElement('div');
      own.innerHTML = '<a download href="#mine">mine</a>';
      document.body.append(own);
      const { events } = await download('text/plain', 'x');
      expect(own.querySelector('a')).to.exist;
      expect(events.map(e => e.name)).to.deep.equal(['submit-done']);
      own.remove();
    });
  });

  describe('replace="all"', () => {
    it('opens a response in a new window', async () => {
      respond = () => reply('<data/>', 'application/xml');
      let written = '';
      sinon.stub(window, 'open').returns({
        document: { write: text => (written += text), close: () => {} },
      });
      const { submission } = await submissionFixture(
        'url="submission-test" method="get" replace="all" target="_blank"',
      );
      await submission.submit();
      expect(written).to.equal('<pre>&lt;data/&gt;</pre>');
    });
  });

  describe('localStore', () => {
    const url = 'url="localStore:submission-test"';

    it('stores, reads and deletes data', async () => {
      const { el, root } = await submissionFixture(`${url} method="post" replace="none"`);
      const model = el.getModel();
      const submission = el.querySelector('#s');
      await submission.submit();
      expect(localStorage.getItem('submission-test')).to.include('Ada');

      root().querySelector('name').textContent = 'changed';
      submission.method = 'get';
      await submission.submit();
      expect(model.getDefaultContext().textContent).to.include('Ada');

      submission.method = 'delete';
      await submission.submit();
      expect(localStorage.getItem('submission-test')).to.be.null;
      expect(model.getDefaultContext().textContent).to.equal('');
    });

    it('removes consumed data', async () => {
      localStorage.setItem('submission-test', '<data><name>stored</name></data>');
      const { submission, root } = await submissionFixture(`${url} method="consume"`);
      await submission.submit();
      expect(root().textContent).to.equal('stored');
      expect(localStorage.getItem('submission-test')).to.be.null;
    });

    it('reports a missing key', async () => {
      const { submission, events } = await submissionFixture(`${url} method="get"`);
      await submission.submit();
      expect(events[0].name).to.equal('submit-error');
    });

    it('forgets the parameters of a submission', async () => {
      const { submission } = await submissionFixture(`${url} method="post" replace="none"`);
      submission.parameters.set('url', 'localStore:submission-test');
      await submission.submit();
      expect(submission.parameters.size).to.equal(0);
    });
  });
});
