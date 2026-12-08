import {
  add,
  afterRender,
  apply,
  binds,
  clickAt,
  fill,
  open,
  openContents,
  q,
  ready,
  select,
  source,
  STUDIO,
  undo,
} from '../../support/studio';

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Two forms</title></head>
<body>
<fx-fore id="first">
  <fx-model>
    <fx-instance type="html"><data><a></a></data></fx-instance>
  </fx-model>
  <fx-group><fx-control ref="a"><label>A</label></fx-control></fx-group>
</fx-fore>
<fx-fore id="second">
  <fx-model>
    <fx-instance type="html"><data><b></b><rows><row>one</row></rows></data></fx-instance>
  </fx-model>
  <fx-group class="box">
    <fx-control ref="b"><label>B</label></fx-control>
    <fx-repeat ref="rows/row"><template><fx-output ref="."></fx-output></template></fx-repeat>
  </fx-group>
</fx-fore>
</body></html>`;

/** the source editor, once its code is loaded and the dialog is up */
const editor = () => {
  cy.get('#srcDlg').should('have.attr', 'open');
  return cy.get('#srcDlg fore-codemirror').should($e => {
    expect(($e[0] as any).content, 'editor loaded').to.not.be.empty;
  });
};
const text = () => editor().then($e => ($e[0] as any).content as string);
const type = (change: (s: string) => string) =>
  editor().then($e => {
    const e = $e[0] as any;
    e.content = change(e.content);
  });
const applyText = () => afterRender(() => cy.get('#srcApply').click());
const model = (form: string) =>
  source().then(doc => doc.querySelector(`#${form} fx-model`)!.innerHTML.replace(/\s+/g, ''));

describe('studio: source editor', () => {
  beforeEach(() => {
    open();
    openContents(PAGE, 'two.html');
  });

  it('shows the page as it would be saved, and applies a change as one step', () => {
    cy.get('#source').click();
    text().should('contain', '<fx-fore id="first">').and('not.contain', 'data-fs');
    type(s => s.replace('<label>A</label>', '<label>Changed</label>'));
    applyText();
    cy.then(() => expect(q('#first label')!.textContent).to.equal('Changed'));
    undo();
    cy.then(() => expect(q('#first label')!.textContent).to.equal('A'));
  });

  it('scrolls a text that is longer than the panel', () => {
    cy.viewport(1000, 400);
    cy.get('#source').click();
    editor().should($e => {
      const scroller = $e[0].shadowRoot!.querySelector('.cm-scroller')!;
      expect(scroller.clientHeight, 'stays inside the panel').to.be.at.most($e[0].clientHeight);
      expect(scroller.scrollHeight, 'has something to scroll').to.be.greaterThan(scroller.clientHeight);
    });
    cy.get('#srcCancel').click();
  });

  it('can change the model', () => {
    cy.get('#source').click();
    type(s => s.replace('<a></a>', '<a>hello</a>'));
    applyText();
    model('first').should('contain', '<a>hello</a>');
  });

  it('edits the selected element alone', () => {
    select('#second fx-control');
    cy.get('#elsource').click();
    text().should(t => {
      expect(t).to.match(/^<fx-control ref="b">/);
    });
    type(s => s.replace('<label>B</label>', '<label>Bee</label><fx-hint>x</fx-hint>'));
    applyText();
    source().then(doc => {
      expect(doc.querySelector('#second fx-hint')).to.not.be.null;
    });
  });

  it('is what the pencil opens for an element without a dialog', () => {
    clickAt('#second fx-repeat fx-output');
    cy.get('#tools').should('be.visible');
    cy.window().then(win => {
      // select the repeat itself
      const repeat = q('#second fx-repeat')!;
      repeat.dispatchEvent(new (repeat.ownerDocument.defaultView as any).MouseEvent('click', { bubbles: true }));
    });
    cy.get('#editprops').click();
    cy.get('#srcTitle').should('contain.text', '<fx-repeat>');
    cy.get('#srcCancel').click();
  });

  it('keeps the page a form', () => {
    cy.get('#source').click();
    type(() => '<p>nothing</p>');
    cy.get('#srcApply').click();
    cy.get('#srcErr').should('contain.text', 'fx-fore');
    cy.get('#srcCancel').click();
  });

  it('does not delete the selection when a key is pressed in the editor', () => {
    select('#second fx-control');
    cy.get('#elsource').click();
    editor().shadow().find('.cm-content').type('{backspace}');
    cy.get('#srcCancel').click();
    source().then(doc => {
      expect(doc.querySelector('#second fx-control')).to.not.be.null;
    });
  });

  describe('a page with several forms', () => {
    it('puts the data and rules of a new field into its own form', () => {
      select('#second fx-group');
      add('text', { label: 'Extra', requiredExpr: 'true()' });
      model('second').should('contain', '<extra></extra>').and('contain', 'fx-bindref="extra"');
      model('first').should('not.contain', 'extra');
    });

    it('edits the rules in the form of the field', () => {
      clickAt('#second fx-control');
      cy.get('#editprops').click();
      fill({ requiredExpr: 'true()' });
      apply();
      model('second').should('contain', 'fx-bindref="b"');
      model('first').should('not.contain', 'fx-bind');
    });

    it('removes the data of a deleted field from its own form', () => {
      select('#second fx-control');
      afterRender(() => cy.get('#del').click());
      model('second').should('not.contain', '<b></b>');
      model('first').should('contain', '<a></a>');
      binds().should('deep.equal', []);
    });
  });
});

