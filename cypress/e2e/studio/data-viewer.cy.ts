import { add, afterRender, open, q, source } from '../../support/studio';

const lensText = () => q('fx-lens .instance-view')?.textContent?.replace(/\s+/g, ' ') ?? '';

describe('studio: the data of the page (fx-lens)', () => {
  beforeEach(() => {
    open();
    add('text', { label: 'Name' });
  });

  it('is off to begin with', () => {
    cy.get('#data').should('have.attr', 'aria-pressed', 'false');
    cy.then(() => expect(q('fx-lens')).to.equal(null));
  });

  it('shows the data in the page when Data is pressed', () => {
    afterRender(() => cy.get('#data').click());
    cy.get('#data').should('have.attr', 'aria-pressed', 'true');
    cy.wrap(null, { timeout: 10000 }).should(() => {
      expect(q('fx-lens'), 'the viewer').to.not.equal(null);
      expect(lensText()).to.contain('name');
    });
  });

  it('knows nothing of the studio ids', () => {
    afterRender(() => cy.get('#data').click());
    cy.wrap(null, { timeout: 10000 }).should(() => expect(lensText()).to.contain('name'));
    cy.then(() => expect(lensText()).to.not.contain('data-fs'));
  });

  it('is not part of the page that is saved', () => {
    afterRender(() => cy.get('#data').click());
    source().then(doc => {
      expect(doc.querySelector('fx-lens')).to.equal(null);
      expect(doc.documentElement.outerHTML).to.not.contain('lens');
    });
  });

  it('goes away when Data is pressed again', () => {
    afterRender(() => cy.get('#data').click());
    afterRender(() => cy.get('#data').click());
    cy.get('#data').should('have.attr', 'aria-pressed', 'false');
    cy.then(() => expect(q('fx-lens')).to.equal(null));
  });

  it('stays while editing', () => {
    afterRender(() => cy.get('#data').click());
    add('number', { label: 'Age' });
    cy.wrap(null, { timeout: 10000 }).should(() => {
      expect(q('fx-lens')).to.not.equal(null);
      expect(lensText()).to.contain('age');
    });
  });

  it('keeps the gear and the toolbar clear of the viewer', () => {
    afterRender(() => cy.get('#data').click());
    cy.wrap(null, { timeout: 10000 }).should(() => expect(lensText()).to.contain('name'));
    cy.get('#frame').then($f => {
      const lens = ($f[0] as HTMLIFrameElement).contentDocument!.querySelector('fx-lens')!.getBoundingClientRect();
      const left = $f[0].getBoundingClientRect().left + lens.left;
      cy.get('#gear').then($g => expect($g[0].getBoundingClientRect().right, 'gear').to.be.at.most(left));
      cy.get('#tools').then($t => expect($t[0].getBoundingClientRect().right, 'toolbar').to.be.at.most(left));
    });
  });

  it('shows what is typed in preview', () => {
    afterRender(() => cy.get('#data').click());
    afterRender(() => cy.get('#edit').uncheck());
    cy.then(() => cy.wrap(q('fx-control input')!).type('Grace', { force: true }).blur({ force: true }));
    cy.wrap(null, { timeout: 10000 }).should(() => expect(lensText()).to.contain('Grace'));
  });
});
