/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';
import '../tools/debug/fx-debugger.js';

function detailValue(panel, label) {
  const dt = Array.from(panel.querySelectorAll('.fx-debugger__details dt')).find(
    node => node.textContent.trim() === label,
  );

  return dt ? dt.nextElementSibling.textContent.trim() : undefined;
}

function activePanelEl(debuggerEl) {
  return debuggerEl.querySelector('.fx-debugger__panel');
}

describe('fx-debugger tests', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows an error notice when the target fx-fore cannot be resolved', async () => {
    const el = await fixtureSync(html` <fx-debugger for="does-not-exist"></fx-debugger> `);

    const notice = el.querySelector('.fx-debugger__notice--error');
    expect(notice).to.exist;
    expect(notice.textContent).to.include('Could not resolve a target');
  });

  it('resolves the target fore and shows correct top-level info in the Fore panel', async () => {
    const el = await fixtureSync(html`
      <div>
        <fx-debugger for="f1"></fx-debugger>
        <fx-fore id="f1">
          <fx-model>
            <fx-instance type="html">
              <data>
                <name>Alice</name>
              </data>
            </fx-instance>
            <fx-bind ref="name" required="true()"></fx-bind>
            <fx-submission id="save" method="post" url="#"></fx-submission>
          </fx-model>
          <fx-control ref="name"></fx-control>
        </fx-fore>
      </div>
    `);

    const fore = el.querySelector('fx-fore');
    const debuggerEl = el.querySelector('fx-debugger');

    await oneEvent(fore, 'ready');
    debuggerEl.refresh();
    debuggerEl.render();

    const panel = activePanelEl(debuggerEl);
    expect(detailValue(panel, 'ID')).to.equal('f1');
    expect(detailValue(panel, 'Ready')).to.equal('true');
    expect(detailValue(panel, 'Instances')).to.equal('1');
    expect(detailValue(panel, 'Bindings')).to.equal('1');
    expect(detailValue(panel, 'Submissions')).to.equal('1');
    expect(detailValue(panel, 'Bound elements')).to.equal('1');
  });

  it('Instances panel shows correct instance data after switching tabs', async () => {
    const el = await fixtureSync(html`
      <div>
        <fx-debugger for="f1"></fx-debugger>
        <fx-fore id="f1">
          <fx-model>
            <fx-instance type="html">
              <data>
                <name>Alice</name>
              </data>
            </fx-instance>
          </fx-model>
          <fx-control ref="name"></fx-control>
        </fx-fore>
      </div>
    `);

    const fore = el.querySelector('fx-fore');
    const debuggerEl = el.querySelector('fx-debugger');

    await oneEvent(fore, 'refresh-done');
    debuggerEl.refresh();
    debuggerEl.render();

    debuggerEl.querySelector('[data-panel="instances"]').click();

    // render() replaces the whole innerHTML on tab switch, so re-query fresh nodes.
    expect(
      debuggerEl.querySelector('[data-panel="instances"]').getAttribute('aria-selected'),
    ).to.equal('true');

    const row = debuggerEl.querySelector('.fx-debugger__panel table tbody tr');
    expect(row).to.exist;

    const cells = row.querySelectorAll('td');
    expect(cells[1].textContent.trim()).to.equal('html'); // Type
    expect(cells[4].textContent.trim()).to.equal('true'); // Has data
  });

  it('Bindings panel shows correct bind attributes', async () => {
    const el = await fixtureSync(html`
      <div>
        <fx-debugger for="f1"></fx-debugger>
        <fx-fore id="f1">
          <fx-model>
            <fx-instance type="html">
              <data>
                <name>Alice</name>
              </data>
            </fx-instance>
            <fx-bind ref="name" required="true()"></fx-bind>
          </fx-model>
          <fx-control ref="name"></fx-control>
        </fx-fore>
      </div>
    `);

    const fore = el.querySelector('fx-fore');
    const debuggerEl = el.querySelector('fx-debugger');

    await oneEvent(fore, 'refresh-done');
    debuggerEl.activePanel = 'bindings';
    debuggerEl.refresh();
    debuggerEl.render();

    const row = debuggerEl.querySelector('.fx-debugger__panel table tbody tr');
    expect(row).to.exist;

    const cells = row.querySelectorAll('td');
    expect(cells[1].textContent.trim()).to.equal('name'); // Ref
    expect(cells[6].textContent.trim()).to.equal('true()'); // Required (raw attribute value)
  });

  it('Model Items panel shows correct values and the path filter narrows results', async () => {
    const el = await fixtureSync(html`
      <div>
        <fx-debugger for="f1"></fx-debugger>
        <fx-fore id="f1">
          <fx-model>
            <fx-instance type="html">
              <data>
                <name>Alice</name>
              </data>
            </fx-instance>
          </fx-model>
          <fx-control ref="name"></fx-control>
        </fx-fore>
      </div>
    `);

    const fore = el.querySelector('fx-fore');
    const debuggerEl = el.querySelector('fx-debugger');

    await oneEvent(fore, 'refresh-done');
    debuggerEl.activePanel = 'modelItems';
    debuggerEl.refresh();
    debuggerEl.render();

    let rows = debuggerEl.querySelectorAll('.fx-debugger__panel table tbody tr');
    const values = Array.from(rows).map(row => row.querySelectorAll('td')[3].textContent.trim());
    expect(values).to.include('Alice');

    const filterInput = debuggerEl.querySelector('[data-model-items-path-filter]');
    filterInput.value = 'does-not-match-anything';
    filterInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(debuggerEl.querySelector('.fx-debugger__empty').textContent).to.include(
      'No model items match filter.',
    );

    debuggerEl.querySelector('[data-action="clear-model-items-filter"]').click();

    rows = debuggerEl.querySelectorAll('.fx-debugger__panel table tbody tr');
    expect(rows.length).to.be.greaterThan(0);
  });

  it('Bound Elements panel shows the correct control value', async () => {
    const el = await fixtureSync(html`
      <div>
        <fx-debugger for="f1"></fx-debugger>
        <fx-fore id="f1">
          <fx-model>
            <fx-instance type="html">
              <data>
                <name>Alice</name>
              </data>
            </fx-instance>
          </fx-model>
          <fx-control ref="name"></fx-control>
        </fx-fore>
      </div>
    `);

    const fore = el.querySelector('fx-fore');
    const debuggerEl = el.querySelector('fx-debugger');

    await oneEvent(fore, 'refresh-done');
    debuggerEl.activePanel = 'boundElements';
    debuggerEl.refresh();
    debuggerEl.render();

    const row = debuggerEl.querySelector('.fx-debugger__panel table tbody tr');
    expect(row).to.exist;

    const cells = row.querySelectorAll('td');
    expect(cells[2].textContent.trim()).to.equal('name'); // Ref
    expect(cells[5].textContent.trim()).to.equal('Alice'); // Value
  });

  it('reflects a value change automatically, without an explicit refresh() call', async () => {
    const el = await fixtureSync(html`
      <div>
        <fx-debugger for="f1"></fx-debugger>
        <fx-fore id="f1">
          <fx-model>
            <fx-instance type="html">
              <data>
                <name>Alice</name>
              </data>
            </fx-instance>
          </fx-model>
          <fx-control ref="name"></fx-control>
          <fx-trigger>
            <button></button>
            <fx-setvalue ref="name">Bob</fx-setvalue>
          </fx-trigger>
        </fx-fore>
      </div>
    `);

    const fore = el.querySelector('fx-fore');
    const debuggerEl = el.querySelector('fx-debugger');
    const trigger = el.querySelector('fx-trigger');

    await oneEvent(fore, 'refresh-done');
    debuggerEl.activePanel = 'boundElements';
    debuggerEl.refresh();
    debuggerEl.render();

    let row = debuggerEl.querySelector('.fx-debugger__panel table tbody tr');
    expect(row.querySelectorAll('td')[5].textContent.trim()).to.equal('Alice');

    // No explicit debuggerEl.refresh()/render() call here: this relies purely
    // on fx-debugger's own 'refresh-done' listener to stay up to date. Arm the
    // listener before acting, since 'refresh-done' can fire before
    // performActions() resolves.
    const refreshDone = oneEvent(fore, 'refresh-done');
    await trigger.performActions();
    await refreshDone;

    row = debuggerEl.querySelector('.fx-debugger__panel table tbody tr');
    expect(row.querySelectorAll('td')[5].textContent.trim()).to.equal('Bob');
  });

  it('Refresh button re-syncs the panel with the current model state', async () => {
    const el = await fixtureSync(html`
      <div>
        <fx-debugger for="f1"></fx-debugger>
        <fx-fore id="f1">
          <fx-model>
            <fx-instance type="html">
              <data>
                <name>Alice</name>
              </data>
            </fx-instance>
          </fx-model>
          <fx-control ref="name"></fx-control>
          <fx-trigger>
            <button></button>
            <fx-setvalue ref="name">Bob</fx-setvalue>
          </fx-trigger>
        </fx-fore>
      </div>
    `);

    const fore = el.querySelector('fx-fore');
    const debuggerEl = el.querySelector('fx-debugger');
    const trigger = el.querySelector('fx-trigger');

    await oneEvent(fore, 'refresh-done');
    debuggerEl.activePanel = 'boundElements';
    debuggerEl.refresh();
    debuggerEl.render();

    // Mutate the model and click Refresh right away, without waiting for
    // 'refresh-done' — the button's own refresh()+render() call must show
    // the current value regardless of the automatic listener's timing.
    await trigger.performActions();
    debuggerEl.querySelector('[data-action="refresh"]').click();

    const row = debuggerEl.querySelector('.fx-debugger__panel table tbody tr');
    expect(row.querySelectorAll('td')[5].textContent.trim()).to.equal('Bob');
  });

  it('Events panel captures fore events and clear-events empties it', async () => {
    const el = await fixtureSync(html`
      <div>
        <fx-debugger for="f1"></fx-debugger>
        <fx-fore id="f1">
          <fx-model>
            <fx-instance type="html">
              <data>
                <name>Alice</name>
              </data>
            </fx-instance>
          </fx-model>
          <fx-control ref="name"></fx-control>
          <fx-trigger>
            <button></button>
            <fx-setvalue ref="name">Bob</fx-setvalue>
          </fx-trigger>
        </fx-fore>
      </div>
    `);

    const fore = el.querySelector('fx-fore');
    const debuggerEl = el.querySelector('fx-debugger');
    const trigger = el.querySelector('fx-trigger');

    await oneEvent(fore, 'refresh-done');
    debuggerEl.activePanel = 'events';
    debuggerEl.refresh();
    debuggerEl.render();

    await trigger.performActions();
    debuggerEl.render();

    const rows = debuggerEl.querySelectorAll('.fx-debugger__event-table tbody tr');
    expect(rows.length).to.be.greaterThan(0);

    const badge = debuggerEl.querySelector('[data-panel="events"] .fx-debugger__badge');
    expect(Number(badge.textContent.trim())).to.be.greaterThan(0);

    debuggerEl.querySelector('[data-action="clear-events"]').click();

    expect(debuggerEl.querySelector('.fx-debugger__event-table')).to.not.exist;
    expect(debuggerEl.querySelector('.fx-debugger__empty').textContent).to.include(
      'No Fore events captured yet',
    );
  });

  it('shows empty states for panels with no data', async () => {
    const el = await fixtureSync(html`
      <div>
        <fx-debugger for="f1"></fx-debugger>
        <fx-fore id="f1">
          <fx-model>
            <fx-instance type="html">
              <data>
                <name>Alice</name>
              </data>
            </fx-instance>
          </fx-model>
        </fx-fore>
      </div>
    `);

    const fore = el.querySelector('fx-fore');
    const debuggerEl = el.querySelector('fx-debugger');

    await oneEvent(fore, 'refresh-done');

    debuggerEl.activePanel = 'bindings';
    debuggerEl.refresh();
    debuggerEl.render();
    expect(debuggerEl.querySelector('.fx-debugger__empty').textContent).to.include(
      'No bindings found.',
    );

    debuggerEl.activePanel = 'submissions';
    debuggerEl.refresh();
    debuggerEl.render();
    expect(debuggerEl.querySelector('.fx-debugger__empty').textContent).to.include(
      'No submissions found.',
    );
  });

  it('lists multiple fore targets and switches between them', async () => {
    const el = await fixtureSync(html`
      <div>
        <fx-debugger for="f1"></fx-debugger>
        <fx-fore id="f1">
          <fx-model>
            <fx-instance type="html">
              <data>
                <name>Alice</name>
              </data>
            </fx-instance>
          </fx-model>
          <fx-control ref="name"></fx-control>
        </fx-fore>
        <fx-fore id="f2">
          <fx-model>
            <fx-instance type="html">
              <data>
                <name>Carol</name>
              </data>
            </fx-instance>
          </fx-model>
          <fx-control ref="name"></fx-control>
        </fx-fore>
      </div>
    `);

    const [fore1, fore2] = el.querySelectorAll('fx-fore');
    const debuggerEl = el.querySelector('fx-debugger');

    // Arm both listeners before awaiting either: the two fores initialize
    // concurrently, so awaiting fore1 first can miss fore2's first
    // 'refresh-done' if it fires while we're still waiting on fore1.
    const fore1Done = oneEvent(fore1, 'refresh-done');
    const fore2Done = oneEvent(fore2, 'refresh-done');
    await fore1Done;
    await fore2Done;
    debuggerEl.activePanel = 'boundElements';
    debuggerEl.refresh();
    debuggerEl.render();

    const targetButtons = debuggerEl.querySelectorAll('[data-fore-target]');
    expect(targetButtons.length).to.equal(2);

    const currentButton = debuggerEl.querySelector('.fx-debugger__fore-target--current');
    expect(currentButton.dataset.foreTarget).to.equal('f1');

    debuggerEl.querySelector('[data-fore-target="f2"]').click();

    expect(debuggerEl.getAttribute('for')).to.equal('f2');

    const row = debuggerEl.querySelector('.fx-debugger__panel table tbody tr');
    expect(row.querySelectorAll('td')[5].textContent.trim()).to.equal('Carol');
  });

  describe('Changes panel', () => {
    async function setup() {
      const el = await fixtureSync(html`
        <div>
          <fx-debugger for="f1"></fx-debugger>
          <fx-fore id="f1">
            <fx-model>
              <fx-instance type="html">
                <data>
                  <name>Alice</name>
                  <qty>2</qty>
                  <total></total>
                </data>
              </fx-instance>
              <fx-bind ref="total" calculate="../qty * 10" relevant="../name != 'Bob'"></fx-bind>
            </fx-model>
            <fx-control ref="name"></fx-control>
            <fx-output ref="total"></fx-output>
            <fx-trigger id="rename">
              <button></button>
              <fx-setvalue ref="name">Bob</fx-setvalue>
            </fx-trigger>
            <fx-trigger id="grow">
              <button></button>
              <fx-setvalue ref="qty">5</fx-setvalue>
            </fx-trigger>
          </fx-fore>
        </div>
      `);
      const fore = el.querySelector('fx-fore');
      const debuggerEl = el.querySelector('fx-debugger');
      await oneEvent(fore, 'refresh-done');
      // the first refresh showed the calculated value: that is a change like any other
      expect(debuggerEl._changeHistory.length).to.equal(1);
      debuggerEl._changeHistory = [];
      return { el, fore, debuggerEl };
    }

    const cells = (debuggerEl, number) =>
      Array.from(
        debuggerEl.querySelectorAll(`table[data-changes-refresh="${number}"] tbody tr`),
      ).map(row =>
        Array.from(row.querySelectorAll('td')).map(td =>
          td.textContent.replace(/\s+/g, ' ').trim(),
        ),
      );

    it('shows the values, states and structure a refresh showed', async () => {
      const { el, fore, debuggerEl } = await setup();
      debuggerEl.activePanel = 'changes';
      debuggerEl.render();
      expect(activePanelEl(debuggerEl).textContent).to.include('No model changes recorded yet');

      const done = oneEvent(fore, 'refresh-done');
      await el.querySelector('#rename').performActions();
      await done;

      const tab = debuggerEl.querySelector('[data-panel="changes"]');
      expect(tab.querySelector('.fx-debugger__badge').textContent).to.equal('1');
      const rows = cells(debuggerEl, 1);
      expect(rows).to.deep.include([
        'value',
        '$default/name[1]',
        '"Alice" → "Bob"'.replace(/"/g, ''),
      ]);
      // `total` is no longer relevant because of the rename
      const states = rows.find(row => row[0] === 'states');
      expect(states[1]).to.equal('$default/total[1]');
      expect(states[2]).to.include('relevant false');
    });

    it('lists the newest refresh first, and can be cleared', async () => {
      const { el, fore, debuggerEl } = await setup();
      debuggerEl.activePanel = 'changes';

      let done = oneEvent(fore, 'refresh-done');
      await el.querySelector('#rename').performActions();
      await done;
      done = oneEvent(fore, 'refresh-done');
      await el.querySelector('#grow').performActions();
      await done;

      const titles = Array.from(debuggerEl.querySelectorAll('h4')).map(h => h.textContent.trim());
      expect(titles[0]).to.match(/^Refresh #2/);
      expect(titles[1]).to.match(/^Refresh #1/);
      expect(cells(debuggerEl, 2)).to.deep.include(['value', '$default/total[1]', '20 → 50']);

      debuggerEl.querySelector('[data-action="clear-changes"]').click();
      expect(debuggerEl.querySelectorAll('table[data-changes-refresh]').length).to.equal(0);
      expect(activePanelEl(debuggerEl).textContent).to.include('No model changes recorded yet');
    });

    it('shows added, moved and removed items', async () => {
      const { debuggerEl } = await setup();
      debuggerEl.recordChanges({
        values: [],
        states: [],
        structure: [
          { type: 'remove', path: '$default/i[2]' },
          { type: 'move', from: '$default/i[3]', path: '$default/i[2]' },
          { type: 'add', path: '$default/i[3]', value: 'x' },
        ],
      });
      debuggerEl.activePanel = 'changes';
      debuggerEl.render();
      expect(cells(debuggerEl, 1)).to.deep.equal([
        ['remove', '$default/i[2]', ''],
        ['move', '$default/i[3]', '$default/i[3] → $default/i[2]'],
        ['add', '$default/i[3]', 'with value x'],
      ]);
    });

    it('does not record a refresh without model changes', async () => {
      const { fore, debuggerEl } = await setup();
      const before = debuggerEl._changeHistory.length;
      const done = oneEvent(fore, 'refresh-done');
      await fore.refresh(true);
      await done;
      expect(debuggerEl._changeHistory.length).to.equal(before);
    });

    it('keeps at most the last entries', async () => {
      const { debuggerEl } = await setup();
      debuggerEl._changeHistory = [];
      for (let i = 0; i < debuggerEl.maxPerfHistoryEntries + 5; i += 1) {
        debuggerEl.recordChanges({
          values: [{ path: `$default/x[${i}]`, old: '', new: String(i) }],
          states: [],
          structure: [],
        });
      }
      expect(debuggerEl._changeHistory.length).to.equal(debuggerEl.maxPerfHistoryEntries);
      expect(debuggerEl._changeHistory[0].values[0].new).to.equal('5');
    });
  });

  it('Performance panel records the update cycle of an action, not only of updateModel()', async () => {
    const el = await fixtureSync(html`
      <div>
        <fx-debugger for="f1"></fx-debugger>
        <fx-fore id="f1">
          <fx-model>
            <fx-instance type="html">
              <data><qty>2</qty><total></total></data>
            </fx-instance>
            <fx-bind ref="total" calculate="../qty * 10"></fx-bind>
          </fx-model>
          <fx-control ref="qty"></fx-control>
          <fx-trigger>
            <button></button>
            <fx-setvalue ref="qty">7</fx-setvalue>
          </fx-trigger>
        </fx-fore>
      </div>
    `);
    const fore = el.querySelector('fx-fore');
    const debuggerEl = el.querySelector('fx-debugger');
    await oneEvent(fore, 'refresh-done');
    const before = debuggerEl._perfHistory.length;

    const done = oneEvent(fore, 'refresh-done');
    await el.querySelector('fx-trigger').performActions();
    await done;

    expect(debuggerEl._perfHistory.length).to.be.greaterThan(before);
    const row = debuggerEl._perfHistory[debuggerEl._perfHistory.length - 1];
    expect(row.recalculateMs).to.be.a('number');
    expect(row.revalidateMs).to.be.a('number');
    expect(row.computes).to.be.greaterThan(0);
  });
});
