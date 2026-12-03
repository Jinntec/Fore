/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent } from '@open-wc/testing';

import '../index.js';

describe('fx-hint', () => {
  it('shows its content', async () => {
    const el = await fixture(`
      <fx-fore>
        <fx-model></fx-model>
        <fx-hint>a hint</fx-hint>
      </fx-fore>
    `);
    if (!el.ready) await oneEvent(el, 'ready');
    const hint = el.querySelector('fx-hint');
    expect(hint.constructor.styles).to.include('font-style: italic');
    expect(hint.render()).to.include('<slot>');
    expect(hint.textContent).to.equal('a hint');
  });
});
