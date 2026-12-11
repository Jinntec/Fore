describe('Game of Life demo', () => {
  const alive = '.cell[data-alive="1"]';

  beforeEach(() => {
    cy.visit('game-of-life.html');
    cy.get('.board .cell').should('have.length', 32 * 20);
  });

  it('builds the board and loads the FORE pattern', () => {
    cy.get(alive).should('have.length', 45);
    cy.get('.stats').should('contain', 'generation').and('contain', '0');
  });

  it('moves a glider one cell down and right in four steps', () => {
    cy.get('select').select('Glider');
    cy.get(alive).should('have.length', 5);
    cy.get('.cell').then(cells => {
      const before = [...cells]
        .map((c, i) => (c.dataset.alive === '1' ? i : -1))
        .filter(i => i >= 0);
      for (let i = 0; i < 4; i++) {
        cy.contains('button', 'Step').click();
        cy.get('.stats b')
          .first()
          .should('have.text', String(i + 1));
      }
      cy.get('.cell').should(after => {
        const now = [...after]
          .map((c, i) => (c.dataset.alive === '1' ? i : -1))
          .filter(i => i >= 0);
        expect(now).to.deep.equal(before.map(i => i + 32 + 1));
      });
    });
  });

  it('toggles a cell by clicking and clears the board', () => {
    cy.contains('button', 'Clear').click();
    cy.get(alive).should('have.length', 0);
    cy.get('.cell').eq(5).click();
    cy.get('.cell').eq(5).should('have.attr', 'data-alive', '1');
    cy.get('.cell').eq(5).click();
    cy.get('.cell').eq(5).should('have.attr', 'data-alive', '0');
  });

  it('runs until paused, and stops by itself when everybody died', () => {
    cy.contains('button', 'Run').click();
    cy.get('.stats b')
      .first()
      .should(b => expect(+b.text()).to.be.greaterThan(2));
    cy.contains('button', 'Pause').click();
    cy.get('fx-fore').should('have.attr', 'data-running', 'false');

    cy.contains('button', 'Clear').click();
    cy.get('.cell').eq(40).click();
    cy.contains('button', 'Run').click();
    cy.get('.toastify').should('contain', 'Everybody died');
    cy.get('fx-fore').should('have.attr', 'data-running', 'false');
    cy.get('.stats b').first().should('have.text', '1');
  });
});
