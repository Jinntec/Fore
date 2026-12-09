import { apply, clickAt, fill, frameDoc, open, ready, source, STUDIO, undo } from '../../support/studio';

const gear = () => cy.get('#gear');
const foreAttr = (name: string) => source().then(doc => doc.querySelector('fx-fore')!.getAttribute(name));

describe('studio: settings of the form (the gear)', () => {
  describe('on a new page', () => {
    beforeEach(() => open());

    it('has a plain Settings button in the top bar, next to Data, without a dot', () => {
      cy.get('.bar #data + #gear').should('be.visible').and('contain.text', 'Settings');
      gear().find('i').should('not.be.visible');
    });

    it('keeps the Settings button whatever is selected', () => {
      cy.get('.bar #gear').should('be.visible');
      clickAt('fx-group h3');
      cy.get('.bar #gear').should('be.visible');
      cy.get('#tools #gear').should('not.exist');
    });

    it('keeps the heading, the tabs and the buttons in view, and scrolls the tab', () => {
      gear().click();
      cy.get('#propsForm [data-tab="fx-bind"]').click();
      for (let i = 0; i < 6; i++) cy.get('#propsForm [data-add="bind"]').click();
      cy.get('#propsForm').then($f => {
        const form = $f[0];
        const section = form.querySelector('section:not([hidden])') as HTMLElement;
        expect(section.scrollHeight, 'the tab is longer than its space').to.be.greaterThan(section.clientHeight);
        expect(getComputedStyle(section).overflowY).to.equal('auto');
        expect(form.scrollHeight, 'the dialog itself does not scroll').to.be.at.most(form.clientHeight + 1);
      });
      cy.get('#propsForm h3').should('be.visible');
      cy.get('#applyProps').should('be.visible');
      cy.get('#cancelProps').click();
    });

    it('names the form in the heading by its id', () => {
      gear().click();
      fill({ id: 'orders' });
      apply();
      gear().click();
      cy.get('#propsForm h3').should('have.text', 'Fore#orders');
      cy.get('#cancelProps').click();
    });

    it('tells what to type, and what the switches do', () => {
      gear().click();
      cy.get('#propsForm [name="init-on"]').should('have.attr', 'placeholder', 'event to trigger init');
      cy.get('#propsForm [name="init-on-target"]').should('have.attr', 'placeholder', 'CSS selector');
      cy.get('#propsForm [name="ignore-expressions"]').should('have.attr', 'placeholder', 'CSS selector');
      for (const a of ['create-nodes', 'show-confirmation', 'strict'])
        cy.get(`#propsForm [name="${a}"]`).closest('label').find('small').invoke('text').should('have.length.greaterThan', 15);
      cy.get('#cancelProps').click();
    });

    it('opens the settings with a click on the form itself', () => {
      cy.get('#propsForm').should('not.be.visible');
      clickAt('fx-fore', 0.5, 0.97);
      cy.get('#propsForm h3').should('have.text', 'Fore');
      cy.get('#cancelProps').click();
    });

    it('draws a border around a form', () => {
      cy.wrap(null).should(() => {
        const f = frameDoc().querySelector('fx-fore') as HTMLElement;
        const style = frameDoc().defaultView!.getComputedStyle(f);
        expect(style.borderTopWidth).to.equal('2px');
        expect(style.borderTopColor).to.not.equal('rgba(0, 0, 0, 0)');
      });
    });

    it('opens the form dialog with the attribute names as labels', () => {
      gear().click();
      cy.get('#propsForm h3').should('have.text', 'Fore');
      cy.get('#propsForm .tagline').should('contain.text', '<fx-fore');
      for (const a of ['id', 'init-on', 'init-on-target', 'ignore-expressions', 'create-nodes', 'show-confirmation', 'strict'])
        cy.get(`#propsForm [name="${a}"]`).should('exist');
      cy.get('#propsForm [name="refresh-on-view"]').should('not.exist'); // deprecated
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

describe('studio: reopening a dialog right away', () => {
  it('keeps the new dialog working', () => {
    cy.visit(STUDIO);
    cy.window().should(w => expect((w as any).__studio.loads()).to.be.greaterThan(0));
    cy.get('#gear').click();
    // closing and opening in one go: the close event of the first one only arrives afterwards
    cy.window().then(win => {
      win.document.querySelector<HTMLElement>('#cancelProps')!.click();
      win.document.querySelector<HTMLElement>('#gear')!.click();
    });
    cy.wait(100);
    cy.get('#propsForm [data-tab="fx-instance"]').click();
    cy.get('#propsForm [data-panel="fx-instance"]').should('be.visible');
    cy.get('#cancelProps').click();
  });
});

