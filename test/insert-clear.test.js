/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';
import { emptied } from '../src/model/emptied.js';

describe('fx-insert without keep-values on XML', () => {
  it('empties the clone but keeps its elements and attributes', async () => {
    const el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data>
              <item id="1">
                <name lang="en">a</name>
                <price><amount currency="EUR">2</amount></price>
                <tag>x</tag>
                <tag>y</tag>
              </item>
            </data>
          </fx-instance>
        </fx-model>
        <fx-trigger><button>+</button><fx-insert ref="item"></fx-insert></fx-trigger>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
    await el.querySelector('fx-trigger').performActions();

    const [original, inserted] = el.getModel().getDefaultContext().querySelectorAll('item');
    const names = node => Array.from(node.querySelectorAll('*'), n => n.localName);
    const values = node =>
      Array.from([node, ...node.querySelectorAll('*')], n =>
        Array.from(n.attributes, a => a.value),
      ).flat();

    expect(names(inserted)).to.deep.equal(names(original));
    expect(inserted.textContent).to.equal('');
    expect(values(inserted)).to.deep.equal(['', '', '']);
    expect(original.querySelector('amount').textContent).to.equal('2');
    expect(values(original)).to.deep.equal(['1', 'en', 'EUR']);
  });

  it('keeps namespace declarations', () => {
    const doc = new DOMParser().parseFromString(
      '<item xmlns:p="urn:p" p:a="1"><p:name>n<![CDATA[c]]></p:name></item>',
      'application/xml',
    );
    const clone = doc.documentElement.cloneNode(true);
    emptied(clone);
    expect(new XMLSerializer().serializeToString(clone)).to.equal(
      '<item xmlns:p="urn:p" p:a=""><p:name/></item>',
    );
  });
});
