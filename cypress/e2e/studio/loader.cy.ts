import { ready, refs } from '../../support/studio';

const PAGE = 'studio/samples/editable.html';

describe('studio: the Edit button on a page (auto-studio)', () => {
  it('shows up on a page with <fx-fore studio>', () => {
    cy.visit(PAGE);
    cy.get('a.fore-studio-edit').should('be.visible').and('have.text', 'Edit');
  });

  it('is not there without the attribute', () => {
    cy.visit('studio/samples/editable-plain.html');
    cy.get('fx-fore').should('exist');
    cy.get('a.fore-studio-edit').should('not.exist');
  });

  it('opens this page in the studio', () => {
    cy.visit(PAGE);
    cy.get('a.fore-studio-edit').click();
    cy.location('pathname').should('match', /studio\/index\.html$/);
    cy.location('search').should('contain', 'open=');
    ready();
    cy.get('#name').should('have.text', 'editable.html');
    cy.wrap(null).should(() => expect(refs()).to.deep.equal(['name']));
  });

  it('shows up on any page with ?studio, for the first form', () => {
    cy.visit('studio/samples/editable-plain.html?studio');
    cy.get('a.fore-studio-edit').should('be.visible');
  });

  it('?studio=<id> picks the form by id and ignores other ids', () => {
    cy.visit('studio/samples/editable-plain.html?studio=nothing-here');
    cy.get('fx-fore').should('exist');
    cy.get('a.fore-studio-edit').should('not.exist');
  });

  it('opens the page without the ?studio parameter, so it is edited as it is', () => {
    cy.visit('studio/samples/editable-plain.html?studio');
    cy.get('a.fore-studio-edit')
      .should('have.attr', 'href')
      .and('match', /open=[^&]*editable-plain\.html(&|$)/)
      .and('not.contain', 'studio%3D');
    cy.get('a.fore-studio-edit').click();
    ready();
    cy.get('#name').should('have.text', 'editable-plain.html');
  });

  describe('on a documentation page (forms in demo-snippet templates)', () => {
    it('offers the form the id names and opens that example', () => {
      cy.visit('on-event-defer.html?studio=booted');
      cy.get('a.fore-studio-edit').should('have.attr', 'href').and('contain', 'snippet=2');
      cy.get('a.fore-studio-edit').click();
      ready();
      cy.get('#name').should('contain.text', 'on-event-defer-example-2.html');
    });

    it('?studio alone offers the first example', () => {
      cy.visit('on-event-defer.html?studio');
      cy.get('a.fore-studio-edit').should('have.attr', 'href').and('contain', 'snippet=1');
    });
  });

  it('is not part of the production bundle entry', () => {
    cy.readFile('index-build.js').should('not.contain', 'auto-studio');
    cy.readFile('index.js').should('contain', 'auto-studio');
  });
});
