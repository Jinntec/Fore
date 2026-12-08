import {
  add,
  apply,
  binds,
  chooseTile,
  fill,
  open,
  openContents,
  q,
  ready,
  refs,
  source,
  STUDIO,
} from '../../support/studio';

describe('studio: a form that lives in another file', () => {
  it('asks, and opens the file the form points to', () => {
    cy.visit(`${STUDIO}?open=samples/external-form.html`);
    cy.get('#extDlg').should('have.attr', 'open');
    cy.get('#extForm h3').should('contain.text', 'another file');
    cy.get('#extForm').should('contain.text', 'contact.html');
    cy.get('#extOpen').should('contain.text', 'Open contact.html').click();
    cy.get('#name').should('have.text', 'contact.html');
    // the page frame is rebuilt a moment later
    cy.wrap(null).should(() => expect(refs()).to.deep.equal(['name', 'email']));
  });

  it('starts a new page when it is cancelled, so the studio is never empty', () => {
    cy.visit(`${STUDIO}?open=samples/external-form.html`);
    cy.get('#extCancel').click();
    cy.get('#extDlg').should('not.have.attr', 'open');
    cy.get('#name').should('have.text', 'untitled.html');
    ready();
    cy.get('#addbtn').should('be.visible');
  });

  it('works for an example of a documentation page too', () => {
    cy.visit(`${STUDIO}?open=${encodeURIComponent('../external-fore.html')}&snippet=1`);
    cy.get('#extForm').should('contain.text', 'body.html');
    cy.get('#extOpen').click();
    cy.get('#name').should('have.text', 'body.html');
  });

  it('cannot find the file when the page was picked from disk, and says so', () => {
    open();
    cy.get('#file').selectFile(
      {
        contents: Cypress.Buffer.from(
          '<html><body><fx-fore src="somewhere.html"></fx-fore></body></html>',
        ),
        fileName: 'outer.html',
      },
      { force: true },
    );
    cy.get('#extDlg').should('have.attr', 'open');
    cy.get('#extForm').should('contain.text', 'without an address');
    cy.get('#extOpen').should('not.exist');
    cy.get('#extCancel').should('have.text', 'Close').click();
  });
});

describe('studio: fields on a page whose data is loaded from a file', () => {
  beforeEach(() => {
    cy.visit(`${STUDIO}?open=samples/external-data.html`);
    ready();
  });

  it('asks what the field is bound to, and says nothing is created', () => {
    chooseTile('text');
    cy.get('#propsForm label.f').filter(':contains("ref")').should('exist');
    cy.get('#propsForm').should('contain.text', 'created when the form runs');
    cy.get('#propsForm [name="name"]').should('have.value', 'text');
    cy.get('#cancelProps').click();
  });

  it('binds the new field to that name, without creating data', () => {
    add('text', { label: 'Phone' });
    cy.then(() => expect(q('fx-control[ref="phone"]')).to.not.equal(null));
    cy.window().then(win => expect((win as any).__studio.instance()).to.equal(null));
    source().then(doc => {
      expect(doc.querySelector('fx-control[ref="phone"]')).to.not.equal(null);
      expect(doc.querySelector('fx-instance')!.hasAttribute('src')).to.be.true;
      expect(
        doc.querySelector('fx-instance')!.children.length,
        'the instance file is not touched',
      ).to.equal(0);
    });
  });

  it('accepts a path, and refuses anything else', () => {
    chooseTile('text');
    fill({ label: 'City', name: 'address/city' });
    cy.get('#applyProps').should('be.enabled');
    fill({ name: 'not valid' });
    cy.get('#applyProps').should('be.disabled');
    cy.get('#propsForm [data-err="name"]').should('contain.text', 'plain name or path');
    fill({ name: 'address/city' });
    apply();
    cy.then(() => expect(refs()).to.deep.equal(['name', 'address/city']));
  });

  it('still offers rules, and writes them against that name', () => {
    add('text', { label: 'Phone', requiredExpr: 'true()' });
    binds().should('deep.equal', ['<fx-bind ref="phone" required="true()"></fx-bind>']);
  });

  it('binds a repeat to the collection the form is meant to have', () => {
    add('repeat', { name: 'orders' });
    source().then(doc => {
      expect(doc.querySelector('fx-repeat')!.getAttribute('ref')).to.equal('orders/item');
      expect(doc.querySelector('fx-insert')!.getAttribute('ref')).to.equal('orders/item');
    });
    cy.get('#props').should('not.have.attr', 'open');
  });

  it('can be undone', () => {
    source().then(before => {
      add('text', { label: 'Phone' });
      cy.get('#undo').click();
      source().then(after =>
        expect(after.documentElement.outerHTML).to.equal(before.documentElement.outerHTML),
      );
    });
  });
});

describe('studio: data from a file, but the page does not create nodes', () => {
  const PAGE = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<fx-fore><fx-model><fx-instance src="data.xml"></fx-instance></fx-model></fx-fore></body></html>`;

  it('tells to use the name of a node the data has', () => {
    open();
    openContents(PAGE, 'plain.html', false);
    chooseTile('text');
    cy.get('#propsForm').should('contain.text', 'nothing is created here');
    cy.get('#propsForm').should('not.contain.text', 'created when the form runs');
    cy.get('#cancelProps').click();
  });
});
