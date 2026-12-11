describe('Adventure demo', () => {
  const go = (label: string) => cy.contains('button', label).click();

  beforeEach(() => {
    cy.visit('adventure.html');
    cy.get('h2').should('have.text', 'The Document Root');
  });

  it('is locked without the right item', () => {
    go('Go down into the');
    cy.get('h2').should('have.text', 'The <body>');
    go('South, to the validator');
    cy.get('.toastify').should('contain', 'without a DOCTYPE').and('contain', 'in its <head>');
    cy.get('h2').should('have.text', 'The <body>');
  });

  it('gives a hint for the next step', () => {
    go('Hint');
    cy.get('.toastify').should('contain', 'into the <head> and take it');
    go('Climb into the');
    go('Take DOCTYPE');
    go('Hint');
    cy.get('.toastify').should('contain', 'look in the divs');
  });

  it('can be played to the end and restarted', () => {
    go('Climb into the');
    cy.get('h2').should('have.text', 'The <head>');
    go('Take DOCTYPE');
    cy.get('.status').should('contain', 'Carrying: DOCTYPE');
    cy.contains('button', 'Take DOCTYPE').should('not.exist');

    go('Back to the root');
    go('Go down into the');
    go('East, into the divs');
    go('Take !important');
    go('Find your way back');
    go('South, to the validator');
    cy.get('h2').should('have.text', "The Validator's Office");
    go('West, to Lost and Found');
    cy.get('h2').should('have.text', 'Lost and Found');
    go('Take </p>');

    cy.get('.toastify').should('contain', 'You close yourself properly');
    cy.get('.the-end').should('contain', 'THE END');
    cy.get('.status')
      .should('contain', 'Carrying: DOCTYPE, !important, </p>')
      .and('contain', '7 moves');

    go('Restart');
    cy.get('h2').should('have.text', 'The Document Root');
    cy.get('.status').should('contain', 'Carrying: nothing').and('contain', '0 moves');
    cy.get('.the-end').should('have.text', '');
  });
});
