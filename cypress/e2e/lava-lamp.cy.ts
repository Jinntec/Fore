describe('Lava Lamp demo', () => {
  const visibleBlobs = () => cy.get('.blob:not([style*="display: none"])');
  const slider = (label: string) => cy.contains('.controls fx-control', label).find('input');

  beforeEach(() => {
    cy.visit('lava-lamp.html');
    cy.get('fx-fore').should('have.attr', 'data-on', 'true');
  });

  it('moves the wax by itself', () => {
    visibleBlobs().should('have.length', 7);
    cy.get('.blob')
      .first()
      .invoke('attr', 'style')
      .then(before => {
        cy.get('.blob').first().invoke('attr', 'style').should('not.equal', before);
      });
  });

  it('changes the number and size of blobs', () => {
    slider('Blobs').invoke('val', 3).trigger('input');
    visibleBlobs().should('have.length', 3);
    cy.contains('.controls output', /^3$/);

    slider('Size').invoke('val', 30).trigger('input');
    cy.get('.blob')
      .first()
      .should('have.attr', 'style')
      .and('match', /r: (2[6-9]|3\d)/);
  });

  it('applies a colour preset', () => {
    cy.contains('button', 'Ocean').click();
    cy.get('fx-fore').should('have.attr', 'style').and('contain', '#2fe0d0');
    cy.contains('.controls output', '#0b2a6b');
  });

  it('switches off and on again', () => {
    cy.contains('button', 'Switch off').click();
    cy.get('fx-fore').should('have.attr', 'data-on', 'false');
    cy.get('.blob')
      .first()
      .invoke('attr', 'style')
      .then(before => {
        // eslint-disable-next-line cypress/no-unnecessary-waiting
        cy.wait(400);
        cy.get('.blob').first().should('have.attr', 'style', before);
      });

    cy.contains('button', 'Switch on').click();
    cy.get('fx-fore').should('have.attr', 'data-on', 'true');
    cy.get('.blob')
      .first()
      .invoke('attr', 'style')
      .then(before => {
        cy.get('.blob').first().invoke('attr', 'style').should('not.equal', before);
      });
  });
});
