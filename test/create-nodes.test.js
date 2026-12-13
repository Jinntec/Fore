import { html, fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';

describe('create-nodes', () => {
  it('works for a simple case', async () => {
    const el = await fixtureSync(html`
      <fx-fore create-nodes>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <greeting>Hello!</greeting>
            </data>
          </fx-instance>
          <fx-group ref=".">
            <fx-control ref="greeting"></fx-control>
            <fx-control ref="new-greeting"></fx-control>
          </fx-group>
        </fx-model>
      </fx-fore>
    `);

    //      await elementUpdated(el);
    await oneEvent(el, 'ready');

    const inst = document.querySelector('fx-instance');

    expect(inst.instanceData.documentElement.outerHTML.replace(/\s/g, '')).to.equal(
      `<data xmlns="http://www.w3.org/1999/xhtml">
        <greeting>Hello!</greeting>
        <new-greeting></new-greeting>
      </data>`.replace(/\s/g, ''),
    );
  });

  it('does not create nodes for elements with no-create', async () => {
    const el = await fixtureSync(html`
      <fx-fore create-nodes>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <greeting>Hello!</greeting>
            </data>
          </fx-instance>
        </fx-model>
        <fx-group ref=".">
          <fx-control ref="greeting"></fx-control>
          <fx-control ref="skipped" no-create></fx-control>
          <fx-repeat ref="items/item" no-create>
            <template><fx-control ref="."></fx-control></template>
          </fx-repeat>
          <fx-group ref="optional" no-create>
            <fx-control ref="child"></fx-control>
          </fx-group>
          <fx-control ref="created"></fx-control>
        </fx-group>
      </fx-fore>
    `);

    await oneEvent(el, 'ready');

    const inst = document.querySelector('fx-instance');
    expect(inst.instanceData.documentElement.outerHTML.replace(/\s/g, '')).to.equal(
      `<data xmlns="http://www.w3.org/1999/xhtml">
        <greeting>Hello!</greeting>
        <created></created>
      </data>`.replace(/\s/g, ''),
    );
  });

  it('ignores "." expressions since they are not steps in our case', async () => {
    const el = await fixtureSync(html`
      <fx-fore create-nodes>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <greeting>Hello!</greeting>
            </data>
          </fx-instance>
          <fx-group ref=".">
            <fx-control ref="greeting"></fx-control>
            <fx-control ref="./new-greeting/."></fx-control>
          </fx-group>
        </fx-model>
      </fx-fore>
    `);

    //      await elementUpdated(el);
    await oneEvent(el, 'ready');

    const inst = document.querySelector('fx-instance');

    expect(inst.instanceData.documentElement.outerHTML.replace(/\s/g, '')).to.equal(
      `<data xmlns="http://www.w3.org/1999/xhtml">
        <greeting>Hello!</greeting>
        <new-greeting></new-greeting>
      </data>`.replace(/\s/g, ''),
    );
  });

  it('works for a complex case', async () => {
    const el = await fixtureSync(html`
      <fx-fore create-nodes>
        <fx-model>
          <fx-instance type="html">
            <data>
              <root>
                <foo>FOO</foo>
                <bar>BAR</bar>
              </root>
            </data>
          </fx-instance>
        </fx-model>

        <fx-group ref="root">
          <fx-control ref="foo">
            <label>I'm here from the get-go</label>
          </fx-control>
          <fx-control ref="baz">
            <label>Not there initially, but will be created!</label>
          </fx-control>
          <fx-control ref="bar">
            <label>I'm here from the get-go</label>
          </fx-control>
          <fx-control ref="new-element[@role='special']">
            <label
              >Not there initially, but will be created! With the attribute set to "{@role}"
              ~~</label
            >
          </fx-control>
          <fx-control ref="newest-element[@role='special']/extra-special[@specialness='extreme']">
            <label
              >Not there initially, but will be created! With the attribute, and a child! The
              attributes are set to {ancestor-or-self::*/@*/(name() || "=" || .)} ~~</label
            >
          </fx-control>
          <fx-group ref="a/very/deep[@path='here']">
            <fx-control ref="and/now[@i='map']/to/@anAttribute"
              ><label>And this nests ina group, and addresses an attribute!</label></fx-control
            >
          </fx-group>
        </fx-group>
      </fx-fore>
    `);

    //      await elementUpdated(el);
    await oneEvent(el, 'ready');

    const inst = document.querySelector('fx-instance');

    expect(inst.instanceData.documentElement.outerHTML.replace(/\s/g, '')).to.equal(
      `<data xmlns="http://www.w3.org/1999/xhtml">
        <root>
          <foo>FOO</foo>
          <baz></baz>
          <bar>BAR</bar>
          <new-element role="special"></new-element>
          <newest-element role="special">
            <extra-special specialness="extreme"></extra-special>
          </newest-element>
          <a>
            <very>
              <deep path="here">
                <and>
                  <now i="map"><to anAttribute=""></to></now>
                </and>
              </deep>
            </very>
          </a>
        </root>
      </data>`.replace(/\s/g, ''),
    );
  });

  it('uses binds to choose between positions', async () => {
    const el = fixtureSync(html`
      <fx-fore create-nodes>
        <fx-model>
          <fx-instance type="html">
            <data>
              <root>
                <foo>FOO</foo>
                <bar>BAR</bar>
              </root>
            </data>
          </fx-instance>
          s
          <fx-bind ref="root">
            <fx-bind ref="foo"></fx-bind>
            <fx-bind ref="baz"></fx-bind>
            <fx-bind ref="between-baz-and-bar"></fx-bind>
            <fx-bind ref="bar"></fx-bind>
            <fx-bind ref="new-element"></fx-bind>
          </fx-bind>
        </fx-model>

        <fx-group ref="root">
          <fx-control ref="foo"></fx-control>
          <fx-control ref="baz"></fx-control>
          <fx-control ref="bar"></fx-control>
          <fx-control ref="new-element[@role='special']"></fx-control>
          <fx-control ref="newest-element[@role='special']/extra-special[@specialness='extreme']">
          </fx-control>
          <fx-group ref="a/very/deep[@path='here']">
            <fx-control ref="and/now[@i='map']/to/@anAttribute"></fx-control>
          </fx-group>
          <fx-control ref="between-baz-and-bar"></fx-control>
        </fx-group>
      </fx-fore>
    `);

    await oneEvent(el, 'ready');

    const inst = document.querySelector('fx-instance');

    expect(inst.instanceData.documentElement.outerHTML.replace(/\s/g, '')).to.equal(
      `<data xmlns="http://www.w3.org/1999/xhtml">
        <root>
          <foo>FOO</foo>
          <baz></baz>
          <between-baz-and-bar></between-baz-and-bar>
          <bar>BAR</bar>
          <new-element role="special"></new-element>
          <newest-element role="special">
            <extra-special specialness="extreme"></extra-special>
          </newest-element>
          <a>
            <very>
              <deep path="here">
                <and>
                  <now i="map">
                    <to anAttribute=""></to>
                  </now>
                </and>
              </deep>
            </very>
          </a>
        </root>
      </data>`.replace(/\s/g, ''),
    );
  });

  it('accepts binds starting at the documentelement', async () => {
    const el = fixtureSync(html`
      <fx-fore create-nodes>
        <fx-model>
          <fx-instance src="/test/foobar.xml"></fx-instance>

          <fx-bind ref="root"></fx-bind>
          <fx-bind ref="foo"></fx-bind>
          <fx-bind ref="bar"></fx-bind>
        </fx-model>

        <fx-group ref=".">
          <fx-control ref="baz"></fx-control>
          <fx-control ref="foo"></fx-control>
          <fx-control ref="bar"></fx-control>
        </fx-group>
      </fx-fore>
    `);

    await oneEvent(el, 'ready');

    const inst = document.querySelector('fx-instance');

    expect(inst.instanceData.documentElement.outerHTML.replace(/\s/g, '')).to.equal(
      `<root>
        <foo>FOO</foo>
        <bar />
        <baz>BAZ</baz>
      </root>`.replace(/\s/g, ''),
    );
  });

  it('creates new nodes in the default namespace of a real xml document', async () => {
    const el = fixtureSync(html`
      <fx-fore create-nodes>
        <fx-model>
          <fx-instance
            xpath-default-namespace="http://example.org/categories"
            src="/test/data-src-categories.xml"
          ></fx-instance>
        </fx-model>

        <fx-group ref=".">
          <fx-control ref="category[1]"></fx-control>
          <fx-control ref="description"></fx-control>
        </fx-group>
      </fx-fore>
    `);

    await oneEvent(el, 'ready');

    const inst = document.querySelector('fx-instance');
    const root = inst.instanceData.documentElement;

    expect(root.namespaceURI).to.equal('http://example.org/categories');
    expect(
      root.getElementsByTagNameNS('http://example.org/categories', 'category').length,
    ).to.equal(2);

    const description = root.getElementsByTagNameNS(
      'http://example.org/categories',
      'description',
    )[0];
    expect(description).to.exist;
    expect(description.namespaceURI).to.equal('http://example.org/categories');
  });

  it('Does not panic when a repeat over strings is near the controls', async () => {
    const el = fixtureSync(html`
      <fx-fore create-nodes>
        <fx-model>
          <fx-instance src="/test/foobar.xml"></fx-instance>

          <fx-bind ref="root"></fx-bind>
          <fx-bind ref="foo"></fx-bind>
          <fx-bind ref="bar"></fx-bind>
        </fx-model>

        <fx-repeat ref="('a', 'b', 'c')">
          <template>
            <fx-output ref="."></fx-output>
          </template>
        </fx-repeat>

        <fx-group ref=".">
          <fx-control ref="baz"></fx-control>
          <fx-control ref="foo"></fx-control>
          <fx-control ref="bar"></fx-control>
        </fx-group>
      </fx-fore>
    `);

    await oneEvent(el, 'ready');

    const inst = document.querySelector('fx-instance');

    expect(inst.instanceData.documentElement.outerHTML.replace(/\s/g, '')).to.equal(
      `<root>
        <foo>FOO</foo>
        <bar />
        <baz>BAZ</baz>
      </root>`.replace(/\s/g, ''),
    );
  });

  it('creates *:gender/@value for a practitioner loaded from external xml', async () => {
    const el = fixtureSync(html`
      <fx-fore create-nodes xmlns:fhir="http://hl7.org/fhir" id="fx-practitioner-edit" role="form">
        <fx-model>
          <fx-instance src="/test/data/practitioner.xml"></fx-instance>

          <fx-instance id="i-datatypes" type="html">
            <data>
              <gender value="">
                <code value="male" label="male"></code>
                <code value="female" label="female"></code>
              </gender>
            </data>
          </fx-instance>
        </fx-model>

        <fx-group ref="instance()">
          <fieldset id="practitioner-edit">
            <legend>
              <label>Practitioner</label>
            </legend>

            <fx-control id="tce-gender" ref="*:gender/@value">
              <label>Geschlecht</label>
              <select class="widget" ref="instance('i-datatypes')/gender/code">
                <template>
                  <option value="{@value}">{@label}</option>
                </template>
              </select>
            </fx-control>
          </fieldset>
        </fx-group>
      </fx-fore>
    `);

    await oneEvent(el, 'ready');

    const inst = el.querySelector('fx-instance');
    const practitioner = inst.instanceData.documentElement;

    expect(practitioner.localName).to.equal('Practitioner');
    expect(practitioner.namespaceURI).to.equal('http://hl7.org/fhir');

    const gender = practitioner.getElementsByTagNameNS('http://hl7.org/fhir', 'gender')[0];
    expect(gender).to.exist;
    expect(gender.getAttribute('value')).to.equal('');

    const control = el.querySelector('#tce-gender');
    expect(control).to.exist;

    const modelItem = control.getModelItem();
    expect(modelItem).to.exist;
    expect(modelItem.node).to.exist;
    expect(modelItem.node.nodeType).to.equal(Node.ATTRIBUTE_NODE);
    expect(modelItem.node.name).to.equal('value');
    expect(modelItem.node.ownerElement.localName).to.equal('gender');
    expect(modelItem.node.ownerElement.namespaceURI).to.equal('http://hl7.org/fhir');
  });

  it('skips controls with unresolvable refs instead of throwing', async () => {
    const el = fixtureSync(html`
      <fx-fore
        create-nodes
        xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
      >
        <fx-model>
          <fx-instance type="xml"></fx-instance>
        </fx-model>

        <fx-group ref=".">
          <fx-control ref="cbc:ID"></fx-control>
          <fx-control ref="unknown-ns:SomeElement"></fx-control>
          <fx-control ref="cbc:Note"></fx-control>
        </fx-group>
      </fx-fore>
    `);

    await oneEvent(el, 'ready');

    const inst = el.querySelector('fx-instance');
    const root = inst.instanceData.documentElement;

    const cbcNs = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';
    expect(root.getElementsByTagNameNS(cbcNs, 'ID')).to.have.length(1);
    expect(root.getElementsByTagNameNS(cbcNs, 'Note')).to.have.length(1);
  });

  it('works for a exotic case', async () => {
    const el = await fixtureSync(html`
      <fx-fore create-nodes>
        <fx-model id="model1">
          <fx-instance type="html">
            <data></data>
          </fx-instance>
          <fx-group ref=".">
            <fx-control ref="a[@href='http://foobar.com/baz']"></fx-control>
          </fx-group>
        </fx-model>
      </fx-fore>
    `);

    //      await elementUpdated(el);
    await oneEvent(el, 'ready');

    const inst = document.querySelector('fx-instance');

    const elem = inst.instanceData.documentElement.firstElementChild;
    expect(elem.nodeName).to.equal('a');
    expect(elem.hasAttribute('href')).to.be.true;
  });
});
