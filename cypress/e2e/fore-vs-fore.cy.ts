describe('Fore vs. Fore demo', () => {
  const LINES = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8],
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8],
    [0, 4, 8],
    [2, 4, 6],
  ];
  const judge = (b: string[]) => {
    const won = LINES.find(([a, c, d]) => b[a] && b[a] === b[c] && b[c] === b[d]);
    if (won) return b[won[0]];
    return b.every(Boolean) ? 'draw' : '';
  };
  const board = () => cy.get('.board fx-repeatitem');

  beforeEach(() => {
    cy.visit('fore-vs-fore.html');
    board().should('have.length', 9);
    cy.get('.tally').should('contain', 'X 0 · O 0 · draws 0');
  });

  it('plays two games to the end and keeps score', () => {
    cy.contains('button', 'Start a game').click();
    cy.contains('button', 'Rematch', { timeout: 40000 });
    board().then($cells => {
      const b = [...$cells].map(c => c.textContent.trim());
      const result = judge(b);
      expect(result, b.join('|')).to.not.equal('');
      const xs = b.filter(v => v === 'X').length;
      const os = b.filter(v => v === 'O').length;
      // X went first
      expect(xs - os).to.be.oneOf([0, 1]);
      cy.get('.tally').should(
        'contain',
        result === 'draw' ? 'draws 1' : result === 'X' ? 'X 1' : 'O 1',
      );
    });
    cy.get('#x-player .says').should('not.contain', 'I have read a book');

    cy.contains('button', 'Rematch').click();
    cy.get('.result').should('contain', 'thinking');
    cy.get('.result', { timeout: 40000 }).should('not.contain', 'thinking');
    cy.get('.tally').should($t => {
      const sum = $t
        .text()
        .match(/\d+/g)
        .reduce((a, n) => a + Number(n), 0);
      expect(sum).to.equal(2);
    });
  });
});