describe('studio: demos that the other demo specs cannot cover', () => {
  // their forms do not run (see cypress/fixtures/studio-demos.json), or have none: the source can still be edited
  [
    '../submission-credentials.html',
    '../submission-replace-blank.html',
    '../fore-codemirror/index.html',
  ].forEach(page => {
    it(`edits the source of ${page}`, () => {
      cy.on('uncaught:exception', () => false);
      cy.visit(`${STUDIO}?open=${page}`);
      cy.window().should(w => expect((w as any).__studio.loads()).to.be.at.least(1));
      cy.get('#name').should('not.have.text', 'untitled.html');
      cy.get('#source').click();
      type(s => s.replace('</body>', '<p id="added">added</p></body>'));
      cy.get('#srcApply').click();
      source().then(doc => {
        expect(doc.querySelector('#added')).to.not.be.null;
      });
    });
  });

  it('shows an alert of the edited page without blocking', () => {
    cy.on('uncaught:exception', () => false);
    cy.visit(`${STUDIO}?open=../submission-credentials.html`);
    cy.get('#notice').should('be.visible').and('contain.text', "failed to load data for 'some-public-url'");
    cy.get('#noticeClose').click();
    cy.get('#notice').should('not.be.visible');
  });

  it('opens the element reference', () => {
    cy.visit(`${STUDIO}?open=../../doc/reference.html`);
    ready();
    cy.get('#name').should('have.text', 'reference.html');
  });

  ['../on-event-defer.html&snippet=3', '../external-fore.html&snippet=1'].forEach(page => {
    it(`edits the form in the other file of ${page}`, () => {
      cy.visit(`${STUDIO}?open=${page}`);
      cy.get('#extOpen').click();
      cy.get('#name').should('not.have.text', 'untitled.html');
      ready();
      cy.get('#source').click();
      text().should('contain', '<fx-fore');
    });
  });

  it('links every demo of demos.html?studio to the studio', () => {
    cy.visit('http://localhost:8090/doc/demos.html?studio');
    cy.get('a[href*="studio/index.html?open="]').should('have.length.greaterThan', 130);
    cy.get('a[href^="../demo/"]:not([href*="studio/index.html?open="])').should('not.exist');
  });
});
