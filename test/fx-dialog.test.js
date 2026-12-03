/* eslint-disable no-unused-expressions */
import { html, fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';

import '../index.js';

async function dialogFixture() {
  const el = await fixture(html`
    <fx-fore>
      <fx-model></fx-model>
      <fx-trigger id="open">
        <button>open</button>
        <fx-show dialog="dlg"></fx-show>
      </fx-trigger>
      <fx-dialog id="dlg">
        <a class="close-dialog" href="#">&times;</a>
        <fx-trigger id="close">
          <button>close</button>
          <fx-hide dialog="dlg"></fx-hide>
        </fx-trigger>
      </fx-dialog>
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  return { el, dialog: el.querySelector('#dlg') };
}

const pressKey = key => window.dispatchEvent(new KeyboardEvent('keyup', { key }));
const isShown = dialog => dialog.classList.contains('show');

describe('fx-dialog', () => {
  it('is a dialog for assistive technology', async () => {
    const { dialog } = await dialogFixture();
    expect(dialog.getAttribute('role')).to.equal('dialog');
  });

  it('opens with fx-show and closes with fx-hide', async () => {
    const { el, dialog } = await dialogFixture();
    el.querySelector('#open button').click();
    await waitUntil(() => isShown(dialog));
    el.querySelector('#close button').click();
    await waitUntil(() => !isShown(dialog));
  });

  it('closes with its close button', async () => {
    const { dialog } = await dialogFixture();
    dialog.showModal();
    dialog.querySelector('.close-dialog').click();
    expect(isShown(dialog)).to.be.false;
  });

  it('closes on Escape, also after other keys were pressed', async () => {
    const { dialog } = await dialogFixture();
    dialog.showModal();
    pressKey('a');
    expect(isShown(dialog)).to.be.true;
    pressKey('Escape');
    await waitUntil(() => !isShown(dialog));
  });

  it('stops listening for Escape once it is closed', async () => {
    const { dialog } = await dialogFixture();
    dialog.showModal();
    await dialog.close();
    dialog.classList.add('show');
    pressKey('Escape');
    await new Promise(resolve => setTimeout(resolve, 600));
    expect(isShown(dialog)).to.be.true;
  });
});
