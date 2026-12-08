import { add, afterRender, open, openContents, select, undo } from '../../support/studio';

/** would the browser ask before leaving? (the prompt itself cannot be driven by a test) */
const asks = () =>
  cy.window().then(win => {
    const e = new (win as any).Event('beforeunload', { cancelable: true });
    win.dispatchEvent(e);
    return e.defaultPrevented as boolean;
  });

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Plain</title></head>
<body><fx-fore><fx-group><p>Hello</p></fx-group></fx-fore></body></html>`;

describe('studio: leaving with unsaved changes', () => {
  beforeEach(() => open());

  it('does not ask for a page nothing was done to', () => {
    asks().should('equal', false);
    openContents(PAGE);
    asks().should('equal', false);
  });

  it('asks after an edit, and no longer once it is undone', () => {
    add('text', { label: 'Name' });
    asks().should('equal', true);
    undo();
    asks().should('equal', false);
  });

  it('no longer asks after Save, until the next edit', () => {
    add('text', { label: 'Name' });
    cy.get('#save').click();
    asks().should('equal', false);
    select('fx-control');
    afterRender(() => cy.get('#del').click());
    asks().should('equal', true);
  });

  it('asks for text typed in the source editor and not applied', () => {
    openContents(PAGE);
    cy.get('#source').click();
    cy.get('#srcDlg fore-codemirror').should($e => {
      expect(($e[0] as any).content).to.contain('Hello');
    });
    asks().should('equal', false);
    cy.get('#srcDlg fore-codemirror').then($e => {
      const editor = $e[0] as any;
      editor.content = editor.content.replace('Hello', 'Bye');
    });
    asks().should('equal', true);
    cy.get('#srcCancel').click();
    asks().should('equal', false);
  });
});
