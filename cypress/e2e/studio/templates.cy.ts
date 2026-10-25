import { open, outline, q, ready, refs, source, STUDIO } from '../../support/studio';

describe('studio: a new page starts from a template page', () => {
  it('uses template/page.html: one section to add into, named untitled.html', () => {
    open();
    cy.get('#name').should('have.text', 'untitled.html');
    cy.then(() => expect(outline()).to.equal('fs-card[h:My form]'));
    source().then(doc => {
      expect(doc.querySelector('fx-fore > fx-group.fs-card'), 'the section').to.not.equal(null);
      expect(doc.querySelector('script[src$="index.js"]'), "the template's own head, as the file has it").to.not.equal(null);
    });
  });

  it('has the address of the template, so relative files resolve', () => {
    open();
    cy.get('#frame').then($f => {
      const base = ($f[0] as HTMLIFrameElement).contentDocument!.querySelector('base')!.href;
      expect(base).to.match(/\/demo\/studio\/template\/page\.html$/);
    });
  });

  it('has a bare variant with ?new=empty', () => {
    cy.visit(`${STUDIO}?new=empty`);
    ready();
    cy.then(() => expect(outline()).to.equal(''));
    source().then(doc => expect(doc.querySelector('fx-fore > fx-group')).to.equal(null));
  });

  it('takes any page as the template with ?template=', () => {
    cy.visit(`${STUDIO}?template=samples/contact.html`);
    ready();
    cy.get('#name').should('have.text', 'untitled.html');
    cy.then(() => expect(refs()).to.deep.equal(['name', 'email']));
  });

  it('falls back to a bare page, and says so, when the template is missing', () => {
    const alerts: string[] = [];
    cy.on('window:alert', t => alerts.push(t));
    cy.visit(`${STUDIO}?template=template/nothing-here.html`);
    ready();
    cy.get('#name').should('have.text', 'untitled.html');
    cy.then(() => {
      expect(alerts.join(' ')).to.contain('nothing-here.html was not found');
      expect(q('fx-fore')).to.not.equal(null);
    });
  });
});
