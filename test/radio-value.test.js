import { html, fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';

describe('radio buttons', () => {
  const form = value => {
    const instance = document.createElement('fx-instance');
    instance.setAttribute('type', 'html');
    instance.innerHTML = `<data><size>${value}</size></data>`;
    return html`
      <fx-fore>
        <fx-model>${instance}</fx-model>
        <fx-control ref="size">
          <fx-items>
            <label><input type="radio" name="size" value="small" /> small</label>
            <label><input type="radio" name="size" value="very large" /> very large</label>
          </fx-items>
        </fx-control>
      </fx-fore>
    `;
  };

  const checked = el => [...el.querySelectorAll('input')].filter(i => i.checked).map(i => i.value);

  it('loads a form whose value is still empty', async () => {
    const el = fixtureSync(form(''));
    await oneEvent(el, 'ready');
    expect(checked(el)).to.deep.equal([]);
  });

  it('checks the radio of a value with a space in it', async () => {
    const el = fixtureSync(form('very large'));
    await oneEvent(el, 'ready');
    expect(checked(el)).to.deep.equal(['very large']);
  });
});
