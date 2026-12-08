import {
  afterRender,
  apply,
  binds,
  clickAt,
  dragSelected,
  fill,
  open,
  ready,
  select,
} from '../../support/studio';

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Nested</title></head>
<body>
<fx-fore>
  <fx-model>
    <fx-instance type="html"><data><person><name></name><age></age></person><other></other></data></fx-instance>
    <fx-bind ref="person"><fx-bind ref="name" required="true()" constraint="string-length(.) > 2"></fx-bind><fx-bind ref="age"><fx-bind ref="." readonly="true()"></fx-bind></fx-bind></fx-bind>
  </fx-model>
  <fx-group ref="person">
    <fx-control ref="name"><label>Name</label></fx-control>
    <fx-control ref="age"><label>Age</label></fx-control>
  </fx-group>
  <fx-group class="target"><fx-control ref="other"><label>Other</label></fx-control></fx-group>
</fx-fore>
</body></html>`;

const NAME = '<fx-bind ref="name" required="true()" constraint="string-length(.) &gt; 2"></fx-bind>';
const AGE = '<fx-bind ref="age"><fx-bind ref="." readonly="true()"></fx-bind></fx-bind>';
const person = (...children: string[]) => `<fx-bind ref="person">${children.join('')}</fx-bind>`;
/** the binds of the page; ">" in an attribute is written escaped or not, depending on the browser */
const model = () => binds().then(list => list.map(b => b.replace(/ > /g, ' &gt; ')));

const edit = (ref: string) => {
  clickAt(`fx-control[ref="${ref}"]`);
  cy.get('#tools').should('be.visible');
  cy.get('#editprops').click();
};

describe('studio: nested binds', () => {
  beforeEach(() => {
    open();
    cy.window().then(win => {
      const loads = (win as any).__studio.loads();
      cy.get('#file').selectFile(
        { contents: Cypress.Buffer.from(PAGE), fileName: 'nested.html', mimeType: 'text/html' },
        { force: true },
      );
      cy.window().should(w => expect((w as any).__studio.loads()).to.be.greaterThan(loads));
      ready();
    });
  });

  it('shows the rules of a nested bind', () => {
    edit('name');
    cy.get('#propsForm [name="required"]').should('be.checked');
    cy.get('#propsForm [name="constraint"]').should('have.value', 'string-length(.) > 2');
    cy.get('#cancelProps').click();
  });

  it('shows a rule of a bind for "."', () => {
    edit('age');
    cy.get('#propsForm [name="readonly"]').should('be.checked');
    cy.get('#cancelProps').click();
  });

  it('writes into the nested bind instead of adding a second one', () => {
    edit('name');
    fill({ constraint: '', readonlyExpr: 'true()' });
    apply();
    model().should('deep.equal', [
      person('<fx-bind ref="name" required="true()" readonly="true()"></fx-bind>', AGE),
    ]);
  });

  it('removes a bind for "." once it says nothing', () => {
    edit('age');
    fill({ readonly: false });
    apply();
    model().should('deep.equal', [person(NAME, '<fx-bind ref="age"></fx-bind>')]);
  });

  it('renames the nested bind with the field', () => {
    edit('name');
    fill({ name: 'surname' });
    apply();
    model().should('deep.equal', [person(NAME.replace('"name"', '"surname"'), AGE)]);
  });

  it('removes the binds of a deleted field', () => {
    select('fx-control[ref="age"]');
    afterRender(() => cy.get('#del').click());
    model().should('deep.equal', [person(NAME)]);
  });

  it('takes the bind along when the field moves to other data', () => {
    select('fx-control[ref="name"]');
    dragSelected('fx-control[ref="other"]', 0.5, 0.9);
    model().should('deep.equal', [person(AGE), NAME]);
  });

  it('leaves the bind where it is when the field only changes place', () => {
    select('fx-control[ref="name"]');
    dragSelected('fx-control[ref="age"]', 0.5, 0.9);
    model().should('deep.equal', [person(NAME, AGE)]);
  });
});
