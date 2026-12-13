import { fixtureSync, html, oneEvent } from '@open-wc/testing';
import '../index.js';

// Rows of a repeat follow what the model reports as structure, not only the events of the
// insert and delete actions: the data may change in other ways.
describe('repeats follow the structure the model reports', () => {
  const form = html`
    <fx-fore>
      <fx-model>
        <fx-instance type="html">
          <data>
            <row><n>1</n></row>
            <row><n>2</n></row>
            <row><n>3</n></row>
          </data>
        </fx-instance>
        <fx-bind ref="row/n" readonly=". = '2'"></fx-bind>
      </fx-model>
      <fx-repeat id="rows" ref="row">
        <template><fx-control ref="n"></fx-control></template>
      </fx-repeat>
    </fx-fore>
  `;

  async function load() {
    const el = await fixtureSync(form);
    await oneEvent(el, 'refresh-done');
    return el;
  }

  const rowsOf = el => [...el.querySelectorAll('fx-repeat > fx-repeatitem')];
  const values = el => rowsOf(el).map(item => item.querySelector('fx-control').value);

  it('removes the row of a node the model deletes without a delete action', async () => {
    const el = await load();
    const model = el.getModel();
    const data = model.getDefaultInstance().getDefaultContext();
    model.deleteNodes([data.querySelector('row')]);
    await el.refresh();
    expect(values(el)).to.deep.equal(['2', '3']);
    expect(rowsOf(el)[0].querySelector('fx-control').hasAttribute('readonly')).to.equal(true);
  });

  it('adds the row of a node inserted into the data and reported with structureChanged()', async () => {
    const el = await load();
    const model = el.getModel();
    const data = model.getDefaultInstance().getDefaultContext();
    const row = data.ownerDocument.createElementNS(data.namespaceURI, 'row');
    row.innerHTML = '<n>4</n>';
    data.insertBefore(row, data.querySelector('row'));
    model.structureChanged([data]);
    await el.refresh();
    expect(values(el)).to.deep.equal(['4', '1', '2', '3']);
  });
});
