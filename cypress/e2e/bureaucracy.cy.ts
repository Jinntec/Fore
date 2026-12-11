describe('Bureaucracy demo', () => {
  /** takes a number, waits for it to be called and approaches the counter */
  const visit = (counter: string) => {
    cy.contains('button', 'Take a number').click();
    cy.get('.queue', { timeout: 10000 }).should($q => {
      const serving = Number($q.find('b').text());
      const ticket = Number($q.find('.yours').text().replace(/\D/g, ''));
      expect(ticket).to.be.greaterThan(0);
      expect(serving).to.be.at.least(ticket);
    });
    cy.contains('.counter', counter).contains('button', 'Approach the counter').click();
  };
  const folder = () => cy.get('.folder');

  beforeEach(() => {
    cy.visit('bureaucracy.html');
    cy.get('.counter').should('have.length', 5);
  });

  it('sends you away without a number', () => {
    cy.contains('.counter', 'Counter 1').contains('button', 'Approach').click();
    cy.get('.toastify').should('contain', 'Take a number first');
    folder().should('contain', 'Empty');
  });

  it('grants the permit, eventually', () => {
    visit('Counter 1');
    folder().should('contain', 'Form 12');
    visit('Counter 2');
    folder().should('contain', 'Stamp of Identity');

    // the deadlock: residence needs the fee, the fee needs the residence
    visit('Counter 3');
    cy.get('.toastify').should('contain', 'Missing: Receipt of Fee or Form 0');
    visit('Counter 4');
    visit('Counter 5');
    cy.get('.counter.basement').should('contain', 'Room 0');

    visit('Room 0');
    folder().should('contain', 'Form 0');
    visit('Counter 3');
    folder().should('contain', 'Certificate of Residence');
    visit('Counter 4');
    folder().should('contain', 'Receipt of Fee');
    visit('Counter 5');
    cy.get('.granted').should('contain', 'Permit 42/7b granted');
  });
});
