import { fixtureSync, oneEvent } from '@open-wc/testing';
import '../index.js';
import { evaluateXPathToString } from '../src/xpath-evaluation.js';

// A submission which replaces data while a repeat is on screen: the rows, their values and
// their states follow the new nodes. `#echo` answers with the data of another instance.
describe('repeats after a submission replaced their data', () => {
  const rows = (...numbers) =>
    numbers.map(n => `<row><n>${n}</n><part>${n}a</part></row>`).join('');

  async function load(response, attributes = '') {
    const el = fixtureSync(`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"><data>${rows(1, 2, 3)}</data></fx-instance>
          <fx-instance id="source" type="html">${response}</fx-instance>
          <fx-bind ref="row/n" readonly=". = '2'"></fx-bind>
          <fx-submission id="load" url="#echo" method="post" ref="instance('source')"
            replace="instance" instance="default" ${attributes}></fx-submission>
        </fx-model>
        <fx-repeat id="rows" ref="row">
          <template>
            <fx-control ref="n"></fx-control>
            <fx-repeat ref="part">
              <template><fx-output ref="."></fx-output></template>
            </fx-repeat>
          </template>
        </fx-repeat>
        <fx-trigger><button>load</button><fx-send submission="load"></fx-send></fx-trigger>
      </fx-fore>
    `);
    await oneEvent(el, 'refresh-done');
    return el;
  }

  const rowsOf = el => [...el.querySelectorAll('#rows > fx-repeatitem')];
  const values = el => rowsOf(el).map(item => item.querySelector('fx-control').value);
  const parts = el => rowsOf(el).map(item => item.querySelector('fx-output').value);
  const readonly = el =>
    rowsOf(el).map(item => item.querySelector('fx-control').hasAttribute('readonly'));

  /** the two ways a submission runs: from an action, and called by a script */
  const ways = {
    'sent by fx-send': async el => {
      const done = oneEvent(el, 'refresh-done');
      el.querySelector('button').click();
      await done;
    },
    'called as submit()': async el => {
      await el.querySelector('#load').submit();
    },
  };

  /** writes through a control and expects the value to arrive in the data now shown */
  async function expectBound(el, index) {
    rowsOf(el)[index].querySelector('fx-control').setValue('typed');
    const data = el.getModel().getDefaultInstance().getDefaultContext();
    expect(evaluateXPathToString(`row[${index + 1}]/n`, data, el)).to.equal('typed');
  }

  Object.entries(ways).forEach(([way, send]) => {
    describe(way, () => {
      it('shows more rows than before', async () => {
        const el = await load(`<data>${rows(5, 2, 6, 7)}</data>`);
        await send(el);
        expect(values(el)).to.deep.equal(['5', '2', '6', '7']);
        expect(parts(el)).to.deep.equal(['5a', '2a', '6a', '7a']);
        expect(readonly(el)).to.deep.equal([false, true, false, false]);
        await expectBound(el, 3);
      });

      it('shows fewer rows than before', async () => {
        const el = await load(`<data>${rows(2)}</data>`);
        await send(el);
        expect(values(el)).to.deep.equal(['2']);
        expect(parts(el)).to.deep.equal(['2a']);
        expect(readonly(el)).to.deep.equal([true]);
      });

      it('shows other values in as many rows as before', async () => {
        const el = await load(`<data>${rows(7, 8, 2)}</data>`);
        await send(el);
        expect(values(el)).to.deep.equal(['7', '8', '2']);
        expect(parts(el)).to.deep.equal(['7a', '8a', '2a']);
        expect(readonly(el)).to.deep.equal([false, false, true]);
        await expectBound(el, 0);
      });

      it('shows no rows, and rows again with the next answer', async () => {
        const el = await load('<data></data>');
        await send(el);
        expect(values(el)).to.deep.equal([]);

        const source = el.getModel().getInstance('source').getDefaultContext();
        source.innerHTML = rows(9, 2);
        await send(el);
        expect(values(el)).to.deep.equal(['9', '2']);
        expect(readonly(el)).to.deep.equal([false, true]);
        await expectBound(el, 0);
      });

      it('appends the rows of an answer put into the data', async () => {
        const el = await load(`<row><n>4</n><part>4a</part></row>`, 'into="."');
        await send(el);
        expect(values(el)).to.deep.equal(['1', '2', '3', '4']);
        expect(parts(el)).to.deep.equal(['1a', '2a', '3a', '4a']);
        await expectBound(el, 3);
      });

      it('shows the answer which replaces one row', async () => {
        const el = await load(
          `<row><n>8</n><part>8a</part></row>`,
          'targetref="row[2]" responsemediatype="application/xml"',
        );
        await send(el);
        expect(values(el)).to.deep.equal(['1', '8', '3']);
        expect(parts(el)).to.deep.equal(['1a', '8a', '3a']);
        expect(readonly(el)).to.deep.equal([false, false, false]);
        await expectBound(el, 1);
      });
    });
  });
});
