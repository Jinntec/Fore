// XForms: readonly is a property of the data, actions have no effect on readonly nodes. Only
// `calculate` writes to them.
import { fixtureSync, html, oneEvent } from '@open-wc/testing';
import { expect } from 'vitest';
import '../index.js';

/** runs the actions on a fresh form and returns the default instance */
async function run(actions) {
  const el = await fixtureSync(html`<div></div>`);
  el.innerHTML = `
    <fx-fore>
      <fx-model>
        <fx-instance type="html"><data><a>1</a><c></c><r k="old">x</r><group><n>true</n></group>
          <list><item>1</item></list><free>y</free></data></fx-instance>
        <fx-instance id="json" type="json">{"locked": {"v": 1, "rows": [1]}}</fx-instance>
        <fx-bind ref="c" calculate="../a"></fx-bind>
        <fx-bind ref="r" readonly="true()"></fx-bind>
        <fx-bind ref="group" readonly="true()"></fx-bind>
        <fx-bind ref="list" readonly="true()"></fx-bind>
        <fx-bind ref="instance('json')?locked" readonly="true()"></fx-bind>
      </fx-model>
      <fx-trigger><button>go</button>${actions}</fx-trigger>
    </fx-fore>`;
  const fore = el.querySelector('fx-fore');
  await oneEvent(fore, 'ready');
  await fore.querySelector('fx-trigger').performActions();
  await new Promise(resolve => setTimeout(resolve, 100));
  const model = fore.getModel();
  const data = model.getDefaultContext();
  return {
    fore,
    data,
    text: name => data.querySelector(name).textContent,
    json: () => model.getInstance('json').getInstanceData(),
  };
}

describe('actions on readonly nodes', () => {
  it('fx-setvalue has no effect on a calculated node', async () => {
    const { text } = await run(`<fx-setvalue ref="c" value="'typed'"></fx-setvalue>`);
    expect(text('c')).to.equal('1');
  });

  it('fx-setvalue has no effect on a readonly node or below one', async () => {
    const { text } = await run(`
      <fx-setvalue ref="r" value="'typed'"></fx-setvalue>
      <fx-setvalue ref="r/@k" value="'typed'"></fx-setvalue>
      <fx-setvalue ref="group/n" value="'typed'"></fx-setvalue>
      <fx-setvalue ref="free" value="'typed'"></fx-setvalue>`);
    expect(text('r')).to.equal('x');
    expect(text('n')).to.equal('true');
    expect(text('free')).to.equal('typed');
  });

  it('fx-toggleboolean has no effect', async () => {
    const { text } = await run(`<fx-toggleboolean ref="group/n"></fx-toggleboolean>`);
    expect(text('n')).to.equal('true');
  });

  it('fx-setattribute neither changes nor adds attributes', async () => {
    const { data } = await run(`
      <fx-setattribute ref="r" name="k" value="'new'"></fx-setattribute>
      <fx-setattribute ref="group/n" name="m" value="'new'"></fx-setattribute>`);
    expect(data.querySelector('r').getAttribute('k')).to.equal('old');
    expect(data.querySelector('n').hasAttribute('m')).to.equal(false);
  });

  it('fx-replace replaces no readonly node', async () => {
    const { data } = await run(`<fx-replace ref="group/n" with="instance()/free"></fx-replace>`);
    expect(data.querySelector('group > n')).to.exist;
    expect(data.querySelector('group > free')).to.not.exist;
  });

  it('fx-insert and fx-insertchild add nothing to a readonly node', async () => {
    const { data } = await run(`
      <fx-insert ref="list/item"></fx-insert>
      <fx-insert ref="list/item" position="before"></fx-insert>
      <fx-insert context="list" origin="instance()/free"></fx-insert>
      <fx-insertchild parent="group" child="added"></fx-insertchild>
      <fx-insert context="group" ref="missing" origin="instance()/free"></fx-insert>`);
    expect(data.querySelector('list').children).to.have.length(1);
    expect(data.querySelector('group').children).to.have.length(1);
  });

  it('fx-delete removes nothing from a readonly node', async () => {
    const { data } = await run(`<fx-delete ref="list/item"></fx-delete>`);
    expect(data.querySelector('list').children).to.have.length(1);
  });

  it('the same holds on JSON instances', async () => {
    const { json } = await run(`
      <fx-setvalue ref="instance('json')?locked?v" value="2"></fx-setvalue>
      <fx-insert ref="instance('json')?locked?rows"></fx-insert>
      <fx-delete ref="instance('json')?locked?rows?1"></fx-delete>`);
    expect(json().locked).to.deep.equal({ v: 1, rows: [1] });
  });

  it('lets calculate go on writing', async () => {
    const { text } = await run(`<fx-setvalue ref="a" value="'2'"></fx-setvalue>`);
    expect(text('c')).to.equal('2');
  });
});
