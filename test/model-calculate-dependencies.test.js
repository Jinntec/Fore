import { fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';

const settle = () => new Promise(resolve => setTimeout(resolve, 50));

async function setup(data, binds, actions) {
  const triggers = Object.entries(actions)
    .map(([id, [ref, value]]) => {
      const action = `<fx-setvalue ref="${ref}" value="'${value}'"></fx-setvalue>`;
      return `<fx-trigger><button id="${id}">${id}</button>${action}</fx-trigger>`;
    })
    .join('');
  const el = fixtureSync(`
    <fx-fore>
      <fx-model><fx-instance type="html"><data>${data}</data></fx-instance>${binds}</fx-model>
      ${triggers}
    </fx-fore>
  `);
  const errors = [];
  el.addEventListener('error', e => errors.push(e.detail.message));
  await oneEvent(el, 'ready');
  const instance = el.querySelector('fx-model').getDefaultInstance().instanceData;
  return {
    errors,
    value: name => instance.querySelector(name).textContent,
    click: async id => {
      el.querySelector(`#${id}`).click();
      await settle();
    },
  };
}

describe('dependencies of computed facets', () => {
  it('follow the branch an expression takes', async () => {
    const form = await setup(
      '<a>no</a><b>b1</b><c>c1</c><r></r><s></s>',
      `<fx-bind ref="r" calculate="if (../a = 'yes') then string(../b) else string(../c)"></fx-bind>
       <fx-bind ref="s" calculate="string(../a = 'yes' and ../b = 'b2')"></fx-bind>`,
      { a: ['a', 'yes'], b: ['b', 'b2'] },
    );
    expect([form.value('r'), form.value('s')]).to.deep.equal(['c1', 'false']);
    await form.click('a');
    expect([form.value('r'), form.value('s')]).to.deep.equal(['b1', 'false']);
    await form.click('b');
    expect([form.value('r'), form.value('s')]).to.deep.equal(['b2', 'true']);
  });

  it('are computed in order when a new branch reads a calculated node', async () => {
    const form = await setup(
      '<a>no</a><n>1</n><late></late><r></r>',
      `<fx-bind ref="r" calculate="if (../a = 'yes') then string(../late) else 'off'"></fx-bind>
       <fx-bind ref="late" calculate="concat('n=', ../n)"></fx-bind>`,
      { a: ['a', 'yes'], n: ['n', '2'] },
    );
    await form.click('a');
    expect(form.value('r')).to.equal('n=1');
    await form.click('n');
    expect(form.value('r')).to.equal('n=2');
  });

  it('do not turn alternating references into a cycle', async () => {
    const form = await setup(
      '<m>x</m><x></x><y></y>',
      `<fx-bind ref="x" calculate="if (../m = 'x') then string(../y) else 'x'"></fx-bind>
       <fx-bind ref="y" calculate="if (../m = 'y') then string(../x) else 'y'"></fx-bind>`,
      { flip: ['m', 'y'], back: ['m', 'x'] },
    );
    expect([form.value('x'), form.value('y')]).to.deep.equal(['y', 'y']);
    await form.click('flip');
    expect([form.value('x'), form.value('y')]).to.deep.equal(['x', 'x']);
    await form.click('back');
    expect([form.value('x'), form.value('y')]).to.deep.equal(['y', 'y']);
    expect(form.errors).to.deep.equal([]);
  });

  it('are collected without reporting errors for values not calculated yet', async () => {
    const form = await setup(
      '<total></total><note></note>',
      `<fx-bind ref="total" calculate="25"></fx-bind>
       <fx-bind ref="note" relevant="../total > 20"></fx-bind>`,
      {},
    );
    expect(form.errors).to.deep.equal([]);
  });

  it('a calculate selecting a node takes its string value', async () => {
    const form = await setup(
      '<a>hello</a><r></r>',
      '<fx-bind ref="r" calculate="../a"></fx-bind>',
      {},
    );
    expect(form.value('r')).to.equal('hello');
  });
});
