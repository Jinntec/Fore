/* eslint-disable no-unused-expressions */
/**
 * Minimal reproductions of the Fore issues found while building Tiny City
 * (demo/tiny-city/FORE-ISSUES.md has the analysis and the workarounds the demo uses).
 *
 * - `it.fails`: a defect. The test states the expected behaviour and currently fails, so it is
 *   reported as passing. Once the defect is fixed it starts failing: turn it into a normal `it`.
 * - plain `it`: current behaviour that the demo depends on or works around, pinned so that a
 *   deliberate change shows up here.
 * - plain `it` marked "fixed by model-changesets": a defect of `dev` 4e600787 that the merged
 *   model-changesets work fixes; kept as a regression test.
 */
import { fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';

const DATA = '/demo/tiny-city/data';

async function fore(markup) {
  const el = fixtureSync(`<fx-fore>${markup}</fx-fore>`);
  await oneEvent(el, 'refresh-done');
  return el;
}

const run = (el, id) => el.querySelector(`#${id}`).performActions();
const probe = (el, name) =>
  el.getModel().getInstance('probe').getInstanceData().querySelector(name).textContent;

describe('Fore issues found by Tiny City', () => {
  // FORE-ISSUES.md #1
  it.fails(
    'an XPath fx-function declared with a numeric return type returns its value',
    async () => {
      const el = await fore(`
      <fx-model>
        <fx-instance type="html"><data></data></fx-instance>
        <fx-function signature="local:tc-answer() as xs:integer" type="text/xpath">42</fx-function>
      </fx-model>
      <p id="out">{local:tc-answer()}</p>`);
      expect(el.querySelector('#out').textContent).to.equal('42');
    },
  );

  // FORE-ISSUES.md #2
  it.fails(
    'a calculate is recomputed when a node read inside an fx-function body changes',
    async () => {
      const el = await fore(`
      <fx-model>
        <fx-instance id="probe" src="/test/data/tiny-city-probe.xml"></fx-instance>
        <fx-instance id="catalog" src="${DATA}/catalog.xml"></fx-instance>
        <!-- no return type: see the numeric return type issue -->
        <fx-function signature="local:tc-cost($type as xs:string)" type="text/xpath">
          number(instance('catalog')/building[@type = $type]/@cost)
        </fx-function>
        <fx-bind ref="housing" calculate="local:tc-cost('house')"></fx-bind>
      </fx-model>
      <fx-trigger id="t"><button></button>
        <fx-setvalue ref="instance('catalog')/building[@type = 'house']/@cost" value="'1000'"></fx-setvalue>
      </fx-trigger>`);
      expect(probe(el, 'housing')).to.equal('500');
      await run(el, 't');
      expect(probe(el, 'housing')).to.equal('1000');
    },
  );

  // FORE-ISSUES.md #3
  it.fails('current() returns the context item of the outermost expression', async () => {
    const el = await fore(`
      <fx-model>
        <fx-instance type="html"><data><item code="a"></item><item code="b"></item><pick>b</pick></data></fx-instance>
      </fx-model>
      <fx-repeat ref="pick"><template><span class="out">{../item[@code = current()]/@code}</span></template></fx-repeat>`);
    expect(el.querySelector('.out').textContent).to.equal('b');
  });

  // FORE-ISSUES.md #4
  it.fails(
    'an inline type="html" instance can be compared with an XML instance in a predicate',
    async () => {
      const el = await fore(`
      <fx-model>
        <fx-instance id="city" src="${DATA}/new-city.xml"></fx-instance>
        <fx-instance id="ui" type="html"><ui><x>3</x></ui></fx-instance>
      </fx-model>
      <p id="out">{count(instance('city')/map/tile[@x = instance('ui')/x])}</p>`);
      expect(el.querySelector('#out').textContent).to.equal('12');
    },
  );

  it('(the same comparison works when both instances are XML files)', async () => {
    const el = await fore(`
      <fx-model>
        <fx-instance id="city" src="${DATA}/new-city.xml"></fx-instance>
        <fx-instance id="ui" src="${DATA}/ui.xml"></fx-instance>
      </fx-model>
      <fx-trigger id="t"><button></button><fx-setvalue ref="instance('ui')/x" value="'3'"></fx-setvalue></fx-trigger>
      <p id="out">{count(instance('city')/map/tile[@x = instance('ui')/x])}</p>`);
    await run(el, 't');
    expect(el.querySelector('#out').textContent).to.equal('12');
  });

  // FORE-ISSUES.md #5 - fixed by model-changesets, regression test
  it('a calculate depends on nodes it starts to read only after the last rebuild', async () => {
    const el = await fore(`
      <fx-model>
        <fx-instance id="probe" src="/test/data/tiny-city-probe.xml"></fx-instance>
        <fx-instance id="city" src="${DATA}/new-city.xml"></fx-instance>
        <fx-instance id="catalog" src="${DATA}/catalog.xml"></fx-instance>
        <!-- tile-first: at rebuild every tile is grass, so only grass/@maintenance is read -->
        <fx-bind ref="maintenance" calculate="sum(for $t in instance('city')/map/tile
            return number(instance('catalog')/building[@type = $t/@type]/@maintenance))"></fx-bind>
      </fx-model>
      <fx-trigger id="build"><button></button>
        <fx-setvalue ref="instance('city')/map/tile[@x = 1][@y = 1]/@type" value="'house'"></fx-setvalue>
      </fx-trigger>
      <fx-trigger id="edit"><button></button>
        <fx-setvalue ref="instance('catalog')/building[@type = 'house']/@maintenance" value="'7'"></fx-setvalue>
      </fx-trigger>`);
    await run(el, 'build');
    expect(probe(el, 'maintenance')).to.equal('5');
    await run(el, 'edit');
    expect(probe(el, 'maintenance')).to.equal('7');
  });

  // FORE-ISSUES.md #5b - fixed by model-changesets, regression test
  it('a calculate depends on a node read only in an if-branch not taken at the last rebuild', async () => {
    const el = await fore(`
      <fx-model>
        <fx-instance type="html"><data><supply>0</supply><demand>0</demand><coverage></coverage></data></fx-instance>
        <!-- at rebuild demand is 0: the else branch is taken, supply is never read -->
        <fx-bind ref="coverage" calculate="if (number(../demand) gt 0) then min((1, number(../supply) div number(../demand))) else 1"></fx-bind>
      </fx-model>
      <fx-trigger id="demand"><button></button><fx-setvalue ref="demand" value="'2'"></fx-setvalue></fx-trigger>
      <fx-trigger id="supply"><button></button><fx-setvalue ref="supply" value="'1'"></fx-setvalue></fx-trigger>`);
    const coverage = () =>
      el.getModel().getDefaultInstance().getInstanceData().querySelector('coverage').textContent;
    expect(coverage()).to.equal('1');
    await run(el, 'demand');
    expect(coverage()).to.equal('0');
    await run(el, 'supply');
    expect(coverage()).to.equal('0.5');
  });

  // FORE-ISSUES.md #5c - fixed by model-changesets, regression test
  it('a calculate depends on nodes after a read that failed while the dependencies were collected', async () => {
    const el = await fore(`
      <fx-model>
        <fx-instance type="html"><data><a></a><b></b><c>1</c></data></fx-instance>
        <fx-bind ref="a" calculate="2 + 3"></fx-bind>
        <!-- a is still empty while the graph is built: the cast fails before c is read -->
        <fx-bind ref="b" calculate="xs:integer(../a) + xs:integer(../c)"></fx-bind>
      </fx-model>
      <fx-trigger id="c"><button></button><fx-setvalue ref="c" value="'2'"></fx-setvalue></fx-trigger>`);
    const b = () =>
      el.getModel().getDefaultInstance().getInstanceData().querySelector('b').textContent;
    expect(b()).to.equal('6');
    await run(el, 'c');
    expect(b()).to.equal('7');
  });

  // FORE-ISSUES.md #13 - fixed by model-changesets, regression test
  it('recomputes a calculate that joins two chains whose inputs change in the same action', async () => {
    const el = await fore(`
      <fx-model>
        <fx-instance type="html"><data><x>0</x><y>0</y><a></a><b></b><c></c><j></j></data></fx-instance>
        <fx-bind ref="a" calculate="../x + 1"></fx-bind>
        <fx-bind ref="b" calculate="../a + 1"></fx-bind>
        <fx-bind ref="c" calculate="../y + 1"></fx-bind>
        <fx-bind ref="j" calculate="../b + ../c"></fx-bind>
      </fx-model>
      <fx-trigger id="t"><button></button><fx-action>
        <fx-setvalue ref="x" value="'5'"></fx-setvalue>
        <fx-setvalue ref="y" value="'6'"></fx-setvalue>
      </fx-action></fx-trigger>`);
    await run(el, 't');
    const data = el.getModel().getDefaultInstance().getInstanceData();
    // b = 7 and c = 7 are right, but j is computed with the old c (1): 8
    expect(data.querySelector('b').textContent).to.equal('7');
    expect(data.querySelector('c').textContent).to.equal('7');
    expect(data.querySelector('j').textContent).to.equal('14');
  });

  // FORE-ISSUES.md #6 - behaviour, pinned
  it('records a change to any instance of the model, UI state included, as its own undo step', async () => {
    const el = await fore(`
      <fx-model undo>
        <fx-instance id="city" src="${DATA}/new-city.xml"></fx-instance>
        <fx-instance id="ui" src="${DATA}/ui.xml"></fx-instance>
      </fx-model>
      <fx-trigger id="build"><button></button>
        <fx-setvalue ref="instance('city')/map/tile[@x = 1][@y = 1]/@type" value="'house'"></fx-setvalue>
      </fx-trigger>
      <fx-trigger id="tool"><button></button><fx-setvalue ref="instance('ui')/tool" value="'road'"></fx-setvalue></fx-trigger>
      <fx-trigger id="undo"><button></button><fx-undo></fx-undo></fx-trigger>`);
    const undoManager = el.querySelector('fx-model').undoManager;
    await run(el, 'build');
    await run(el, 'tool');
    expect(undoManager.undoStack.length).to.equal(2);

    // one undo reverts the tool selection, not the construction
    const undone = oneEvent(el, 'undo-done');
    await run(el, 'undo');
    await undone;
    const model = el.getModel();
    expect(model.getInstance('ui').getInstanceData().querySelector('tool').textContent).to.equal(
      'inspect',
    );
    expect(
      model
        .getInstance('city')
        .getInstanceData()
        .querySelector('tile[x="1"][y="1"]')
        .getAttribute('type'),
    ).to.equal('house');
  });

  // FORE-ISSUES.md #7 - behaviour, pinned
  it('evaluates fx-setvalue/@value against the repeat item inside a repeat, against the target elsewhere', async () => {
    const el = await fore(`
      <fx-model>
        <fx-instance type="html"><data><item>repeat item</item><a>target</a><b></b><c></c></data></fx-instance>
      </fx-model>
      <fx-trigger id="outside"><button></button><fx-setvalue ref="b" value="string(.)"></fx-setvalue></fx-trigger>
      <fx-repeat ref="item"><template>
        <fx-trigger class="inside"><button></button><fx-setvalue ref="../c" value="string(.)"></fx-setvalue></fx-trigger>
      </template></fx-repeat>`);
    await run(el, 'outside');
    await el.querySelector('.inside').performActions();
    const data = el.getModel().getDefaultInstance().getInstanceData();
    // outside a repeat '.' is the target node b (empty), inside it is the repeat item
    expect(data.querySelector('b').textContent).to.equal('');
    expect(data.querySelector('c').textContent).to.equal('repeat item');
  });
});
