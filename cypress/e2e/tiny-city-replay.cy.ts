/**
 * Tiny City - the replay panel: a recorded game played through the application's own actions.
 */
describe('Tiny City replay', () => {
  const progress = () => cy.get('.replay-progress');

  beforeEach(() => {
    cy.visit('tiny-city/index.html');
    cy.get('#map .tile').should('have.length', 144);
  });

  it('plays the demo to the objective and then gives the own city back', () => {
    cy.contains('.tool', 'House').click();
    cy.get('#map .tile').eq(0).click();
    cy.get('.stat-treasury').should('contain', '9,500');

    cy.get('.replay-open button').click();
    cy.get('.stat-treasury').should('contain', '10,000');
    cy.get('.next-day').should('not.be.visible');
    cy.get('.palette').should('not.be.visible');

    cy.get('.replay-progress', { timeout: 90000 }).should('contain', ', finished');
    cy.get('.goal-reached').should('contain', 'Goal reached on day 14');
    cy.get('.replay-pause').should('not.be.visible');

    cy.get('.replay-close button').click();
    cy.get('.stat-treasury').should('contain', '9,500');
    cy.get('.stat-day').should('have.text', '1');
    cy.get('#map .tile').eq(0).should('have.attr', 'data-type', 'house');
    cy.get('.next-day').should('be.visible');
  });

  it('pauses, steps one move and does not let tiles be changed', () => {
    cy.get('.replay-open button').click();
    progress().should('not.contain', 'move 0 of');
    cy.get('.replay-pause button').click();
    // longer than two ticks of the clock
    cy.wait(1200);
    progress()
      .invoke('text')
      .then(text => {
        const move = Number(/move (\d+)/.exec(text)![1]);
        cy.wait(1200);
        progress().should('contain', `move ${move} of`);
        cy.get('.replay-step button').click();
        progress().should('contain', `move ${move + 1} of`);
      });
    cy.get('#map .tile').last().click();
    cy.get('#map .tile').last().should('have.attr', 'data-type', 'grass');
  });

  it('explains the technique in a dialog whose model counts are true', () => {
    cy.get('.tech-open button').click();
    cy.get('#tech-dialog').should('be.visible');
    cy.get('fx-model > fx-instance')
      .its('length')
      .then(count => {
        cy.get('.tech-instances').should('have.text', String(count));
      });
    cy.get('fx-model > fx-bind[calculate]')
      .its('length')
      .then(count => {
        cy.get('.tech-binds').should('have.text', String(count));
      });
    cy.get('.tech-close button').click();
    cy.get('#tech-dialog').should('not.be.visible');
  });
});
