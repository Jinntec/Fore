import { expect } from 'vitest';
import { oneEvent } from '@open-wc/testing';
import '../index.js';

// After nodes came or went, binds select again only below the nodes which changed: what was
// selected below the others is reused. The result must be the one of selecting everything anew.
describe('rebuild after insert and delete reuses selections', () => {
  let host;
  let fore;

  beforeEach(async () => {
    host = document.createElement('div');
    host.innerHTML = `
      <fx-fore>
        <fx-model>
          <fx-instance type="html"><data><item><qty>1</qty></item><item><qty>2</qty></item><item><qty>3</qty></item></data></fx-instance>
          <fx-bind ref="item">
            <fx-bind ref="qty" required="true()"></fx-bind>
            <fx-bind ref="note" readonly="true()"></fx-bind>
            <fx-bind ref="meta/tag" readonly="true()"></fx-bind>
          </fx-bind>
        </fx-model>
        <fx-trigger id="add"><button>x</button><fx-insert ref="item" at="1"></fx-insert></fx-trigger>
        <fx-trigger id="del"><button>x</button><fx-delete ref="item[1]"></fx-delete></fx-trigger>
        <fx-trigger id="note"><button>x</button><fx-insertchild parent="item[2]" child="note"></fx-insertchild></fx-trigger>
        <fx-trigger id="deep"><button>x</button><fx-insertchild parent="item[3]" child="meta"></fx-insertchild></fx-trigger>
        <fx-trigger id="tag"><button>x</button><fx-insertchild parent="item[3]/meta" child="tag"></fx-insertchild></fx-trigger>
      </fx-fore>`;
    fore = host.querySelector('fx-fore');
    const ready = oneEvent(fore, 'refresh-done');
    document.body.appendChild(host);
    await ready;
  });
  afterEach(() => host.remove());

  const run = id => fore.querySelector(`#${id}`).performActions();
  const model = () => fore.getModel();
  const data = () => fore.querySelector('fx-instance').getInstanceData();
  const itemOf = node => model().getModelItem(node);

  it('gives a row inserted in front its facets and keeps the others', async () => {
    await run('add');
    const qtys = Array.from(data().querySelectorAll('item > qty'));
    expect(qtys.length).toBe(4);
    qtys.forEach(qty => expect(itemOf(qty)?.required).toBe(true));
  });

  it('keeps the facets of the rows after one is deleted', async () => {
    await run('del');
    const qtys = Array.from(data().querySelectorAll('item > qty'));
    expect(qtys.length).toBe(2);
    qtys.forEach(qty => expect(itemOf(qty)?.required).toBe(true));
  });

  it('selects a child added to a row which was there before', async () => {
    await run('note');
    const note = data().querySelectorAll('item')[1].querySelector('note');
    expect(itemOf(note)?.readonly).toBe(true);
    // the other rows have no note and none was made up
    expect(data().querySelectorAll('note').length).toBe(1);
  });

  it('selects what is added two levels below a row', async () => {
    await run('deep');
    await run('tag');
    const tag = data().querySelector('item:nth-of-type(3) meta tag');
    expect(itemOf(tag)?.readonly).toBe(true);
  });
});
