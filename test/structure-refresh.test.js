import { fixtureSync, html, oneEvent } from '@open-wc/testing';
import '../index.js';

// Inserting or deleting a row has to refresh what shows the new row, not every row of a repeat,
// and has to leave the states of the rows which are not concerned as they were.
describe('refresh after nodes came or went', () => {
  const form = html`
    <fx-fore>
      <fx-model>
        <fx-instance type="html">
          <data>
            <row><qty>1</qty></row>
            <row><qty>2</qty></row>
            <row><qty>3</qty></row>
            <row><qty>4</qty></row>
            <row><qty>5</qty></row>
            <row><qty>0</qty></row>
            <row><qty>0</qty></row>
            <row><qty>0</qty></row>
            <row><qty>0</qty></row>
            <row><qty>0</qty></row>
            <row><qty>0</qty></row>
            <row><qty>0</qty></row>
            <row><qty>0</qty></row>
            <row><qty>0</qty></row>
            <row><qty>0</qty></row>
            <total></total>
          </data>
        </fx-instance>
        <fx-bind ref="row/qty" readonly=". = '2'" required="true()" constraint=". > 0"></fx-bind>
        <fx-bind ref="total" calculate="count(../row)"></fx-bind>
      </fx-model>
      <fx-repeat id="rows" ref="row">
        <template><fx-control ref="qty"></fx-control></template>
      </fx-repeat>
      <fx-output id="total" ref="total"></fx-output>
      <fx-trigger id="add"><button></button><fx-insert ref="row"></fx-insert></fx-trigger>
      <fx-trigger id="del"><button></button><fx-delete ref="row[1]"></fx-delete></fx-trigger>
    </fx-fore>
  `;

  const total = model =>
    model.getDefaultInstance().getDefaultContext().querySelector('total').textContent;

  async function load() {
    const el = await fixtureSync(form);
    await oneEvent(el, 'refresh-done');
    return el;
  }

  async function run(el, id) {
    const done = oneEvent(el, 'refresh-done');
    await el.querySelector(`#${id}`).performActions();
    await done;
  }

  it('does not refresh the controls of the other rows because rows came or went', async () => {
    const el = await load();
    const original = el._refreshStructuralDependents;
    let consumers = null;
    el._refreshStructuralDependents = function count(...args) {
      consumers = original.apply(this, args);
      return consumers;
    };
    await run(el, 'add');
    expect(el.querySelectorAll('fx-repeatitem').length).to.equal(16);
    // what reads the rows as a whole, not the items of the repeat
    expect(consumers.length).to.be.lessThan(4);
  });

  it('keeps the states of the other rows and updates what reads all rows', async () => {
    const el = await load();
    await run(el, 'add');
    const model = el.getModel();
    // `readonly` of the row with 2 is still there, the total counts the new row
    const readonly = [...el.querySelectorAll('fx-control')].map(c => c.hasAttribute('readonly'));
    expect(readonly.slice(0, 5)).to.deep.equal([false, true, false, false, false]);
    expect(total(model)).to.equal('16');

    await run(el, 'del');
    expect(total(model)).to.equal('15');
    const afterDelete = [...el.querySelectorAll('fx-control')].map(c => c.hasAttribute('readonly'));
    expect(afterDelete.slice(0, 4)).to.deep.equal([true, false, false, false]);
  });
});
