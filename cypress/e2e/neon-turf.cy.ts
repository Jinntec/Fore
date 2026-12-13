describe('Neon Turf demo', () => {
  const score = (player: 'a' | 'b') => cy.get(`.scores .${player} b`);
  const squares = (style: string) => (style.match(/M/g) || []).length;

  beforeEach(() => {
    cy.visit('neon-turf.html');
    cy.get('.clock').should('contain', '500 ticks left');
  });

  it('puts both cycles on the grid with a lane three cells wide', () => {
    score('a').should('have.text', '3');
    score('b').should('have.text', '3');
    cy.get('.land.a')
      .invoke('attr', 'style')
      .should(style => expect(squares(style)).to.equal(3));
    cy.get('.land.b')
      .invoke('attr', 'style')
      .should(style => expect(squares(style)).to.equal(3));
    cy.get('.verdict').should('contain', 'Press Run');
  });

  it('moves both cycles one cell per step and grows their turf', () => {
    cy.get('.head.a')
      .invoke('attr', 'style')
      .then(before => {
        cy.contains('button', 'Step').click();
        cy.get('.clock').should('contain', '499 ticks left');
        cy.get('.head.a').invoke('attr', 'style').should('not.equal', before);
      });
    score('a').should(b => expect(+b.text()).to.be.greaterThan(3));
    score('b').should(b => expect(+b.text()).to.be.greaterThan(3));
    cy.get('.comet.a .t1').invoke('attr', 'style').should('contain', ' L');
  });

  it('flashes the winner when the clock runs out, and clears it on reset', () => {
    // a short match: shorten the clock in the model before starting
    cy.get('fx-fore').then($fore => {
      const state = ($fore[0] as any).getModel().getInstance('state').getDefaultContext();
      state.querySelector('ticks').textContent = '20';
    });
    cy.contains('button', 'Run').click();
    cy.get('fx-fore')
      .should('have.attr', 'data-winner')
      .and('match', /^(a|b|draw)$/);
    cy.get('.toastify')
      .invoke('text')
      .should('match', /cells to|draw/);
    cy.get('fx-fore').then($fore => {
      const winner = $fore.attr('data-winner');
      const land = winner === 'draw' ? '.land.a' : `.land.${winner}`;
      cy.get(land).should('have.css', 'animation-name').and('contain', 'win-flash');
    });

    cy.contains('button', 'Reset').click();
    cy.get('fx-fore').should('have.attr', 'data-winner', '');
    cy.get('.land.a').should('have.css', 'animation-name', 'none');
  });

  it('runs until paused, and resets to the start', () => {
    cy.contains('button', 'Run').click();
    cy.get('fx-fore').should('have.attr', 'data-running', 'true');
    cy.get('.clock').should(c => expect(parseInt(c.text(), 10)).to.be.lessThan(490));
    cy.contains('button', 'Pause').click();
    cy.get('fx-fore').should('have.attr', 'data-running', 'false');
    score('a').should(b => expect(+b.text()).to.be.greaterThan(10));

    cy.contains('button', 'Reset').click();
    cy.get('.clock').should('contain', '500 ticks left');
    score('a').should('have.text', '3');
    score('b').should('have.text', '3');
  });
});
