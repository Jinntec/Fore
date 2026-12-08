import {
  EMPTY_PAGE,
  add,
  afterRender,
  apply,
  binds,
  clickAt,
  data,
  fill,
  open,
  q,
  qa,
  ready,
  refs,
  select,
  source,
  undo,
} from '../../support/studio';

/** open the dialog of the (only) field */
function editField() {
  clickAt('fx-control');
  cy.get('#tools').should('be.visible');
  cy.get('#editprops').click();
}

const EXPRESSIONS = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Rules</title></head>
<body>
<fx-fore>
  <fx-model>
    <fx-instance type="html"><data><kind></kind><name></name></data></fx-instance>
    <fx-bind ref="name" required="../kind = 'a'" readonly="../kind = 'b'"></fx-bind>
  </fx-model>
  <fx-group><fx-control ref="name"><label>Name</label></fx-control></fx-group>
</fx-fore>
</body></html>`;

describe('studio: rules on fields', () => {
  beforeEach(() => open(EMPTY_PAGE));

  it('writes the rules of a new field into the model, not the page', () => {
    add('text', {
      label: 'Email',
      requiredExpr: 'true()',
      constraint: "contains(., '@')",
      alert: 'Not an address',
    });
    binds().should('deep.equal', [
      '<fx-bind ref="email" required="true()" constraint="contains(., \'@\')"></fx-bind>',
    ]);
    source().then(doc => {
      expect(doc.querySelector('fx-control[ref="email"] fx-alert')!.textContent).to.equal(
        'Not an address',
      );
      // the control itself carries no rule attributes
      expect(doc.querySelector('fx-control[ref="email"]')!.getAttributeNames()).to.deep.equal([
        'ref',
      ]);
    });
  });

  describe('relevant', () => {
    it('is a field of the dialog, next to the other rules', () => {
      add('text', { label: 'Email' });
      editField();
      cy.get('#propsForm [name="relevant"]').should('exist').and('have.value', '');
      cy.get('#cancelProps').click();
    });

    it('is written into the model with the other rules', () => {
      add('text', { label: 'Email', requiredExpr: 'true()', relevant: "../country = 'DE'" });
      binds().should('deep.equal', [
        '<fx-bind ref="email" required="true()" relevant="../country = \'DE\'"></fx-bind>',
      ]);
      source().then(doc => {
        expect(doc.querySelector('fx-control[ref="email"]')!.getAttributeNames()).to.deep.equal(['ref']);
      });
    });

    it('is the only rule: the bind exists for it alone', () => {
      add('text', { label: 'Email', relevant: 'false()' });
      binds().should('deep.equal', ['<fx-bind ref="email" relevant="false()"></fx-bind>']);
    });

    it('hides the field in the live page while it is not relevant', () => {
      add('text', { label: 'Email', relevant: 'false()' });
      cy.then(() => {
        const c = q('fx-control[ref="email"]')!;
        expect(c.hasAttribute('nonrelevant') || getComputedStyle(c).display === 'none', 'hidden').to.be.true;
      });
    });

    it('is shown again in the dialog, changed and cleared', () => {
      add('text', { label: 'Email', relevant: 'true()', requiredExpr: 'true()' });
      editField();
      cy.get('#propsForm [name="relevant"]').should('have.value', 'true()');
      fill({ relevant: '1 = 1' });
      apply();
      binds().should('deep.equal', ['<fx-bind ref="email" required="true()" relevant="1 = 1"></fx-bind>']);
      editField();
      fill({ relevant: '' });
      apply();
      binds().should('deep.equal', ['<fx-bind ref="email" required="true()"></fx-bind>']);
    });

    it('removes the bind when nothing is left of it', () => {
      add('text', { label: 'Email', relevant: 'false()' });
      editField();
      fill({ relevant: '' });
      apply();
      binds().should('deep.equal', []);
    });
  });

  it('shows a rule in the live page', () => {
    add('text', { label: 'Email', requiredExpr: 'true()' });
    cy.then(() => {
      expect(q('fx-control[ref="email"]')!.hasAttribute('required')).to.be.true;
      expect(getComputedStyle(q('fx-control[ref="email"] label')!, '::after').content).to.contain(
        '*',
      );
    });
  });

  it('makes a field read-only', () => {
    add('text', { label: 'Id', readonlyExpr: 'true()' });
    binds().should('deep.equal', ['<fx-bind ref="id" readonly="true()"></fx-bind>']);
    cy.then(() => expect(q('fx-control[ref="id"]')!.hasAttribute('readonly')).to.be.true);
  });

  it('changes and clears rules, and removes the rule element when nothing is left', () => {
    add('text', { label: 'Email', requiredExpr: 'true()', constraint: 'string-length(.) > 2' });
    editField();
    fill({ constraint: '' });
    apply();
    binds().should('deep.equal', ['<fx-bind ref="email" required="true()"></fx-bind>']);
    editField();
    fill({ required: false }); // true() is shown as the ticked box
    apply();
    binds().should('deep.equal', []);
  });

  describe('required and readonly given as an expression', () => {
    const bind = (rules: string) => [`<fx-bind ref="name" ${rules}></fx-bind>`];
    const original = bind(`required="../kind = 'a'" readonly="../kind = 'b'"`);

    beforeEach(() => {
      cy.window().then(win => {
        const loads = (win as any).__studio.loads();
        cy.get('#file').selectFile(
          { contents: Cypress.Buffer.from(EXPRESSIONS), fileName: 'rules.html', mimeType: 'text/html' },
          { force: true },
        );
        cy.window().should(w => expect((w as any).__studio.loads()).to.be.greaterThan(loads));
        ready();
      });
      editField();
    });

    it('shows the expressions', () => {
      cy.get('#propsForm [name="requiredExpr"]').should('have.value', "../kind = 'a'");
      cy.get('#propsForm [name="readonlyExpr"]').should('have.value', "../kind = 'b'");
      cy.get('#cancelProps').click();
    });

    it('keeps them when something else is changed', () => {
      fill({ label: 'Full name' });
      apply();
      binds().should('deep.equal', original);
    });

    it('changes and clears them', () => {
      fill({ requiredExpr: "../kind = 'c'", readonlyExpr: '' });
      apply();
      binds().should('deep.equal', bind(`required="../kind = 'c'"`));
      editField();
      fill({ requiredExpr: '' });
      apply();
      binds().should('deep.equal', []);
    });
  });

  it('removes the message together with its text', () => {
    add('text', { label: 'Email', alert: 'Oops' });
    editField();
    fill({ alert: '' });
    apply();
    source().then(doc => {
      expect(doc.querySelector('fx-alert')).to.not.exist;
    });
  });

  it('changes the kind of input', () => {
    add('text', { label: 'Age' });
    editField();
    fill({ type: 'number' });
    apply();
    cy.then(() => expect(q('fx-control input')!.getAttribute('type')).to.equal('number'));
    editField();
    fill({ type: 'textarea' });
    apply();
    cy.then(() => expect(q('fx-control textarea')).to.exist);
  });

  describe('renaming a field', () => {
    it('shows the name of an existing field and lets it change', () => {
      add('text', { label: 'Name' });
      editField();
      cy.get('#propsForm [name="name"]').should('not.have.attr', 'readonly');
      cy.get('#propsForm [name="name"]').should('have.value', 'name');
      cy.get('#cancelProps').click();
    });

    it('renames the field, its data and its rule', () => {
      add('text', { label: 'Name', requiredExpr: 'true()' });
      editField();
      fill({ name: 'surname' });
      apply();
      cy.then(() => expect(refs()).to.deep.equal(['surname']));
      data().should('equal', '<data> <surname></surname> </data>');
      binds().should('deep.equal', ['<fx-bind ref="surname" required="true()"></fx-bind>']);
    });

    it('keeps what was typed into the data', () => {
      add('text', { label: 'Name' });
      cy.window().then(win => {
        const doc = (win as any).__studio;
        expect(doc.instance()).to.contain('<name></name>');
      });
      editField();
      fill({ name: 'surname' });
      apply();
      cy.then(() => expect(q('fx-control')!.getAttribute('ref')).to.equal('surname'));
    });

    it('turns a typed name into a plain one', () => {
      add('text', { label: 'Name' });
      editField();
      fill({ name: 'Last Name' });
      apply();
      cy.then(() => expect(refs()).to.deep.equal(['last-name']));
    });

    it('does not allow a name that is already used', () => {
      add('text', { label: 'First' });
      add('text', { label: 'Second' });
      clickAt('fx-control[ref="second"]');
      cy.get('#editprops').click();
      fill({ name: 'first' });
      cy.get('#applyProps').should('be.disabled');
      cy.get('#propsForm [data-err="name"]').should('contain.text', 'already used');
      fill({ name: 'third' });
      cy.get('#applyProps').should('be.enabled');
      cy.get('#propsForm [data-err="name"]').should('have.text', '');
      cy.get('#cancelProps').click();
    });

    it('allows keeping the name', () => {
      add('text', { label: 'First' });
      editField();
      cy.get('#applyProps').should('be.enabled');
      cy.get('#cancelProps').click();
    });

    it('renames the data in every item of a repeat, and the rule under its full path', () => {
      add('repeat', { name: 'orders' });
      clickAt('fx-repeatitem fx-control');
      cy.get('#editprops').click();
      fill({ name: 'title', requiredExpr: 'true()' });
      apply();
      data().should('equal', '<data> <orders> <item> <title></title> </item> </orders> </data>');
      binds().should('deep.equal', [
        '<fx-bind ref="orders/item/title" required="true()"></fx-bind>',
      ]);
      // a second row must have the new name too
      afterRender(() => cy.get('#edit').uncheck());
      cy.then(() => cy.wrap(q('fx-trigger:has(fx-insert) button')!).click());
      cy.wrap(null).should(() => expect(qa('fx-repeatitem').length).to.equal(2));
      cy.then(() =>
        expect(qa('fx-repeatitem fx-control').map(c => c.getAttribute('ref'))).to.deep.equal([
          'title',
          'title',
        ]),
      );
    });

    it('is one step in the history', () => {
      add('text', { label: 'Name', requiredExpr: 'true()' });
      editField();
      fill({ name: 'surname' });
      apply();
      undo();
      cy.then(() => expect(refs()).to.deep.equal(['name']));
      data().should('equal', '<data> <name></name> </data>');
      binds().should('deep.equal', ['<fx-bind ref="name" required="true()"></fx-bind>']);
    });
  });

  it('deleting the field takes its rule and data along', () => {
    add('text', { label: 'Email', requiredExpr: 'true()' });
    select('fx-control');
    afterRender(() => cy.get('#del').click());
    binds().should('deep.equal', []);
    cy.window().then(w => {
      expect((w as any).__studio.instance().replace(/\s+/g, ' ').trim()).to.equal('<data></data>');
    });
  });
});
