import { fixtureSync, oneEvent } from '@open-wc/testing';
import '../index.js';
import { Relevance } from '../src/relevance.js';

// What a review of the model found on the page: each case failed before its fix.
describe('after a block of actions changed values and structure', () => {
  async function load(markup, actions) {
    const el = fixtureSync(`
      <fx-fore>
        ${markup}
        <fx-trigger><button>go</button><fx-action>${actions}</fx-action></fx-trigger>
      </fx-fore>
    `);
    await oneEvent(el, 'refresh-done');
    return el;
  }

  async function go(el) {
    await el.querySelector('fx-trigger').performActions();
  }

  const model = (data, binds) => `
    <fx-model>
      <fx-instance type="html"><data>${data}</data></fx-instance>
      ${binds}
    </fx-model>`;

  const itemOf = (el, name) => {
    const data = el.getModel().getDefaultInstance().getDefaultContext();
    return el.getModel().getModelItem(data.querySelector(name));
  };
  const text = (el, name) =>
    el.getModel().getDefaultInstance().getDefaultContext().querySelector(name).textContent;

  it('follows fx-toggleboolean', async () => {
    const el = await load(
      model(
        // away from the rows: the insert alone is no reason to compute \`total\` again
        '<row></row><box><flag>false</flag><total></total></box>',
        '<fx-bind ref="box/total" calculate="../flag"></fx-bind>',
      ),
      '<fx-insert ref="row"></fx-insert><fx-toggleboolean ref="box/flag"></fx-toggleboolean>',
    );
    await go(el);
    expect(text(el, 'total')).to.equal('true');
  });

  it('follows fx-setattribute on an attribute there already is', async () => {
    const el = await load(
      model(
        '<row></row><box><flag on="no"></flag><total></total></box>',
        '<fx-bind ref="box/total" calculate="../flag/@on"></fx-bind>',
      ),
      `<fx-insert ref="row"></fx-insert>
       <fx-setattribute ref="box/flag" name="on" value="'yes'"></fx-setattribute>`,
    );
    await go(el);
    expect(text(el, 'total')).to.equal('yes');
  });

  it('keeps what was written to a new node with an initial value', async () => {
    const el = await load(
      model('<row><n></n></row>', `<fx-bind ref="row/n" initial="'new'"></fx-bind>`),
      `<fx-insert ref="row"></fx-insert><fx-setvalue ref="row[2]/n" value="'typed'"></fx-setvalue>`,
    );
    await go(el);
    const rows = el.getModel().getDefaultInstance().getDefaultContext().querySelectorAll('n');
    expect(rows[1].textContent).to.equal('typed');
  });

  it('computes facets again which read the index of a repeat', async () => {
    const el = await load(
      `${model(
        '<row></row><can></can>',
        `<fx-bind ref="can" relevant="index('rows') gt 1"></fx-bind>`,
      )}
       <fx-repeat id="rows" ref="row"><template><span></span></template></fx-repeat>`,
      '<fx-insert ref="row"></fx-insert>',
    );
    expect(itemOf(el, 'can').relevant).to.equal(false);
    await go(el);
    expect(itemOf(el, 'can').relevant).to.equal(true);
  });

  it('computes facets again which use a model variable that changed', async () => {
    const el = await load(
      model(
        '<row></row><row></row><total></total>',
        `<fx-var name="n" value="count(instance()/row)"></fx-var>
         <fx-bind ref="total" calculate="$n"></fx-bind>`,
      ),
      '<fx-delete ref="row[1]"></fx-delete>',
    );
    expect(text(el, 'total')).to.equal('2');
    await go(el);
    expect(text(el, 'total')).to.equal('1');
  });
});

