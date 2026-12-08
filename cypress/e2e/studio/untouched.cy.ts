import { apply, binds, clickAt, fill, open, ready, select, source } from '../../support/studio';

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Rich</title></head>
<body>
<fx-fore>
  <fx-model>
    <fx-instance type="html"><data><name></name><colour></colour><total></total></data></fx-instance>
    <fx-bind ref="total" calculate="1 + 1"></fx-bind>
  </fx-model>
  <fx-group class="fs-card mine">
    <h3>The <em>main</em> part</h3>
    <p>Read the <a href="#terms">terms</a>.</p>
    <fx-control ref="name"><label>Your <em>name</em></label><fx-alert>Really <b>needed</b></fx-alert></fx-control>
    <fx-control ref="colour"><label>Colour</label><select class="widget"><option>Red</option><option>Green</option></select></fx-control>
    <fx-control ref="total"><label>Total</label></fx-control>
    <fx-trigger><button><i>+</i> Go</button></fx-trigger>
  </fx-group>
</fx-fore>
</body></html>`;

const edit = (sel: string) => {
  clickAt(sel);
  cy.get('#tools').should('be.visible');
  cy.get('#editprops').click();
};
const html = (sel: string) => source().then(doc => doc.querySelector(sel)!.innerHTML.trim());

describe('studio: Apply only writes what was changed in the dialog', () => {
  beforeEach(() => {
    open();
    cy.window().then(win => {
      const loads = (win as any).__studio.loads();
      cy.get('#file').selectFile(
        { contents: Cypress.Buffer.from(PAGE), fileName: 'rich.html', mimeType: 'text/html' },
        { force: true },
      );
      cy.window().should(w => expect((w as any).__studio.loads()).to.be.greaterThan(loads));
      ready();
    });
  });

  it('keeps markup in a label and a message', () => {
    edit('fx-control[ref="name"]');
    fill({ required: true });
    apply();
    html('fx-control[ref="name"] label').should('equal', 'Your <em>name</em>');
    html('fx-alert').should('equal', 'Really <b>needed</b>');
  });

  it('writes the one that was changed', () => {
    edit('fx-control[ref="name"]');
    fill({ label: 'Name' });
    apply();
    html('fx-control[ref="name"] label').should('equal', 'Name');
    html('fx-alert').should('equal', 'Really <b>needed</b>');
  });

  it('keeps the choices of a select', () => {
    edit('fx-control[ref="colour"]');
    fill({ label: 'Favourite colour' });
    apply();
    html('select.widget').should('equal', '<option>Red</option><option>Green</option>');
  });

  it('keeps a rule the dialog does not show', () => {
    edit('fx-control[ref="total"]');
    fill({ label: 'Sum' });
    apply();
    binds().should('deep.equal', ['<fx-bind ref="total" calculate="1 + 1"></fx-bind>']);
  });

  it('keeps that rule when the rules of the dialog are set and cleared', () => {
    edit('fx-control[ref="total"]');
    fill({ readonly: true });
    apply();
    edit('fx-control[ref="total"]');
    fill({ readonly: false });
    apply();
    binds().should('deep.equal', ['<fx-bind ref="total" calculate="1 + 1"></fx-bind>']);
  });

  it('keeps markup in a paragraph and a button', () => {
    edit('p');
    apply();
    edit('fx-trigger');
    apply();
    html('p').should('equal', 'Read the <a href="#terms">terms</a>.');
    html('fx-trigger button').should('equal', '<i>+</i> Go');
  });

  it('keeps the heading and classes of a group', () => {
    select('fx-group');
    cy.get('#editprops').click();
    fill({ cols: 'fs-cols-2' });
    apply();
    html('h3').should('equal', 'The <em>main</em> part');
    source().then(doc =>
      expect(doc.querySelector('fx-group')!.className).to.equal('fs-card mine fs-cols-2'),
    );
  });
});
