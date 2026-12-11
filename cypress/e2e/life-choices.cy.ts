describe('Life choices (undo) demo', () => {
  const choose = (label: string) => cy.contains('.choices button', label).click();
  const money = () => cy.get('.stats b');
  const timeline = () => cy.get('.timeline fx-repeatitem');

  beforeEach(() => {
    cy.visit('life-choices.html');
    money().should('have.text', '1000 Thalers');
  });

  it('undoes and redoes a choice as one step', () => {
    choose('llama farmer');
    money().should('have.text', '200 Thalers');
    choose('Learn XForms');
    money().should('have.text', '700 Thalers');
    timeline().should('have.length', 2);

    cy.contains('button', 'Undo').click();
    money().should('have.text', '200 Thalers');
    timeline().should('have.length', 1);
    cy.get('.stats').should('contain', 'Happiness: 75');

    cy.contains('button', 'Undo').click();
    money().should('have.text', '1000 Thalers');
    timeline().should('have.length', 0);
    cy.get('.verdict').should('contain', 'Nothing to regret yet');

    cy.contains('button', 'Redo').click();
    cy.contains('button', 'Redo').click();
    money().should('have.text', '700 Thalers');
    timeline().should('have.length', 2);
  });

  it('undoes with the keyboard', () => {
    choose('Text your ex');
    cy.get('.stats').should('contain', 'Regret: 40');
    cy.get('body').type('{ctrl}z');
    cy.get('.stats').should('contain', 'Regret: 0');
    cy.get('body').type('{ctrl}{shift}z');
    cy.get('.stats').should('contain', 'Regret: 40');
  });
});
