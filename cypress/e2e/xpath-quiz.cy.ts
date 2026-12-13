describe('XPath quiz demo', () => {
  const current = () => cy.get('fx-case:visible');
  const answerRight = () => current().find('.answer.right button').click();
  const answerWrong = () => current().find('.answer:not(.right) button').first().click();
  const next = () => current().find('.next button').click();

  beforeEach(() => {
    cy.visit('xpath-quiz.html');
    current().should('have.attr', 'id', 'q1');
    cy.get('.score').should('contain', '0 / 5');
  });

  it('shows the live results only after answering', () => {
    cy.get('#q1 .result').first().should('not.be.visible');
    answerRight();
    cy.get('#q1 .result').eq(1).should('be.visible').and('have.text', 'Whiskers, Grumpy');
    cy.get('.confetti').should('have.class', 'odd');
    cy.get('.score').should('contain', '1 / 5');

    // a second answer does not count
    answerWrong();
    cy.get('.score').should('contain', '1 / 5');
  });

  it('can be played through', () => {
    answerRight();
    next();
    current().should('have.attr', 'id', 'q2');
    answerWrong();
    cy.get('.toastify').should('contain', 'not the question');
    cy.get('#q2 .result').eq(2).should('have.text', '8');
    next();
    answerRight();
    cy.get('.confetti').should('have.class', 'even');
    next();
    answerRight();
    next();
    answerRight();
    next();
    current().should('have.attr', 'id', 'done');
    cy.get('#done h2').should('have.text', '4 out of 5');

    current().find('.again button').click();
    current().should('have.attr', 'id', 'q1');
    cy.get('.score').should('contain', '0 / 5');
  });
});
