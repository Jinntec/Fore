import {
  add,
  afterRender,
  data,
  binds,
  open,
  q,
  ready,
  refs,
  source,
  STUDIO,
} from '../../support/studio';

const CONTACT = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Contact</title>
<link href="../../resources/fore.css" rel="stylesheet">
<script type="module" src="../../index.js"></script></head>
<body>
<fx-fore>
  <fx-model>
    <fx-instance><data><name>Ada</name><email></email></data></fx-instance>
    <fx-bind ref="name" required="true()"></fx-bind>
  </fx-model>
  <fx-control ref="name"><label>Name</label></fx-control>
  <fx-control ref="email"><label>E-mail</label></fx-control>
</fx-fore>
</body></html>`;

const openFile = (contents: string, fileName = 'contact.html') => {
  cy.window().then(win => {
    const loads = (win as any).__studio.loads();
    cy.get('#file').selectFile(
      { contents: Cypress.Buffer.from(contents), fileName, mimeType: 'text/html' },
      { force: true },
    );
    cy.window().should(w => expect((w as any).__studio.loads()).to.be.greaterThan(loads));
    ready();
  });
};

describe('studio: opening and saving', () => {
  beforeEach(() => open());

  describe('open', () => {
    it('opens an HTML file from disk and shows it as the live form', () => {
      openFile(CONTACT);
      cy.get('#name').should('have.text', 'contact.html');
      cy.then(() => {
        expect(refs()).to.deep.equal(['name', 'email']);
        expect((q('fx-control[ref="name"] input') as HTMLInputElement).value).to.equal('Ada');
      });
      data().should('equal', '<data> <name>Ada</name> <email></email> </data>');
      binds().should('deep.equal', ['<fx-bind ref="name" required="true()"></fx-bind>']);
    });

    it('marks an inline instance as html, which Fore expects', () => {
      openFile(CONTACT);
      source().then(doc => {
        expect(doc.querySelector('fx-instance')!.getAttribute('type')).to.equal('html');
      });
    });

    it('starts a fresh history for the opened file', () => {
      add('text', { label: 'Before' });
      openFile(CONTACT);
      cy.get('#undo').should('be.disabled');
      cy.get('#redo').should('be.disabled');
    });

    it('lets the user keep editing an opened file', () => {
      openFile(CONTACT);
      add('text', { label: 'Phone' });
      cy.then(() => expect(refs()).to.deep.equal(['name', 'email', 'phone']));
      data().should('equal', '<data> <name>Ada</name> <email></email> <phone></phone> </data>');
    });

    it('refuses a file without a Fore form', () => {
      const alerts: string[] = [];
      cy.on('window:alert', text => alerts.push(text));
      cy.get('#file').selectFile(
        {
          contents: Cypress.Buffer.from('<html><body><p>hello</p></body></html>'),
          fileName: 'plain.html',
        },
        { force: true },
      );
      cy.wrap(alerts).should(list => {
        expect(list).to.have.length(1);
        expect(list[0]).to.contain('fx-fore');
      });
      cy.get('#name').should('have.text', 'untitled.html');
    });

    it('opens a page from a URL', () => {
      cy.visit(`${STUDIO}?open=samples/contact.html`);
      ready();
      cy.get('#name').should('have.text', 'contact.html');
      cy.then(() => expect(refs()).to.deep.equal(['name', 'email']));
    });
  });

  describe('save', () => {
    const downloaded = (name: string) => `cypress/downloads/${name}`;

    beforeEach(() =>
      cy.exec('rm -f cypress/downloads/untitled.html cypress/downloads/contact.html'),
    );

    it('downloads the page as clean HTML', () => {
      add('text', { label: 'Name', required: true });
      cy.get('#save').click();
      cy.readFile(downloaded('untitled.html'), { timeout: 10000 }).then((html: string) => {
        expect(html.startsWith('<!DOCTYPE html>'), 'doctype').to.be.true;
        expect(html).to.not.contain('data-fs');
        expect(html).to.not.contain('fs-edit');
        expect(html).to.contain('<fx-control ref="name">');
        expect(html).to.contain('<input class="widget" type="text" required="">');
        expect(html).to.contain('<style id="fs-theme">');
        expect(html.endsWith('\n')).to.be.true;
      });
    });

    it('keeps the file name of an opened file', () => {
      openFile(CONTACT);
      cy.get('#save').click();
      cy.readFile(downloaded('contact.html'), { timeout: 10000 }).should(
        'contain',
        '<fx-control ref="email">',
      );
    });

    it("does not add the studio's own scripts or styles to the saved page", () => {
      openFile(CONTACT);
      cy.get('#save').click();
      cy.readFile(downloaded('contact.html'), { timeout: 10000 }).then((html: string) => {
        expect(html).to.contain('src="../../index.js"');
        expect(html).to.not.contain('__studio');
        expect(html).to.not.contain('fs-dyn');
        expect(html).to.not.contain('<base');
      });
    });

    it('survives a round trip: save, open the saved file, same page', () => {
      add('text', { label: 'First', required: true });
      add('number', { label: 'Second' });
      source().then(saved => {
        cy.get('#save').click();
        cy.readFile(downloaded('untitled.html'), { timeout: 10000 }).then((html: string) => {
          openFile(html, 'untitled.html');
          source().then(again => {
            expect(again.querySelector('fx-fore')!.innerHTML).to.equal(
              saved.querySelector('fx-fore')!.innerHTML,
            );
          });
          data().should('equal', '<data> <first></first> <second></second> </data>');
          cy.then(() => expect(refs()).to.deep.equal(['first', 'second']));
        });
      });
    });
  });
});