describe('a model variable holding nodes', () => {
  it('has what counts them computed again when nodes went', async () => {
    const el = fixtureSync(`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"><data><row></row><row></row><box><total></total></box></data></fx-instance>
          <fx-var name="rows" value="instance()/row"></fx-var>
          <fx-bind ref="box/total" calculate="count($rows)"></fx-bind>
        </fx-model>
        <fx-trigger><button>go</button><fx-delete ref="row[1]"></fx-delete></fx-trigger>
      </fx-fore>
    `);
    await oneEvent(el, 'refresh-done');
    const data = el.getModel().getDefaultInstance().getDefaultContext();
    expect(data.querySelector('total').textContent).to.equal('2');
    await el.querySelector('fx-trigger').performActions();
    expect(data.querySelector('total').textContent).to.equal('1');
  });
});

describe('create-nodes inserts', () => {
  async function load(markup) {
    const el = fixtureSync(`<fx-fore create-nodes="create-nodes">${markup}</fx-fore>`);
    await oneEvent(el, 'refresh-done');
    return el;
  }
  const dataOf = el => el.getModel().getDefaultInstance().getDefaultContext();

  it('does not append to readonly data without ref or context', async () => {
    const el = await load(`
      <fx-model>
        <fx-instance type="html"><data><list><row><n>1</n></row></list></data></fx-instance>
        <fx-bind ref="list" readonly="true()"></fx-bind>
      </fx-model>
      <fx-group ref="list">
        <fx-repeat id="rows" ref="row">
          <template><fx-control ref="n"></fx-control></template>
        </fx-repeat>
      </fx-group>
      <fx-trigger><button>add</button><fx-insert origin="#rows"></fx-insert></fx-trigger>
    `);
    await el.querySelector('fx-trigger').performActions();
    expect(dataOf(el).querySelectorAll('row').length).to.equal(1);
  });

  it('recalculates what reads the node below which several levels appeared', async () => {
    const el = await load(`
      <fx-model>
        <fx-instance type="html"><data><n></n></data></fx-instance>
        <fx-instance id="new" type="html"><data><row></row></data></fx-instance>
        <fx-bind ref="n" calculate="count(../a)"></fx-bind>
      </fx-model>
      <fx-trigger><button>add</button>
        <fx-insert context="." ref="a/b/row" origin="instance('new')/row"></fx-insert>
      </fx-trigger>
    `);
    expect(dataOf(el).querySelector('a'), 'nothing is there yet').to.equal(null);
    await el.querySelector('fx-trigger').performActions();
    expect(dataOf(el).querySelectorAll('a > b > row').length).to.equal(1);
    expect(dataOf(el).querySelector('n').textContent).to.equal('1');
  });
});

describe('what a submission leaves out', () => {
  it('includes attributes of the root which are not relevant', async () => {
    const el = fixtureSync(`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"><data secret="s" open="o"><a>v</a></data></fx-instance>
          <fx-bind ref="@secret" relevant="false()"></fx-bind>
          <fx-submission id="s" url="#echo" replace="none"></fx-submission>
        </fx-model>
      </fx-fore>
    `);
    await oneEvent(el, 'refresh-done');
    const submission = el.querySelector('#s');
    submission.evalInContext();
    const sent = Relevance.selectRelevant(submission, 'xml');
    expect(sent.getAttribute('open')).to.equal('o');
    expect(sent.hasAttribute('secret')).to.equal(false);
  });
});

describe('structure changed while a refresh runs', () => {
  it('reaches the repeats', async () => {
    const el = fixtureSync(`
      <fx-fore>
        <fx-model>
          <fx-instance type="html"><data><row><n>1</n></row><row><n>2</n></row></data></fx-instance>
        </fx-model>
        <fx-repeat ref="row"><template><fx-control ref="n"></fx-control></template></fx-repeat>
      </fx-fore>
    `);
    await oneEvent(el, 'refresh-done');
    const model = el.getModel();
    const [first] = model.getDefaultInstance().getDefaultContext().querySelectorAll('row');
    // a client of the refresh deletes while it runs
    let done = false;
    const client = el.appendChild(document.createElement('span'));
    client.refresh = () => {
      if (done) return;
      done = true;
      model.deleteNodes([first]);
    };
    el.addToBatchedNotifications(client);
    await el.refresh();
    expect(el.querySelectorAll('fx-repeatitem').length).to.equal(1);
  });
});
