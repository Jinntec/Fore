/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';

// Issue #380: an XML instance loaded via @src has no namespace, so unprefixed names must still
// match when the context node belongs to an HTML-type (default) instance.
describe('XML src instance queried from an HTML instance context', () => {
  it('select ref into a no-namespace src instance lists its items', async () => {
    const el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data>
              <selected></selected>
            </data>
          </fx-instance>
          <fx-instance id="xml" src="base/test/foobar.xml"></fx-instance>
        </fx-model>
        <fx-control ref="selected">
          <select class="widget" ref="instance('xml')/*[self::foo or self::baz]">
            <template>
              <option value="{.}">{.}</option>
            </template>
          </select>
        </fx-control>
      </fx-fore>
    `);
    await oneEvent(el, 'refresh-done');
    const options = el.querySelectorAll('select option');
    expect(options.length).to.equal(2);
  });
});
