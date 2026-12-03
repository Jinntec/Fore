/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';
import sinon from 'sinon';

import '../index.js';

async function uploadFixture({ bind = '', attributes = '' } = {}) {
  const el = await fixture(`
    <fx-fore>
      <fx-model>
        <fx-instance type="html">
          <data>
            <file name="" mediatype="">old</file>
          </data>
        </fx-instance>
        ${bind}
      </fx-model>
      <fx-upload ref="file" ${attributes}></fx-upload>
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  const upload = el.querySelector('fx-upload');
  const input = upload.shadowRoot.querySelector('input[type="file"]');
  const node = () => el.getModel().getDefaultContext().querySelector('file');
  return { el, upload, input, node };
}

function choose(input, ...files) {
  const transfer = new DataTransfer();
  files.forEach(file => transfer.items.add(file));
  input.files = transfer.files;
  input.dispatchEvent(new Event('change'));
}

const file = (content, name, type) => new File([content], name, { type });
const named = 'filename="@name" mimetype="@mediatype"';

describe('fx-upload', () => {
  afterEach(() => sinon.restore());

  it('passes the accept attribute on to the file input', async () => {
    const { input } = await uploadFixture({ attributes: 'accept="application/pdf"' });
    expect(input.getAttribute('accept')).to.equal('application/pdf');
  });

  it('stores text as a CDATA section, with the name and type of the file', async () => {
    const { input, node } = await uploadFixture({ attributes: named });
    choose(input, file('a < b', 'notes.txt', 'text/plain'));
    await waitUntil(() => node().textContent === 'a < b');
    expect(node().firstChild.nodeType).to.equal(Node.CDATA_SECTION_NODE);
    expect(node().getAttribute('name')).to.equal('notes.txt');
    expect(node().getAttribute('mediatype')).to.equal('text/plain');
  });

  it('stores binary content as base64', async () => {
    const { input, node } = await uploadFixture();
    choose(input, file('abc', 'a.bin', 'application/octet-stream'));
    await waitUntil(() => node().textContent === btoa('abc'));
  });

  ['application/xml', 'text/xml', 'image/svg+xml'].forEach(type => {
    it(`inserts ${type} content as elements`, async () => {
      const { input, node } = await uploadFixture();
      choose(input, file('<root><child>x</child></root>', 'a.xml', type));
      await waitUntil(() => node().firstElementChild);
      expect(node().firstElementChild.localName).to.equal('root');
      expect(node().textContent).to.equal('x');
    });
  });

  it('reports XML that cannot be parsed and keeps the data', async () => {
    const { upload, input, node } = await uploadFixture();
    const error = oneEvent(upload, 'error');
    choose(input, file('<root>', 'broken.xml', 'application/xml'));
    expect((await error).detail.message).to.include('broken.xml');
    expect(node().textContent).to.equal('old');
  });

  it('announces the new value', async () => {
    const { upload, input } = await uploadFixture();
    const changed = oneEvent(upload, 'value-changed');
    choose(input, file('new', 'a.txt', 'text/plain'));
    expect((await changed).detail.value).to.equal('new');
  });

  it('does not change a readonly node, its name or its type', async () => {
    const warn = sinon.spy(console, 'warn');
    const { input, node } = await uploadFixture({
      bind: '<fx-bind ref="file" readonly="true()"></fx-bind>',
      attributes: named,
    });
    choose(input, file('new', 'a.txt', 'text/plain'));
    await waitUntil(() => warn.calledWithMatch('readonly'));
    expect(node().textContent).to.equal('old');
    expect(node().getAttribute('name')).to.equal('');
    expect(node().getAttribute('mediatype')).to.equal('');
  });

  it('does nothing if the file selection is cancelled', async () => {
    const { upload, node } = await uploadFixture();
    await upload._importUploadedContent({ target: { files: [] } });
    expect(node().textContent).to.equal('old');
  });
});
