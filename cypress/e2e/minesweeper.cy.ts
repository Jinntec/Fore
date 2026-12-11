describe('Minesweeper demo', () => {
  const SIZE = 10;
  const MINES = 15;

  type Cell = { m: string; n: string; o: string };
  /** the cells of the default instance, in board order, as plain data */
  const cells = () =>
    cy.get('fx-fore.mines').then($f => {
      const data = $f[0].getModel().getDefaultInstance().getInstanceData();
      return {
        list: Array.from(data.querySelectorAll('r > c')).map((c: Element) => ({
          m: c.getAttribute('m'),
          n: c.getAttribute('n'),
          o: c.getAttribute('o'),
        })),
      };
    });

  const face = () => cy.get('button[title="new game"]');

  beforeEach(() => {
    cy.visit('minesweeper.html');
    cy.get('.board .cell').should('have.length', SIZE * SIZE);
  });

  it('lays out the mines and counts the neighbours', () => {
    cells().then(({ list: cs }: { list: Cell[] }) => {
      const mine = cs.map(c => c.m === '1');
      expect(mine.filter(Boolean)).to.have.length(MINES);
      cs.forEach((c, i) => {
        const [y, x] = [Math.floor(i / SIZE), i % SIZE];
        let n = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const [ny, nx] = [y + dy, x + dx];
            if ((dy || dx) && ny >= 0 && ny < SIZE && nx >= 0 && nx < SIZE && mine[ny * SIZE + nx])
              n++;
          }
        expect(c.n, `n of cell ${i}`).to.equal(String(n));
      });
    });
    face().should('contain', '🙂');
  });

  it('flags a cell with a right click', () => {
    cy.get('.cell').eq(0).rightclick();
    cy.get('.cell').eq(0).should('contain', '🚩');
    cy.get('[title="mines left"]').should('contain', String(MINES - 1));
    cy.get('.cell').eq(0).rightclick();
    cy.get('.cell').eq(0).should('not.contain', '🚩');
  });

  it('loses on a mine', () => {
    cells().then(({ list: cs }: { list: Cell[] }) => {
      const i = cs.findIndex(c => c.m === '1');
      cy.get('.cell').eq(i).click();
    });
    face().should('contain', '😵');
    cy.get('.cell.mine').should('have.length', MINES);
    cy.get('.toastify').should('contain', 'BOOM');
  });

  it('opens the empty area around a zero and wins once every safe cell is open', () => {
    cells().then(({ list: cs }: { list: Cell[] }) => {
      const zero = cs.findIndex(c => c.m === '0' && c.n === '0');
      if (zero < 0) return;
      cy.get('.cell').eq(zero).click();
      cy.get('.cell.open').should('have.length.greaterThan', 1);
    });

    // open the remaining safe cells one by one
    const openNextSafe = () => {
      cells().then(({ list: cs }: { list: Cell[] }) => {
        const i = cs.findIndex(c => c.m === '0' && c.o === '0');
        if (i < 0) return;
        cy.get('.cell').eq(i).click();
        cy.get('.cell').eq(i).should('have.class', 'open');
        openNextSafe();
      });
    };
    openNextSafe();

    face().should('contain', '😎');
    cy.get('.cell.open').should('have.length', SIZE * SIZE - MINES);
    cy.get('.verdict').should('contain', 'Flawless');
  });
});
