import {
  add,
  afterRender,
  apply,
  binds,
  chooseTile,
  clickAt,
  data,
  fill,
  open,
  openContents,
  q,
  qa,
  select,
  source,
} from '../../support/studio';

const edit = (sel: string) => {
  clickAt(sel);
  cy.get('#tools').should('be.visible');
  cy.get('#editprops').click();
};
const saved = (sel: string, check: (el: Element) => void) =>
  source().then(doc => {
    const el = doc.querySelector(sel);
    expect(el, sel).to.not.be.null;
    check(el!);
  });
const preview = () => afterRender(() => cy.get('#edit').uncheck());

describe('studio: more controls', () => {
  beforeEach(() => open());

  it('calls the group Controls', () => {
    cy.get('#addbtn').click();
    cy.get('#pop .grp').first().should('have.text', 'Controls');
  });

  ['email', 'password', 'tel', 'url', 'time', 'datetime-local', 'range', 'color'].forEach(type => {
    it(`adds an input of type ${type}`, () => {
      add(type, { label: 'It', name: 'it' });
      saved('fx-control[ref="it"] > input.widget', w => {
        expect(w.getAttribute('type')).to.equal(type);
      });
    });
  });

  it('adds radio buttons that set the data', () => {
    chooseTile('radio');
    fill({ label: 'Size', option: 'Small, Large' });
    apply();
    source().then(doc => {
      const radios = [...doc.querySelectorAll('fx-control[ref="size"] input[type="radio"]')];
      expect(radios.map(r => r.getAttribute('value'))).to.deep.equal(['small', 'large']);
      expect(new Set(radios.map(r => r.getAttribute('name'))).size, 'one group').to.equal(1);
    });
    preview();
    cy.then(() => cy.wrap(qa('input[type="radio"]')[1]).click());
    cy.wrap(null).should(() => {
      const instance = q('fx-instance') as any;
      expect(instance.instanceData.querySelector('size').textContent).to.equal('large');
    });
  });

  it('edits the choices of radio buttons', () => {
    add('radio', { label: 'Size' });
    edit('fx-control');
    cy.get('#propsForm [name="type"]').should('have.value', 'radio');
    fill({ option: 'One, Two, Three' });
    apply();
    source().then(doc => expect(doc.querySelectorAll('input[type="radio"]').length).to.equal(3));
  });

  it('gives the radios of each row of a repeat a group of their own', () => {
    add('repeat', { name: 'orders' });
    clickAt('fx-repeatitem fx-control');
    add('radio', { label: 'Size' });
    preview();
    cy.then(() => cy.wrap(q('fx-trigger:has(fx-insert) button')!).click());
    cy.wrap(null).should(() => {
      expect(qa('fx-repeatitem').length).to.equal(2);
      const names = new Set(qa('input[type="radio"]').map(r => r.getAttribute('name')));
      expect(names.size, 'a group for each row').to.equal(2);
    });
  });

  it('adds an upload', () => {
    add('upload', { label: 'Contract' });
    saved('fx-upload[ref="contract"] > label', l => expect(l.textContent).to.equal('Contract'));
    data().should('contain', '<contract></contract>');
  });

  it('adds tabs', () => {
    add('tabs');
    saved('fx-switch', s => expect(s.getAttribute('appearance')).to.equal('tabs'));
  });

  describe('dialog', () => {
    it('comes with a button to open it and one to close it, and they work', () => {
      add('dialog', { title: 'Details' });
      source().then(doc => {
        const id = doc.querySelector('dialog')!.id;
        expect(doc.querySelector('fx-show')!.getAttribute('dialog')).to.equal(id);
        expect(doc.querySelector('dialog fx-hide')!.getAttribute('dialog')).to.equal(id);
        expect(doc.querySelector('dialog')!.hasAttribute('open'), 'not saved open').to.be.false;
      });
      cy.then(() => expect(q('dialog')!.getBoundingClientRect().height, 'shown while editing').to.be.greaterThan(0));
      preview();
      cy.then(() => cy.wrap(q('fx-trigger:has(fx-show) button')!).click());
      cy.wrap(null).should(() => expect((q('dialog') as HTMLDialogElement).open).to.be.true);
      cy.then(() => cy.wrap(q('fx-trigger:has(fx-hide) button')!).click());
      cy.wrap(null).should(() => expect((q('dialog') as HTMLDialogElement).open).to.be.false);
    });

    it('keeps its buttons pointing at it when renamed', () => {
      add('dialog');
      select('dialog');
      cy.get('#editprops').click();
      fill({ id: 'help' });
      apply();
      source().then(doc => {
        expect([...doc.querySelectorAll('fx-show, fx-hide')].map(a => a.getAttribute('dialog'))).to.deep.equal(['help', 'help']);
      });
    });

    it('takes its open button along when deleted', () => {
      add('dialog');
      select('dialog');
      afterRender(() => cy.get('#del').click());
      source().then(doc => expect(doc.querySelectorAll('dialog, fx-show').length).to.equal(0));
    });
  });
});

