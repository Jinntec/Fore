import { apply, binds, chooseTile, clickAt, data, fill, open, openContents, select, source } from '../../support/studio';

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Pick</title></head>
<body>
<fx-fore>
  <fx-model>
    <fx-instance type="html"><data><person id="p1"><name>Ada</name><city></city></person><orders><order><title>one</title><price>1</price></order><order><title>two</title><price>2</price></order></orders></data></fx-instance>
    <fx-instance id="vars" type="html"><data><flag></flag></data></fx-instance>
    <fx-instance id="json" type="json">{"movie":{"title":"Alien"}}</fx-instance>
  </fx-model>
  <fx-group ref="person"><fx-control ref="name"><label>Name</label></fx-control></fx-group>
  <fx-group class="box"><fx-output ref="person/name"></fx-output></fx-group>
</fx-fore>
</body></html>`;

/** what a picker offers, as "group: ref" */
const offered = (name: string) =>
  cy.get(`#propsForm [data-pick="${name}"] option[value!=""]`).then($o =>
    [...$o].map(o => `${(o.parentElement as HTMLOptGroupElement).label}: ${(o as HTMLOptionElement).value}`),
  );
const pick = (name: string, value: string) => cy.get(`#propsForm [data-pick="${name}"]`).select(value);
const edit = (sel: string) => {
  clickAt(sel);
  cy.get('#tools').should('be.visible');
  cy.get('#editprops').click();
};
const ref = (sel: string) => source().then(doc => doc.querySelector(sel)!.getAttribute('ref'));

describe('studio: typing in a card leaves the other inputs alone', () => {
  beforeEach(() => open());

  it('keeps the label of a button while its action is filled in', () => {
    chooseTile('button');
    fill({ label: 'Go' });
    cy.get('#propsForm [data-add="action"]').click();
    cy.get('#propsForm [name="a0-ref"]').type('name');
    cy.get('#propsForm [name="label"]').should('have.value', 'Go');
  });

  it('keeps the id of the form while an instance is filled in', () => {
    cy.get('#gear').click();
    cy.get('#propsForm [data-tab="fx-instance"]').click();
    cy.get('#propsForm [data-add="instance"]').click();
    cy.get('#propsForm [name="i1-id"]').type('countries');
    cy.get('#propsForm [name="id"]').should('have.value', '');
  });
});

describe('studio: picking a ref from the data', () => {
  beforeEach(() => {
    open();
    openContents(PAGE);
  });

  it('offers what is near the field first, then the rest', () => {
    edit('fx-control');
    offered('name').should(list => {
      expect(list.slice(0, 3)).to.deep.equal(['here: @id', 'here: name', 'here: city']);
      expect(list).to.include("default: instance('default')/orders/order/title");
      expect(list).to.include("instance('vars'): instance('vars')/flag");
      expect(list).to.include("instance('json'): instance('json')?movie?title");
    });
    cy.get('#cancelProps').click();
  });

  it('binds an existing field to another node without renaming anything', () => {
    edit('fx-control');
    pick('name', 'city');
    cy.get('#applyProps').should('be.enabled');
    apply();
    ref('fx-control').should('equal', 'city');
    data().should('contain', '<name>Ada</name> <city></city>');
  });

  it('binds a new field to existing data without creating any', () => {
    select('fx-group.box');
    chooseTile('text');
    fill({ label: 'City', required: true });
    pick('name', 'person/city');
    apply();
    ref('fx-control[ref="person/city"]').should('equal', 'person/city');
    data().should('not.contain', 'city2');
    source().then(doc => {
      expect(doc.querySelector('fx-control[ref="person/city"] > input[required]')).to.not.be.null;
    });
    binds().should('deep.equal', []);
  });

  it('does not offer rules where they cannot be written', () => {
    edit('fx-control');
    pick('name', "instance('vars')/flag");
    // an expression needs a bind; HTML's own required does not
    cy.get('#propsForm [name="requiredExpr"]').should('be.disabled');
    cy.get('#propsForm [name="constraint"]').should('be.disabled');
    cy.get('#propsForm [name="required"]').should('be.enabled');
    pick('name', 'city');
    cy.get('#propsForm [name="requiredExpr"]').should('be.enabled');
    cy.get('#cancelProps').click();
  });

  it('changes what an output shows', () => {
    edit('fx-output');
    pick('name', 'orders/order/price');
    apply();
    ref('fx-output').should('equal', 'orders/order/price');
  });

  it('makes a repeat over existing rows, with a field for each of their values', () => {
    select('fx-group.box');
    chooseTile('repeat');
    pick('name', 'orders/order');
    apply();
    ref('fx-repeat').should('equal', 'orders/order');
    ref('fx-insert').should('equal', 'orders/order');
    source().then(doc => {
      const template = doc.querySelector('fx-repeat template') as HTMLTemplateElement;
      expect([...template.content.querySelectorAll('fx-control')].map(c => c.getAttribute('ref'))).to.deep.equal(['title', 'price']);
    });
    data().should('not.contain', 'items');
  });

  it('fills in the ref of an action', () => {
    select('fx-group.box');
    chooseTile('button');
    cy.get('#propsForm [data-add="action"]').click();
    pick('a0-ref', 'person/city');
    cy.get('#propsForm [name="label"]').should('have.value', 'Button');
    apply();
    ref('fx-setvalue').should('equal', 'person/city');
  });

  it('fills in the ref of a submission', () => {
    cy.get('#gear').click();
    cy.get('#propsForm [data-tab="fx-submission"]').click();
    cy.get('#propsForm [data-add="submission"]').click();
    pick('s0-ref', 'person');
    cy.get('#propsForm [name="s0-ref"]').should('have.value', 'person');
    cy.get('#cancelProps').click();
  });
});

describe('studio: picking from data that comes from a file', () => {
  it('offers what the running form loaded', () => {
    open('?open=samples/external-data.html');
    edit('fx-control');
    cy.get('#propsForm [data-pick="name"] option[value="name"]').should('exist');
    cy.get('#cancelProps').click();
  });
});
