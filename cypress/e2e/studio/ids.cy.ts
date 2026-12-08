import { add, apply, chooseTile, fill, open, openContents, source } from '../../support/studio';

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Ids</title></head>
<body>
<fx-fore>
  <fx-model>
    <fx-instance type="html"><data><a></a></data></fx-instance>
    <fx-instance id="instance1" type="html"><data></data></fx-instance>
    <fx-submission id="save" url="#echo"></fx-submission>
    <fx-submission id="load" url="#echo"></fx-submission>
  </fx-model>
  <fx-group><h3 id="dialog1">Taken</h3></fx-group>
</fx-fore>
</body></html>`;

const tab = (name: string) => {
  cy.get('#gear').click();
  cy.get(`#propsForm [data-tab="${name}"]`).click();
};
const addCard = (kind: string) => cy.get(`#propsForm [data-add="${kind}"]`).click();
const newAction = (tag: string) => {
  chooseTile('button');
  addCard('action');
  cy.get('#propsForm [name="a0-tag"]').select(tag);
};

describe('studio: ids and references to them', () => {
  beforeEach(() => {
    open();
    openContents(PAGE);
  });

  it('suggests a free id for each new instance', () => {
    tab('fx-instance');
    addCard('instance');
    cy.get('#propsForm [name="i2-id"]').should('have.value', 'instance2').and('have.focus');
    addCard('instance');
    cy.get('#propsForm [name="i3-id"]').should('have.value', 'instance3');
    apply();
    source().then(doc => {
      expect([...doc.querySelectorAll('fx-instance[id]')].map(i => i.id)).to.deep.equal(['instance1', 'instance2', 'instance3']);
    });
  });

  it('suggests a free id for a new submission, and typing replaces it', () => {
    tab('fx-submission');
    addCard('submission');
    cy.get('#propsForm [name="s2-id"]').should('have.value', 'submission1');
    cy.focused().type('send', { delay: 0 });
    cy.get('#propsForm [name="s2-id"]').should('have.value', 'send');
    cy.get('#cancelProps').click();
  });

  it('gives a new dialog an id the page does not use', () => {
    add('dialog');
    source().then(doc => expect(doc.querySelector('dialog')!.id).to.equal('dialog2'));
  });

  it('lists the submissions for fx-send, the first one chosen', () => {
    newAction('fx-send');
    cy.get('#propsForm [name="a0-submission"]').should('have.value', 'save');
    cy.get('#propsForm [name="a0-submission"] option').should('have.length', 2);
    cy.get('#propsForm [name="a0-submission"]').select('load');
    apply();
    source().then(doc => expect(doc.querySelector('fx-send')!.getAttribute('submission')).to.equal('load'));
  });

  it('says where to make a target when there is none', () => {
    newAction('fx-toggle');
    cy.get('#propsForm [data-card="action:0"]').should('contain.text', 'add a Switch or Tabs first');
    cy.get('#applyProps').should('be.disabled');
    cy.get('#cancelProps').click();
  });
});