describe('studio: required and readonly', () => {
  beforeEach(() => open());

  it('uses HTML for a ticked box, without a bind', () => {
    add('text', { label: 'Name', required: true, readonly: true });
    saved('fx-control > input', i => {
      expect(i.hasAttribute('required')).to.be.true;
      expect(i.hasAttribute('readonly')).to.be.true;
    });
    binds().should('deep.equal', []);
  });

  it('uses a bind for an expression, and switches the box off', () => {
    chooseTile('text');
    fill({ label: 'Name', requiredExpr: "../name = ''" });
    cy.get('#propsForm [name="required"]').should('be.disabled');
    apply();
    binds().should('deep.equal', [`<fx-bind ref="name" required="../name = ''"></fx-bind>`]);
  });

  it('goes from one to the other', () => {
    add('text', { label: 'Name', required: true });
    edit('fx-control');
    fill({ requiredExpr: 'false()' });
    apply();
    saved('fx-control > input', i => expect(i.hasAttribute('required')).to.be.false);
    binds().should('deep.equal', ['<fx-bind ref="name" required="false()"></fx-bind>']);
    edit('fx-control');
    fill({ requiredExpr: '', required: true });
    apply();
    saved('fx-control > input', i => expect(i.hasAttribute('required')).to.be.true);
    binds().should('deep.equal', []);
  });

  it('uses a bind where HTML cannot say it', () => {
    add('select', { label: 'Size', readonly: true });
    binds().should('deep.equal', ['<fx-bind ref="size" readonly="true()"></fx-bind>']);
  });

  it('keeps the rule when the kind of input changes', () => {
    add('text', { label: 'Mail', required: true, readonly: true });
    edit('fx-control');
    fill({ type: 'select' });
    apply();
    saved('select', s => expect(s.hasAttribute('required')).to.be.true);
    binds().should('deep.equal', ['<fx-bind ref="mail" readonly="true()"></fx-bind>']);
  });

  it('marks the field as required, and the browser checks it', () => {
    add('email', { label: 'Mail', required: true });
    cy.wrap(null).should(() => {
      const label = q('fx-control label')!;
      expect(label.ownerDocument.defaultView!.getComputedStyle(label, '::after').content).to.contain('*');
      expect((q('fx-control input') as HTMLInputElement).validity.valueMissing).to.be.true;
    });
  });
});

describe('studio: binds in the settings', () => {
  const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Binds</title></head>
<body>
<fx-fore>
  <fx-model>
    <fx-instance type="html"><data><person><name></name></person><total></total></data></fx-instance>
    <fx-bind ref="person"><fx-bind ref="name" required="true()"></fx-bind></fx-bind>
    <fx-bind ref="total" calculate="1 + 1" id="sum"></fx-bind>
  </fx-model>
  <fx-group><fx-control ref="total"><label>Total</label></fx-control></fx-group>
</fx-fore>
</body></html>`;

  const tab = () => {
    cy.get('#gear').click();
    cy.get('#propsForm [data-tab="fx-bind"]').click();
  };

  beforeEach(() => {
    open();
    openContents(PAGE);
    tab();
  });

  it('lists them, the nested ones too', () => {
    cy.get('#propsForm [data-card^="bind:"]').should('have.length', 3);
    cy.get('#propsForm [data-count="bind"]').should('have.text', '3');
    cy.get('#propsForm [name="b1-ref"]').should('have.value', 'name');
    cy.get('#propsForm [name="b2-calculate"]').should('have.value', '1 + 1');
    cy.get('#cancelProps').click();
  });

  it('changes one and leaves the rest', () => {
    fill({ 'b2-calculate': '2 + 2' });
    apply();
    binds().should('deep.equal', [
      '<fx-bind ref="person"><fx-bind ref="name" required="true()"></fx-bind></fx-bind>',
      '<fx-bind ref="total" calculate="2 + 2" id="sum"></fx-bind>',
    ]);
  });

  it('adds one, with its ref picked from the data', () => {
    cy.get('#propsForm [data-add="bind"]').click();
    cy.get('#applyProps').should('be.disabled');
    cy.get('#propsForm [data-pick="b3-ref"]').select('person');
    fill({ 'b3-relevant': 'true()' });
    apply();
    binds().should(list => {
      expect(list[2]).to.equal('<fx-bind ref="person" relevant="true()"></fx-bind>');
    });
  });

  it('removes one', () => {
    cy.get('#propsForm [data-rm="bind:0"]').should('contain.text', 'nested').click();
    apply();
    binds().should('deep.equal', ['<fx-bind ref="total" calculate="1 + 1" id="sum"></fx-bind>']);
  });
});
