import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';

import '../index.js';

async function form(markup) {
  const el = await fixture(markup);
  if (!el.ready) await oneEvent(el, 'ready');
  return el;
}

const text = (el, id) => el.querySelector(`#${id}`).textContent;

describe('variables in plain HTML', () => {
  const page = () =>
    form(`
      <fx-fore>
        <fx-model><fx-instance type="html"><data><a>1</a><items><i>x</i><i>y</i></items></data></fx-instance></fx-model>
        <p id="before">[{$w}]</p>
        <fx-var name="w" value="'lit'"></fx-var>
        <p id="sibling">{$w}</p>
        <div><section><p id="nested">{$w}</p></section></div>
        <p id="attribute" title="{$w}">x</p>
        <div>
          <fx-var name="inner" value="a"></fx-var>
          <p id="inner">{$inner}</p>
        </div>
        <p id="outside">[{$inner}]</p>
        <div>
          <fx-var name="local" value="'near'"></fx-var>
          <fx-group><p id="in-group">{$w}</p></fx-group>
        </div>
        <ul>
          <fx-repeat ref="items/*">
            <template><li class="item">{$w}-{.}</li></template>
          </fx-repeat>
        </ul>
        <fx-trigger><button>change</button><fx-setvalue ref="a">2</fx-setvalue></fx-trigger>
      </fx-fore>
    `);

  [
    ['sibling', 'lit'],
    ['nested', 'lit'],
    ['inner', '1'],
    ['in-group', 'lit'],
  ].forEach(([id, expected]) => {
    it(`shows ${expected} in #${id}`, async () => {
      const el = await page();
      await waitUntil(() => text(el, id) === expected);
    });
  });

  it('resolves them in attributes', async () => {
    const el = await page();
    await waitUntil(() => el.querySelector('#attribute').getAttribute('title') === 'lit');
  });

  it('resolves them in repeated content', async () => {
    const el = await page();
    await waitUntil(
      () => Array.from(el.querySelectorAll('.item'), li => li.textContent).join() === 'lit-x,lit-y',
    );
  });

  it('does not see a variable declared later or inside a preceding element', async () => {
    const el = await page();
    await waitUntil(() => text(el, 'sibling') === 'lit');
    expect(text(el, 'before')).to.equal('[]');
    expect(text(el, 'outside')).to.equal('[]');
  });

  it('follows changes of the data', async () => {
    const el = await page();
    await waitUntil(() => text(el, 'inner') === '1');
    el.querySelector('fx-trigger button').click();
    await waitUntil(() => text(el, 'inner') === '2');
  });

  it('prefers the nearest declaration in a nested form', async () => {
    const el = await form(`
      <fx-fore>
        <fx-model><fx-instance type="html"><data></data></fx-instance></fx-model>
        <fx-var name="w" value="'outer'"></fx-var>
        <fx-group>
          <fx-fore id="nested">
            <fx-model><fx-instance type="html"><data></data></fx-instance></fx-model>
            <p id="inherited">{$w}</p>
            <fx-var name="w" value="'inner'"></fx-var>
            <p id="own">{$w}</p>
          </fx-fore>
        </fx-group>
        <p id="parent">{$w}</p>
      </fx-fore>
    `);
    await waitUntil(() => text(el, 'own') === 'inner', 'own');
    await waitUntil(() => text(el, 'parent') === 'outer', 'parent');
    expect(text(el, 'inherited')).to.equal('outer');
  });

  it('looks into JSON data through a variable', async () => {
    const el = await form(`
      <fx-fore>
        <fx-model><fx-instance type="json">{"ui": {"query": "drama"}}</fx-instance></fx-model>
        <fx-var name="u" value="?ui"></fx-var>
        <p id="t">{$u?query}</p>
      </fx-fore>
    `);
    await waitUntil(() => text(el, 't') === 'drama');
  });
});
