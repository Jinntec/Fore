/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';

describe('fx-delete on JSON instances', () => {
  let el;

  beforeEach(async () => {
    el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="json"
            >{"movies": [{"t": "a"}, {"t": "b"}, {"t": "c"}], "meta": {"x": 1, "y": 2}, "n":
            7}</fx-instance
          >
        </fx-model>
        <fx-repeat id="movies" ref="instance('default')?movies?*">
          <template>
            <fx-output ref="?t"></fx-output>
            <fx-trigger class="row"><button>x</button><fx-delete ref="."></fx-delete></fx-trigger>
          </template>
        </fx-repeat>
        <fx-trigger id="t"><button>x</button><fx-delete id="d" ref="?n"></fx-delete></fx-trigger>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
  });

  const data = () => el.getModel().getInstance('default').nodeset.value;
  const titles = () => data().movies.map(m => m.t);

  async function del(ref) {
    const action = el.querySelector('#d');
    action.setAttribute('ref', ref);
    action.ref = ref;
    return action.perform();
  }

  it('removes an array item addressed by 1-based lookup', async () => {
    await del("instance('default')?movies?2");
    expect(titles()).to.deep.equal(['a', 'c']);
  });

  it('removes an array item addressed by a bracket step', async () => {
    await del('?movies[3]');
    expect(titles()).to.deep.equal(['a', 'b']);
  });

  it('resolves index() inside a bracket step to the repeat index', async () => {
    el.querySelector('#movies').setIndex(2);
    await del('?movies[index("movies")]');
    expect(titles()).to.deep.equal(['a', 'c']);
  });

  it('falls back to the first item for index() of an unknown repeat', async () => {
    await del('?movies[index("nope")]');
    expect(titles()).to.deep.equal(['b', 'c']);
  });

  it('removes all items with a wildcard', async () => {
    await del('?movies?*');
    expect(data().movies).to.deep.equal([]);
  });

  it('removes all items when the ref selects the array itself', async () => {
    await del('?movies');
    expect(data().movies).to.deep.equal([]);
  });

  it('removes a property from an object', async () => {
    await del('?meta?x');
    expect(data().meta).to.deep.equal({ y: 2 });
  });

  it('removes the item of the repeat row the action is in', async () => {
    const rows = el.querySelectorAll('fx-trigger.row');
    await rows[1].performActions();
    expect(titles()).to.deep.equal(['a', 'c']);
  });

  it('reports a repeat-routable container ref in the deleted event', async () => {
    let detail;
    el.getModel()
      .getInstance('default')
      .addEventListener('deleted', e => {
        detail = e.detail;
      });
    await del('?movies[2]');
    expect(detail.isJson).to.be.true;
    expect(detail.ref).to.equal("instance('default')?movies");
    expect(detail.deletedIndexes0).to.deep.equal([1]);
    expect(detail.deletedNodes).to.have.length(1);
  });

  [
    '?missing',
    '?movies[0]',
    '?movies[9]',
    '?meta[1]',
    '?movies[foo]',
    'movies',
    '?n?deeper',
  ].forEach(ref => {
    it(`leaves the data alone for ${ref}`, async () => {
      const before = JSON.stringify(data());
      expect(await del(ref)).to.deep.equal([]);
      expect(JSON.stringify(data())).to.equal(before);
    });
  });
});
