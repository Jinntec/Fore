import { apply, binds, chooseTile, clickAt, fill, open, openContents, q, source } from '../../support/studio';

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Nested forms</title></head>
<body>
<div class="wrap">
<fx-fore id="outer">
  <fx-model>
    <fx-instance id="todos" shared type="html"><data><todo>one</todo></data></fx-instance>
    <fx-instance id="private" type="html"><data><secret></secret></data></fx-instance>
  </fx-model>
  <fx-fore id="inner">
    <fx-model><fx-instance type="html"><data><message>hi</message></data></fx-instance></fx-model>
    <fx-group><h3>Inner</h3><fx-control ref="message"><label>Message</label></fx-control></fx-group>
  </fx-fore>
</fx-fore>
</div>
</body></html>`;

const edit = (sel: string) => {
  clickAt(sel);
  cy.get('#tools').should('be.visible');
  cy.get('#editprops').click();
};
const offered = () =>
  cy.get('#propsForm [data-pick="name"] option').then($o => [...$o].map(o => (o as HTMLOptionElement).value).filter(Boolean));

describe('studio: a form inside a form', () => {
  beforeEach(() => {
    open();
    openContents(PAGE);
    cy.wrap(null).should(() => expect(q('#inner.fx-ready')).to.not.be.null);
  });

  it('offers its own data and what the outer form shares, not the rest', () => {
    edit('#inner fx-control');
    offered().should('include', 'message').and('include', "instance('todos')/todo");
    offered().should(list => expect(list.join(' ')).to.not.contain('private'));
    cy.get('#cancelProps').click();
  });

  it('opens the settings of the inner form with a click on it, not those of the outer one', () => {
    clickAt('#inner', 0.5, 0.97);
    cy.get('#propsForm h3').should('have.text', 'Fore#inner');
    cy.get('#propsForm .tagline').should('contain.text', 'id="inner"');
    cy.get('#cancelProps').click();
  });

  it('opens the settings of a form that sits in a wrapping element, and does not select the wrapper', () => {
    cy.get('#propsForm').should('not.be.visible');
    clickAt('#outer', 0.5, 0.97);
    cy.get('#propsForm h3').should('have.text', 'Fore#outer');
    cy.get('#propsForm .tagline').should('contain.text', 'id="outer"');
    cy.get('#cancelProps').click();
    cy.get('#tools').should('have.class', 'root');
  });

  it('lets go of a selection with Escape', () => {
    clickAt('#inner h3');
    cy.get('#tools').should('not.have.class', 'root');
    cy.get('body').type('{esc}');
    cy.get('#tools').should('have.class', 'root');
  });

  it('binds a field to the shared data', () => {
    edit('#inner fx-control');
    cy.get('#propsForm [data-pick="name"]').select("instance('todos')/todo");
    apply();
    source().then(doc => {
      expect(doc.querySelector('#inner fx-control')!.getAttribute('ref')).to.equal("instance('todos')/todo");
    });
  });
});

describe('studio: a control with src', () => {
  beforeEach(() => {
    open('?open=../date-parts.html&snippet=1');
    cy.wrap(null, { timeout: 10000 }).should(() => expect(q('fx-control[src] fx-fore.fx-ready')).to.not.be.null);
    clickAt('fx-control[src] > label');
    cy.get('#tools').should('be.visible');
    cy.get('#editprops').click();
  });

  const control = (check: (c: Element) => void) =>
    source().then(doc => check(doc.querySelector('fx-control[src]')!));

  it('shows the file, and no kind of input to put in its place', () => {
    cy.get('#propsForm [name="src"]').should('have.value', 'date-parts/date.html');
    cy.get('#propsForm [name="type"]').should('not.exist');
    cy.get('#cancelProps').click();
  });

  it('opens the file of the form in a tab of its own, and leaves this page alone', () => {
    cy.window().then(win => cy.stub(win, 'open').as('open'));
    cy.get('#propsForm [data-open-src]').click();
    cy.get('@open').should('have.been.calledOnce');
    cy.get('@open').then(stub => {
      const [url, target] = (stub as any).firstCall.args;
      expect(decodeURIComponent(url)).to.match(/\?open=http.*\/demo\/date-parts\/date\.html$/);
      expect(target).to.equal('_blank');
    });
    cy.get('#propsForm').should('be.visible');
    cy.get('#cancelProps').click();
  });

  it('is made required by a rule, and keeps its widget', () => {
    fill({ required: true });
    apply();
    control(c => expect([...c.children].map(x => x.localName)).to.deep.equal(['label']));
    binds().should(list => expect(list.join('')).to.contain('required="true()"'));
    cy.wrap(null).should(() => expect(q('fx-control[src] fx-fore')).to.not.be.null);
  });
});
