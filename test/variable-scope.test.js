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

describe('variables in Fore elements', () => {
  const page = () =>
    form(`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"><data><items><i>x</i></items></data></fx-instance>
          <fx-var name="model" value="'from the model'"></fx-var>
        </fx-model>
        <fx-output id="o-before" value="$w"></fx-output>
        <fx-var name="w" value="'lit'"></fx-var>
        <fx-output id="o-after" value="$w"></fx-output>
        <fx-output id="o-model" value="$model"></fx-output>
        <div>
          <fx-var name="inner" value="'in'"></fx-var>
          <fx-output id="o-inside" value="$inner"></fx-output>
        </div>
        <fx-group>
          <fx-var name="grouped" value="'g'"></fx-var>
          <p id="p-grouped">{$grouped}</p>
        </fx-group>
        <fx-output id="o-outside" value="$inner"></fx-output>
        <fx-repeat ref="items/i">
          <template>
            <fx-output class="early" value="$item"></fx-output>
            <fx-var name="item" value="concat($w, '-', .)"></fx-var>
            <div><fx-output class="late" value="$item"></fx-output></div>
          </template>
        </fx-repeat>
      </fx-fore>
    `);

  const value = (el, selector) => el.querySelector(selector).value || '';

  it('sees what precedes it', async () => {
    const el = await page();
    await waitUntil(() => value(el, '#o-after') === 'lit', 'after');
    await waitUntil(() => value(el, '#o-model') === 'from the model', 'model');
    await waitUntil(() => value(el, '#o-inside') === 'in', 'inside');
    await waitUntil(() => text(el, 'p-grouped') === 'g', 'plain HTML in a group');
    await waitUntil(() => value(el, '.late') === 'lit-x', 'repeat');
  });

  it('does not see what is declared later or inside a preceding element', async () => {
    const el = await page();
    await waitUntil(() => value(el, '.late') === 'lit-x');
    expect(value(el, '#o-before')).to.equal('');
    expect(value(el, '#o-outside')).to.equal('');
    expect(value(el, '.early')).to.equal('');
  });

  it('resolves variables in text directly in the form', async () => {
    const el = await form(`
      <fx-fore><fx-model><fx-instance type="html"><data></data></fx-instance></fx-model>[{$w}]<fx-var name="w" value="'lit'"></fx-var>({$w})</fx-fore>
    `);
    await waitUntil(() => el.textContent.includes('(lit)'));
    expect(el.textContent).to.contain('[]');
  });
});
