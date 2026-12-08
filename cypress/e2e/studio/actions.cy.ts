import {
  add,
  afterRender,
  apply,
  chooseTile,
  clickAt,
  data,
  fill,
  open,
  openContents,
  q,
  select,
  source,
  undo,
} from '../../support/studio';

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Actions</title></head>
<body>
<fx-fore>
  <fx-model>
    <fx-instance type="html"><data><name>Ada</name><done></done></data></fx-instance>
    <fx-submission id="save" url="#echo" method="post" replace="none"></fx-submission>
  </fx-model>
  <fx-group>
    <fx-switch><fx-case id="one"><p>One</p></fx-case><fx-case id="two"><p>Two</p></fx-case></fx-switch>
    <fx-trigger id="go"><button>Go</button><fx-setvalue ref="done" value="'yes'" if="../name"></fx-setvalue><fx-dispatch name="hello" targetid="go"></fx-dispatch></fx-trigger>
    <fx-trigger id="icon"><a href="#"><img src="x.png" alt="x"></a><fx-message>Hi <b>there</b></fx-message></fx-trigger>
  </fx-group>
</fx-fore>
</body></html>`;

const addAction = (tag: string, values: Record<string, string> = {}) => {
  cy.get('#propsForm [data-add="action"]').click();
  cy.get('#propsForm [data-card^="action:"]').last().as('card');
  cy.get('@card').find('select[name$="-tag"]').select(tag);
  Object.entries(values).forEach(([key, value]) => {
    cy.get('#propsForm [data-card^="action:"]')
      .last()
      .find(`[name$="-${key}"]`)
      .then($f => ($f.is('select') ? cy.wrap($f).select(value) : cy.wrap($f).clear().type(value)));
  });
};
/** the actions of a button, as written */
const actions = (id: string) =>
  source().then(doc =>
    [...doc.querySelectorAll(`#${id} > *`)]
      .filter(e => e.localName.startsWith('fx-'))
      .map(e => e.outerHTML),
  );
const edit = (id: string) => {
  select(`#${id}`);
  cy.get('#editprops').click();
};

describe('studio: buttons and their actions', () => {
  beforeEach(() => open());

  describe('a new button', () => {
    it('is in the menu and is added with its label', () => {
      add('button', { label: 'Save' });
      source().then(doc => {
        const trigger = doc.querySelector('fx-group > fx-trigger')!;
        expect(trigger.innerHTML).to.equal('<button>Save</button>');
      });
    });

    it('does what its action says when the page runs', () => {
      add('text', { label: 'Name' });
      chooseTile('button');
      fill({ label: 'Fill in' });
      addAction('fx-setvalue', { ref: 'name', value: "'Grace'" });
      apply();
      afterRender(() => cy.get('#edit').uncheck());
      cy.then(() => cy.wrap(q('fx-trigger button')!).click());
      cy.wrap(null).should(() => {
        expect((q('fx-control input') as HTMLInputElement).value).to.equal('Grace');
      });
    });

    it('waits for what an action needs before it can be applied', () => {
      chooseTile('button');
      addAction('fx-setvalue');
      cy.get('#applyProps').should('be.disabled');
      cy.get('#propsForm [name="a0-ref"]').type('name');
      cy.get('#applyProps').should('be.enabled');
      cy.get('#propsForm [data-rm="action:0"]').click();
      cy.get('#applyProps').should('be.enabled');
      apply();
      source().then(doc => expect(doc.querySelector('fx-setvalue')).to.be.null);
    });

    it('keeps data that an action uses when a field is deleted', () => {
      add('text', { label: 'Name' });
      chooseTile('button');
      addAction('fx-setvalue', { ref: 'name' });
      apply();
      select('fx-control');
      afterRender(() => cy.get('#del').click());
      data().should('contain', '<name></name>');
    });
  });

  describe('on an existing button', () => {
    beforeEach(() => openContents(PAGE));

    it('lists the actions it has', () => {
      edit('go');
      cy.get('#propsForm [data-card^="action:"]').should('have.length', 2);
      cy.get('#propsForm [name="a0-ref"]').should('have.value', 'done');
      cy.get('#propsForm [name="a0-value"]').should('have.value', "'yes'");
      // one the dialog does not know: shown, but not edited here
      cy.get('#propsForm [data-card="action:1"]').should('contain.text', 'fx-dispatch').find('input').should('not.exist');
      cy.get('#cancelProps').click();
    });

    it('changes only what was changed', () => {
      edit('go');
      cy.get('#propsForm [name="a0-value"]').clear().type("'no'");
      apply();
      actions('go').should('deep.equal', [
        `<fx-setvalue ref="done" value="'no'" if="../name"></fx-setvalue>`,
        '<fx-dispatch name="hello" targetid="go"></fx-dispatch>',
      ]);
    });

    it('offers the submissions and cases of the form', () => {
      edit('go');
      addAction('fx-send', { submission: 'save' });
      addAction('fx-toggle', { case: 'two' });
      apply();
      actions('go').should(list => {
        expect(list.slice(2)).to.deep.equal([
          '<fx-send submission="save"></fx-send>',
          '<fx-toggle case="two"></fx-toggle>',
        ]);
      });
      undo();
      actions('go').should('have.length', 2);
    });

    it('removes an action', () => {
      edit('go');
      cy.get('#propsForm [data-rm="action:1"]').click();
      apply();
      actions('go').should('have.length', 1);
    });

    it('edits the actions of a button that is not a <button>, and keeps its markup', () => {
      clickAt('#icon');
      cy.get('#editprops').click();
      cy.get('#propsForm [name="label"]').should('not.exist');
      addAction('fx-delete', { ref: 'done' });
      apply();
      actions('icon').should('deep.equal', [
        '<fx-message>Hi <b>there</b></fx-message>',
        '<fx-delete ref="done"></fx-delete>',
      ]);
    });
  });
});
