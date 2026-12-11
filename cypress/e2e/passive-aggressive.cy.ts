describe('Passive-aggressive form demo', () => {
  const field = (ref: string) => cy.get(`fx-control[ref="${ref}"] input`);
  const submit = () => cy.contains('button', 'Sign up').click({ force: true });

  beforeEach(() => {
    cy.visit('passive-aggressive.html');
    cy.get('.mood').should('contain', 'Take your time');
  });

  it('gets less patient with every failed submit', () => {
    submit();
    cy.get('.mood').should('contain', 'Failed attempts: 1');
    cy.get('fx-control[ref="email"] fx-alert')
      .should('be.visible')
      .and('contain', 'has an @ in it');

    submit();
    cy.get('.mood').should('contain', 'Failed attempts: 2');
    cy.get('fx-control[ref="password"] fx-alert').should('contain', 'uppercase letter');

    submit();
    cy.get('.mood').should('contain', 'The button is getting nervous');
  });

  it('gets louder with every failed submit', () => {
    submit();
    cy.get('.toastify').should('have.length', 1);
    cy.get('.toastify.sticky-message, .toastify.error').should('not.exist');

    submit();
    submit();
    cy.get('.toastify.sticky-message').should('have.length', 1).and('contain', 'on purpose');

    submit();
    cy.get('.toastify.error').should('have.length', 1).and('contain', 'We have all day');

    submit();
    cy.get('.toastify.error.appearance-banner').should('have.length', 1).and('contain', 'Sigh');
    // the sticky ones are still there
    cy.get('.toastify.sticky-message').should('have.length', 1);
  });

  it('lets the button dodge after three failures', () => {
    submit();
    submit();
    submit();
    cy.get('.mood').should('contain', 'Failed attempts: 3');
    cy.get('.dodge').trigger('mouseover');
    cy.get('.dodge').should('have.attr', 'style').and('not.contain', 'translate(0px, 0px)');
  });

  it('accepts a valid sign-up', () => {
    field('name').type('Ada');
    field('email').type('ada@example.com');
    field('age').type('36');
    field('password').type('Secret12');
    cy.get('fx-control[ref="terms"] input').check();
    submit();
    cy.get('.done').should('contain', 'Welcome aboard');
  });
});
