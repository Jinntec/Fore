/* eslint-disable no-unused-expressions */
/**
 * Tiny City (demo/tiny-city) - the Fore capabilities the game is built on, checked against the
 * demo's real data files. These began as the Phase 0 capability probes (demo/tiny-city/PROGRESS.md).
 * The page itself is covered end to end by cypress/e2e/tiny-city.cy.ts.
 *
 * All instances are XML files: an inline type="html" instance lives in the XHTML namespace and does
 * not mix with these in predicates (see test/tiny-city-fore-issues.test.js).
 */
import { fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';

const DATA = '/demo/tiny-city/data';

/** a Tiny City model with the demo's instances, a 'probe' instance to bind to, binds and body */
async function city({ binds = '', body = '', modelAttrs = '' } = {}) {
  const el = fixtureSync(`
    <fx-fore>
      <fx-model ${modelAttrs}>
        <fx-instance id="city" src="${DATA}/new-city.xml"></fx-instance>
        <fx-instance id="catalog" src="${DATA}/catalog.xml"></fx-instance>
        <fx-instance id="ui" src="${DATA}/ui.xml"></fx-instance>
        <fx-instance id="probe" src="/test/data/tiny-city-probe.xml"></fx-instance>
        ${binds}
      </fx-model>
      ${body}
    </fx-fore>`);
  await oneEvent(el, 'refresh-done');
  return el;
}

const doc = (el, id) => el.getModel().getInstance(id).getInstanceData();
const probe = (el, name) => doc(el, 'probe').querySelector(name).textContent;
const cityValue = (el, name) => doc(el, 'city').querySelector(name).textContent;
const typeAt = (el, x, y) =>
  doc(el, 'city').querySelector(`tile[x="${x}"][y="${y}"]`).getAttribute('type');
const run = (el, id) => el.querySelector(`#${id}`).performActions();

/** a trigger that sets the type of one tile */
const place = (id, x, y, type) => `
  <fx-trigger id="${id}"><button></button>
    <fx-setvalue ref="instance('city')/map/tile[@x = ${x}][@y = ${y}]/@type" value="'${type}'"></fx-setvalue>
  </fx-trigger>`;

/**
 * Sum of a catalogue attribute over all placed buildings (a missing value counts as zero).
 * Catalogue-first on purpose: it reads every catalogue entry whatever is on the map, so the
 * dependencies recorded at rebuild cover a building type that is placed only later. The tile-first
 * form (for $t in tiles return catalogue[@type = $t/@type]) misses those - see
 * test/tiny-city-fore-issues.test.js.
 */
const installed = attr => `
  sum(for $b in instance('catalog')/building
      return count(instance('city')/map/tile[@type = $b/@type]) * number(($b/@${attr}, 0)[1]))`;

describe('Tiny City capabilities', () => {
  it('loads one tile per coordinate', async () => {
    const el = await city();
    const tiles = Array.from(doc(el, 'city').querySelectorAll('map > tile'));
    expect(tiles).to.have.length(144);
    expect(new Set(tiles.map(t => `${t.getAttribute('x')},${t.getAttribute('y')}`)).size).to.equal(
      144,
    );
    expect(tiles.every(t => t.getAttribute('type') === 'grass')).to.be.true;
  });

  it('recalculates a cross-instance aggregate after building and after demolishing', async () => {
    const el = await city({
      binds: `
        <fx-bind ref="instance('probe')/housing" calculate="${installed('housing')}"></fx-bind>
        <fx-bind ref="instance('probe')/maintenance" calculate="${installed('maintenance')}"></fx-bind>`,
      body:
        place('house', 3, 3, 'house') + place('shop', 4, 3, 'shop') + place('clear', 3, 3, 'grass'),
    });
    expect(probe(el, 'housing')).to.equal('0');

    await run(el, 'house');
    expect(probe(el, 'housing')).to.equal('10');
    expect(probe(el, 'maintenance')).to.equal('5');

    await run(el, 'shop');
    expect(probe(el, 'maintenance')).to.equal('13');

    await run(el, 'clear');
    expect(probe(el, 'housing')).to.equal('0');
    expect(probe(el, 'maintenance')).to.equal('8');
  });

  it('recalculates when a catalogue value changes, also for a type placed after the rebuild', async () => {
    const el = await city({
      binds: `<fx-bind ref="instance('probe')/maintenance" calculate="${installed('maintenance')}"></fx-bind>`,
      body: `${place('house', 3, 3, 'house')}
        <fx-trigger id="pricier"><button></button>
          <fx-setvalue ref="instance('catalog')/building[@type = 'house']/@maintenance" value="'7'"></fx-setvalue>
        </fx-trigger>`,
    });
    await run(el, 'house');
    expect(probe(el, 'maintenance')).to.equal('5');
    await run(el, 'pricier');
    expect(probe(el, 'maintenance')).to.equal('7');
  });

  it('connects a building to orthogonally adjacent roads only', async () => {
    const el = await city({
      binds: `
        <fx-bind ref="instance('probe')/road-housing" calculate="
          sum(for $t in instance('city')/map/tile[@type = instance('catalog')/building[@requires-road = 'true']/@type]
              return if (exists(instance('city')/map/tile[@type = 'road'][abs(@x - $t/@x) + abs(@y - $t/@y) = 1]))
                     then number(instance('catalog')/building[@type = $t/@type]/@housing) else 0)"></fx-bind>`,
      body:
        place('house', 3, 3, 'house') +
        place('diagonal', 4, 4, 'road') +
        place('adjacent', 3, 4, 'road') +
        place('clear', 3, 4, 'grass'),
    });
    await run(el, 'house');
    await run(el, 'diagonal');
    expect(probe(el, 'road-housing'), 'diagonal road').to.equal('0');
    await run(el, 'adjacent');
    expect(probe(el, 'road-housing'), 'adjacent road').to.equal('10');
    await run(el, 'clear');
    expect(probe(el, 'road-housing'), 'road demolished').to.equal('0');
  });

  it('computes a clamped Manhattan-radius amenity averaged over houses, in one aggregate bind', async () => {
    const el = await city({
      binds: `
        <fx-bind ref="instance('probe')/amenity" calculate="
          let $tiles := instance('city')/map/tile,
              $houses := $tiles[@type = 'house'],
              $parks := $tiles[@type = 'park'],
              $factories := $tiles[@type = 'factory'],
              $park := instance('catalog')/building[@type = 'park'],
              $factory := instance('catalog')/building[@type = 'factory']
          return if (empty($houses)) then 0 else avg(
            for $h in $houses return max((-40, min((20,
              sum(for $p in $parks return
                    if (abs($p/@x - $h/@x) + abs($p/@y - $h/@y) le number($park/@amenity-radius))
                    then number($park/@amenity) else 0)
              - sum(for $f in $factories return
                    if (abs($f/@x - $h/@x) + abs($f/@y - $h/@y) le number($factory/@pollution-radius))
                    then number($factory/@pollution) else 0))))))"></fx-bind>`,
      body:
        place('house', 3, 3, 'house') +
        place('park2', 5, 3, 'park') +
        place('park3', 3, 6, 'park') +
        place('factory3', 6, 3, 'factory') +
        place('factory4', 3, 7, 'factory') +
        place('unpark', 5, 3, 'grass'),
    });
    await run(el, 'house');
    expect(probe(el, 'amenity'), 'no effects').to.equal('0');
    await run(el, 'park2');
    expect(probe(el, 'amenity'), 'park at distance 2').to.equal('10');
    await run(el, 'park3');
    expect(probe(el, 'amenity'), 'park at distance 3 does not count').to.equal('10');
    await run(el, 'factory3');
    expect(probe(el, 'amenity'), 'factory at distance 3').to.equal('-10');
    await run(el, 'factory4');
    expect(probe(el, 'amenity'), 'factory at distance 4 does not count').to.equal('-10');
    await run(el, 'unpark');
    expect(probe(el, 'amenity'), 'park removed').to.equal('-20');
  });

  it('builds atomically behind a guard: one update, rejected builds change nothing', async () => {
    const el = await city({
      body: `
        <fx-trigger id="build"><button></button>
          <fx-action>
            <fx-var name="cost" value="number(instance('catalog')/building[@type = 'factory']/@cost)"></fx-var>
            <fx-var name="current" value="string(instance('city')/map/tile[@x = 1][@y = 1]/@type)"></fx-var>
            <fx-var name="funds" value="number(instance('city')/treasury)"></fx-var>
            <fx-action if="$current = 'grass' and $funds ge $cost">
              <fx-setvalue ref="instance('city')/treasury" value=". - $cost"></fx-setvalue>
              <fx-setvalue ref="instance('city')/map/tile[@x = 1][@y = 1]/@type" value="'factory'"></fx-setvalue>
            </fx-action>
          </fx-action>
        </fx-trigger>
        <fx-trigger id="broke"><button></button><fx-setvalue ref="instance('city')/treasury" value="'1999'"></fx-setvalue></fx-trigger>
        ${place('clear', 1, 1, 'grass')}`,
    });
    await run(el, 'build');
    expect(cityValue(el, 'treasury')).to.equal('8000');
    expect(typeAt(el, 1, 1)).to.equal('factory');

    // occupied
    await run(el, 'build');
    expect(cityValue(el, 'treasury')).to.equal('8000');

    // insufficient funds
    await run(el, 'clear');
    await run(el, 'broke');
    await run(el, 'build');
    expect(cityValue(el, 'treasury')).to.equal('1999');
    expect(typeAt(el, 1, 1)).to.equal('grass');
  });

  it('records a guarded construction as one undo step and restores map and treasury together', async () => {
    const el = await city({
      modelAttrs: 'undo',
      body: `
        <fx-trigger id="build"><button></button>
          <fx-action>
            <fx-setvalue ref="instance('city')/treasury" value=". - 500"></fx-setvalue>
            <fx-setvalue ref="instance('city')/map/tile[@x = 2][@y = 2]/@type" value="'house'"></fx-setvalue>
          </fx-action>
        </fx-trigger>
        <fx-trigger id="undo"><button></button><fx-undo></fx-undo></fx-trigger>`,
    });
    const undoManager = el.querySelector('fx-model').undoManager;
    await run(el, 'build');
    expect(undoManager.undoStack.length).to.equal(1);

    const undone = oneEvent(el, 'undo-done');
    await run(el, 'undo');
    await undone;
    expect(cityValue(el, 'treasury')).to.equal('10000');
    expect(typeAt(el, 2, 2)).to.equal('grass');
  });

  it('reads stale derived values inside an action until <fx-update/>', async () => {
    const el = await city({
      binds: `<fx-bind ref="instance('probe')/housing" calculate="${installed('housing')}"></fx-bind>`,
      body: `
        <fx-trigger id="t"><button></button>
          <fx-action>
            <fx-setvalue ref="instance('city')/map/tile[@x = 1][@y = 1]/@type" value="'house'"></fx-setvalue>
            <fx-var name="stale" value="string(instance('probe')/housing)"></fx-var>
            <fx-update></fx-update>
            <fx-var name="fresh" value="string(instance('probe')/housing)"></fx-var>
            <fx-setvalue ref="instance('probe')/report" value="concat($stale, '|', $fresh)"></fx-setvalue>
          </fx-action>
        </fx-trigger>`,
    });
    await run(el, 't');
    expect(probe(el, 'report')).to.equal('0|10');
  });

  it('advances a day from pre-turn snapshots, commits once and sees post-turn values after <fx-update/>', async () => {
    const el = await city({
      modelAttrs: 'undo',
      binds: `
        <fx-bind ref="instance('probe')/housing" calculate="${installed('housing')}"></fx-bind>
        <fx-bind ref="instance('probe')/maintenance" calculate="${installed('maintenance')}"></fx-bind>
        <fx-bind ref="instance('probe')/workforce" calculate="floor(number(instance('city')/population) * 0.6)"></fx-bind>`,
      body: `
        ${place('house1', 3, 3, 'house')}${place('house2', 5, 5, 'house')}
        <fx-trigger id="next"><button></button>
          <fx-action>
            <fx-var name="pre-housing" value="number(instance('probe')/housing)"></fx-var>
            <fx-var name="pre-maintenance" value="number(instance('probe')/maintenance)"></fx-var>
            <fx-var name="pre-pop" value="number(instance('city')/population)"></fx-var>
            <fx-var name="new-pop" value="max((0, $pre-pop + max((-10, min((10, $pre-housing - $pre-pop))))))"></fx-var>
            <fx-setvalue ref="instance('city')/treasury" value=". - $pre-maintenance"></fx-setvalue>
            <fx-setvalue ref="instance('city')/population" value="$new-pop"></fx-setvalue>
            <fx-setvalue ref="instance('city')/day" value=". + 1"></fx-setvalue>
            <fx-var name="stale" value="string(instance('probe')/workforce)"></fx-var>
            <fx-update></fx-update>
            <fx-setvalue ref="instance('probe')/report"
                         value="concat($stale, '|', instance('probe')/workforce)"></fx-setvalue>
          </fx-action>
        </fx-trigger>`,
    });
    await run(el, 'house1');
    await run(el, 'house2');
    const undoManager = el.querySelector('fx-model').undoManager;
    const stepsBefore = undoManager.undoStack.length;

    await run(el, 'next');
    expect(cityValue(el, 'day')).to.equal('2');
    expect(cityValue(el, 'treasury')).to.equal('9990');
    expect(cityValue(el, 'population')).to.equal('10');
    expect(probe(el, 'report'), 'stale|fresh workforce').to.equal('0|6');
    expect(undoManager.undoStack.length - stepsBefore, 'one undo step per day').to.equal(1);

    await run(el, 'next');
    expect(cityValue(el, 'day')).to.equal('3');
    expect(cityValue(el, 'population')).to.equal('20');
    expect(probe(el, 'report')).to.equal('6|12');

    // refreshing never advances time
    await el.refresh(true);
    expect(cityValue(el, 'day')).to.equal('3');
  });

  it('resets the city instance to the scenario loaded from its src', async () => {
    const el = await city({
      body: `
        <fx-trigger id="change"><button></button>
          <fx-action>
            <fx-setvalue ref="instance('city')/treasury" value="'1'"></fx-setvalue>
            <fx-setvalue ref="instance('city')/map/tile[@x = 1][@y = 1]/@type" value="'house'"></fx-setvalue>
          </fx-action>
        </fx-trigger>
        <fx-trigger id="reset"><button></button><fx-reset instance="city"></fx-reset></fx-trigger>`,
    });
    await run(el, 'change');
    await run(el, 'reset');
    expect(cityValue(el, 'treasury')).to.equal('10000');
    expect(typeAt(el, 1, 1)).to.equal('grass');
  });
});
