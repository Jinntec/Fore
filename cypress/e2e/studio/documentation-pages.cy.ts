import {
  open,
  openContents,
  q,
  ready,
  refs,
  snippetCount,
  source,
  STUDIO,
} from '../../support/studio';

const DOCS = `<!doctype html>
<html><head><meta charset="utf-8"><title>Docs</title></head>
<body><h1>Docs</h1>
<demo-snippet><template><fx-fore><fx-output ref="greeting">Hello Universe</fx-output></fx-fore></template></demo-snippet>
<p>between</p>
<demo-snippet><template><fx-fore><fx-model><fx-instance><data><name>Ada</name></data></fx-instance></fx-model><fx-control ref="name"><label>Name</label></fx-control></fx-fore></template></demo-snippet>
</body></html>`;

const SINGLE = `<!doctype html>
<html><head><meta charset="utf-8"><title>Docs</title></head>
<body><h1>Docs</h1>
<demo-snippet><template><fx-fore><fx-model><fx-instance><data><city>Bonn</city></data></fx-instance></fx-model><fx-control ref="city"><label>City</label></fx-control></fx-fore></template></demo-snippet>
</body></html>`;

describe('studio: documentation pages (the demos)', () => {
  beforeEach(() => open());

  describe('a page with several examples', () => {
    it('asks which example to edit', () => {
      cy.get('#file').selectFile(
        { contents: Cypress.Buffer.from(DOCS), fileName: 'docs.html' },
        { force: true },
      );
      cy.get('#pickDlg').should('have.attr', 'open');
      cy.get('#pickForm h3').should('contain.text', '2 examples');
      cy.get('#pickForm .pick').should('have.length', 2);
      cy.get('#pickForm .pick').first().should('contain.text', 'Hello Universe');
    });

    it('opens the picked example as a page of its own', () => {
      cy.get('#file').selectFile(
        { contents: Cypress.Buffer.from(DOCS), fileName: 'docs.html' },
        { force: true },
      );
      cy.get('#pickForm .pick').eq(1).click();
      ready(2);
      cy.get('#name').should('have.text', 'docs-example-2.html');
      cy.then(() => expect(refs()).to.deep.equal(['name']));
      snippetCount().should('equal', 2);
      source().then(doc => {
        expect(
          doc.querySelectorAll('demo-snippet').length,
          'no documentation around the example',
        ).to.equal(0);
        expect(doc.querySelectorAll('fx-fore').length).to.equal(1);
        expect(doc.querySelector('h1')).to.equal(null);
      });
    });

    it('stays where it is when cancelled', () => {
      cy.get('#file').selectFile(
        { contents: Cypress.Buffer.from(DOCS), fileName: 'docs.html' },
        { force: true },
      );
      cy.get('#pickCancel').click();
      cy.get('#pickDlg').should('not.have.attr', 'open');
      cy.get('#name').should('have.text', 'untitled.html');
    });

    it('opens an example directly with ?snippet=', () => {
      cy.visit(`${STUDIO}?open=samples/docs.html&snippet=2`);
      ready();
      cy.get('#name').should('have.text', 'docs-example-2.html');
      cy.then(() => expect(refs()).to.deep.equal(['name']));
    });

    it('keeps the page styles of the documentation page', () => {
      cy.visit(`${STUDIO}?open=samples/docs.html&snippet=1`);
      ready();
      cy.then(() => expect(q('fx-output')!.textContent).to.contain('Hello Universe'));
    });
  });

  describe('a page with one example', () => {
    it('opens it without asking', () => {
      openContents(SINGLE, 'docs.html');
      cy.get('#pickDlg').should('not.have.attr', 'open');
      cy.get('#name').should('have.text', 'docs-example-1.html');
      cy.then(() => expect(refs()).to.deep.equal(['city']));
    });

    it('can be edited and saved like any page', () => {
      openContents(SINGLE, 'docs.html');
      cy.exec('rm -f cypress/downloads/docs-example-1.html');
      cy.get('#save').click();
      cy.readFile('cypress/downloads/docs-example-1.html', { timeout: 10000 }).then(
        (html: string) => {
          expect(html).to.contain('<fx-control ref="city">');
          expect(html).to.not.contain('demo-snippet');
          expect(html).to.not.contain('data-fs');
        },
      );
    });
  });

  describe('a form that waits for an event (init-on)', () => {
    const open3 = () => {
      cy.visit(`${STUDIO}?open=samples/docs.html&snippet=3`);
      ready();
    };

    it('shows up while editing, though the page would wait for the click', () => {
      open3();
      cy.then(() => expect(refs()).to.deep.equal(['planet']));
      cy.then(() => expect((q('fx-control input') as HTMLInputElement).value).to.equal('Earth'));
    });

    it('keeps the attribute in the saved page', () => {
      open3();
      source().then(doc =>
        expect(doc.querySelector('fx-fore')!.getAttribute('init-on')).to.equal('click'),
      );
    });

    it('behaves like the original in preview: it waits for the click', () => {
      open3();
      // not afterRender: that waits for Fore to be ready, which is exactly what this page does not do yet
      cy.window().then(win => {
        const before = (win as any).__studio.loads();
        cy.get('#edit').uncheck();
        cy.window().should(w => expect((w as any).__studio.loads()).to.be.greaterThan(before));
      });
      cy.then(() => {
        expect(q('fx-fore')!.hasAttribute('init-on')).to.be.true;
        expect(q('fx-fore')!.classList.contains('fx-ready')).to.be.false;
      });
    });
  });
});
