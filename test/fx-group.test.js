/* eslint-disable no-unused-expressions */
import { fixture, expect, oneEvent, waitUntil } from '@open-wc/testing';

import '../index.js';

async function groupFixture(group) {
  const el = await fixture(`
    <fx-fore>
      <fx-model>
        <fx-instance type="html">
          <data>
            <person><name>Ada</name></person>
          </data>
        </fx-instance>
      </fx-model>
      ${group}
    </fx-fore>
  `);
  if (!el.ready) await oneEvent(el, 'ready');
  return { el, group: el.querySelector('fx-group') };
}

const content = '<fx-output ref="name"></fx-output>';

describe('fx-group', () => {
  it('is a group for assistive technology', async () => {
    const { group } = await groupFixture(`<fx-group ref="person">${content}</fx-group>`);
    expect(group.getAttribute('role')).to.equal('group');
  });

  it('gives its children their context', async () => {
    const { group } = await groupFixture(`<fx-group ref="person">${content}</fx-group>`);
    await waitUntil(() => group.querySelector('fx-output').value === 'Ada');
  });

  it('shows an on-demand group when it is activated', async () => {
    const { group } = await groupFixture(`<fx-group ref="person" on-demand>${content}</fx-group>`);
    const shown = oneEvent(group, 'show-group');
    group.activate();
    await shown;
    expect(group.hasAttribute('on-demand')).to.be.false;
    expect(group.style.display).to.equal('');
    await waitUntil(() => group.querySelector('fx-output').value === 'Ada');
  });

  it('can be activated without a ref', async () => {
    const { group } = await groupFixture('<fx-group on-demand><p>more</p></fx-group>');
    const shown = oneEvent(group, 'show-group');
    group.activate();
    await shown;
    expect(group.hasAttribute('on-demand')).to.be.false;
  });
});
