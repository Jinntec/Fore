import { apply, fill, open, ready, source, STUDIO, undo } from '../../support/studio';

const gear = () => cy.get('#gear');
const foreAttr = (name: string) => source().then(doc => doc.querySelector('fx-fore')!.getAttribute(name));

describe('studio: settings of the form (the gear)', () => {
  describe('on a new page', () => {
    beforeEach(() => open());

    it('shows a gear at the upper right of the form, without a dot', () => {
      gear().should('be.visible');
      gear().find('i').should('not.be.visible');
      cy.get('#frame').then($f => {
        const fore = ($f[0] as HTMLIFrameElement).contentDocument!.querySelector('fx-fore')!.getBoundingClientRect();
        const fr = $f[0].getBoundingClientRect();
        cy.get('#gear').then($g => {
          const g = $g[0].getBoundingClientRect();
          expect(Math.abs(g.right - (fr.left + fore.right)), 'at the right edge of the form').to.be.lessThan(20);
          expect(Math.abs(g.top - (fr.top + fore.top)), 'at the top of the form').to.be.lessThan(20);
        });
      });
    });

    it('opens the form dialog with the attribute names as labels', () => {
      gear().click();
      cy.get('#propsForm h3').should('have.text', 'Edit form');
      cy.get('#propsForm .tagline').should('contain.text', '<fx-fore');
      for (const a of ['id', 'init-on', 'init-on-target', 'ignore-expressions', 'create-nodes', 'show-confirmation', 'strict', 'refresh-on-view'])
        cy.get(`#propsForm [name="${a}"]`).should('exist');
      cy.get('#propsForm [name="wait-for"]').should('not.exist'); // deprecated: only where already used
      cy.get('#cancelProps').click();
    });

    it('writes attributes to the form, and removes them when emptied', () => {
      gear().click();
      fill({ 'init-on': 'click', 'init-on-target': 'document', strict: true });
      apply();
      foreAttr('init-on').should('equal', 'click');
      foreAttr('init-on-target').should('equal', 'document');
      foreAttr('strict').should('equal', '');
      gear().find('i').should('be.visible');
      gear().click();
      fill({ 'init-on': '', 'init-on-target': '', strict: false });
      apply();
      foreAttr('init-on').should('equal', null);
      foreAttr('strict').should('equal', null);
      gear().find('i').should('not.be.visible');
    });

    it('is one step in the history, and cancel changes nothing', () => {
      gear().click();
      fill({ id: 'main' });
      cy.get('#cancelProps').click();
      foreAttr('id').should('equal', null);
      gear().click();
      fill({ id: 'main' });
      apply();
      foreAttr('id').should('equal', 'main');
      undo();
      foreAttr('id').should('equal', null);
    });

    it('is not there in preview', () => {
      cy.get('#edit').uncheck();
      gear().should('not.be.visible');
    });

    it('is still the same page after settings changed (the form keeps its content)', () => {
      gear().click();
      fill({ id: 'main' });
      apply();
      source().then(doc => expect(doc.querySelectorAll('fx-fore > fx-group').length).to.equal(1));
    });
  });

  it('never covers the toolbar, even on a short form', () => {
    open();
    cy.get('#tools').should('be.visible');
    cy.get('#gear').then($g => {
      const g = $g[0].getBoundingClientRect();
      cy.get('#tools').then($t => {
        const t = $t[0].getBoundingClientRect();
        const overlap = g.right > t.left && g.left < t.right && g.bottom > t.top && g.top < t.bottom;
        expect(overlap, 'gear and toolbar overlap').to.be.false;
      });
    });
  });

  describe('on a page that waits for an event', () => {
    beforeEach(() => {
      cy.visit(`${STUDIO}?open=${encodeURIComponent('/demo/on-event-defer.html')}&snippet=1`);
      ready();
    });

    it('shows the dot and the attributes the form was written with', () => {
      gear().find('i').should('be.visible');
      gear().click();
      cy.get('#propsForm [name="init-on"]').should('have.value', 'click');
      cy.get('#propsForm .tagline').should('contain.text', 'id="first"').and('contain.text', 'init-on="click"');
      cy.get('#cancelProps').click();
    });
  });

  it('shows the attributes of an example that starts on a document event', () => {
    cy.visit(`${STUDIO}?open=${encodeURIComponent('/demo/on-event-defer.html')}&snippet=2`);
    ready();
    gear().click();
    cy.get('#propsForm [name="init-on"]').should('have.value', 'boot');
    cy.get('#propsForm [name="init-on-target"]').should('have.value', 'document');
    cy.get('#cancelProps').click();
  });
});
