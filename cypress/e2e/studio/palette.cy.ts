import {
  EMPTY_PAGE,
  add,
  afterRender,
  apply,
  binds,
  chooseTile,
  clickAt,
  data,
  dragTile,
  fill,
  open,
  openContents,
  outline,
  q,
  qa,
  source,
  undo,
} from '../../support/studio';

const tagline = () => cy.get('#propsForm .tagline');

describe('studio: more components in the menu', () => {
  beforeEach(() => open());

  describe('menu', () => {
    it('calls the plain container a Group, and the html ones Section and Details', () => {
      cy.get('#addbtn').click();
      cy.get('#pop .tile[data-kind="group"]').should('contain.text', 'Group');
      cy.get('#pop .tile[data-kind="switch"]').should('contain.text', 'Switch');
      cy.get('#pop .tile[data-kind="select"]').should('contain.text', 'Choice');
      cy.get('#pop .tile[data-kind="output"]').should('contain.text', 'Output');
      cy.get('#pop .tile[data-kind="section"]').should('contain.text', 'Section');
      cy.get('#pop .tile[data-kind="details"]').should('contain.text', 'Details');
      cy.get('#pop').should('not.contain.text', 'Section Section');
    });

    it('titles the dialog of a group "group"', () => {
      chooseTile('group');
      cy.get('#propsForm h3').should('have.text', 'New group');
      cy.get('#cancelProps').click();
    });
  });

  describe('choice (select)', () => {
    it('is a field with a select and a list of options', () => {
      chooseTile('select');
      tagline().should('have.text', '<fx-control>');
      cy.get('#propsForm [name="type"]').should('have.value', 'select');
      cy.get('#propsForm [name="option"]').should('be.visible').and('have.value', 'Option 1, Option 2');
      fill({ label: 'Colour', option: 'Red, Green, Blue' });
      apply();
      source().then(doc => {
        const sel = doc.querySelector('fx-control[ref="colour"] select.widget')!;
        expect([...sel.children].map(o => o.textContent)).to.deep.equal(['', 'Red', 'Green', 'Blue']);
      });
      data().should('equal', '<data> <colour></colour> </data>');
    });

    it('works in preview: the options are there', () => {
      add('select', { label: 'Colour', option: 'Red, Green' });
      afterRender(() => cy.get('#edit').uncheck());
      cy.then(() => expect(qa('fx-control select option').map(o => o.textContent)).to.deep.equal(['', 'Red', 'Green']));
    });

    it('shows the option field only while the type is select', () => {
      add('text', { label: 'Name' });
      clickAt('fx-control');
      cy.get('#editprops').click();
      cy.get('#propsForm [name="option"]').should('not.be.visible');
      fill({ type: 'select' });
      cy.get('#propsForm [name="option"]').should('be.visible');
      fill({ option: 'a, b' });
      apply();
      source().then(doc => expect(doc.querySelectorAll('fx-control select option').length).to.equal(3));
    });

    it('changes its options later, and turns into another kind of field', () => {
      add('select', { label: 'Colour', option: 'Red, Green' });
      clickAt('fx-control');
      cy.get('#editprops').click();
      cy.get('#propsForm [name="option"]').should('have.value', 'Red, Green');
      fill({ option: 'Red, Green, Blue' });
      apply();
      source().then(doc => expect(doc.querySelectorAll('fx-control select option').length).to.equal(4));
      clickAt('fx-control');
      cy.get('#editprops').click();
      fill({ type: 'text' });
      apply();
      source().then(doc => expect(doc.querySelector('fx-control select')).to.equal(null));
    });

    it('keeps the options that have values of their own', () => {
      openContents(
        '<!doctype html><html><head><meta charset="utf-8"></head><body><fx-fore><fx-model><fx-instance type="html"><data><c></c></data></fx-instance></fx-model><fx-group><fx-control ref="c"><label>Colour</label><select class="widget"><option value=""></option><option value="r">Red</option><option value="g">Green</option></select></fx-control></fx-group></fx-fore></body></html>',
        'codes.html',
      );
      clickAt('fx-control');
      cy.get('#editprops').click();
      cy.get('#propsForm [name="option"]').should('have.attr', 'readonly');
      fill({ label: 'Color' });
      apply();
      source().then(doc => {
        expect([...doc.querySelectorAll('fx-control select option')].map(o => o.getAttribute('value'))).to.deep.equal(['', 'r', 'g']);
        expect(doc.querySelector('fx-control label')!.textContent).to.equal('Color');
      });
    });
  });

  describe('output', () => {
    it('shows a data node: label and ref', () => {
      add('text', { label: 'Name' });
      chooseTile('output');
      tagline().should('have.text', '<fx-output>');
      cy.get('#propsForm [name="label"]').should('have.value', 'Output');
      fill({ label: 'Greeting', name: 'name' });
      apply();
      source().then(doc => {
        const o = doc.querySelector('fx-output')!;
        expect(o.getAttribute('ref')).to.equal('name');
        expect(o.querySelector('label')!.textContent).to.equal('Greeting');
        expect(o.querySelector('label')!.getAttribute('slot'), 'the output shows its label through this slot').to.equal('label');
      });
      // it shows what is there: no second data node
      data().should('equal', '<data> <name></name> </data>');
    });

    it('creates the data node when the page does not have it', () => {
      add('output', { label: 'Total' });
      data().should('equal', '<data> <total></total> </data>');
    });

    it('shows the value of the field it is bound to, in preview', () => {
      add('text', { label: 'Name' });
      add('output', { label: 'Shown', name: 'name' });
      afterRender(() => cy.get('#edit').uncheck());
      cy.then(() => cy.wrap(q('fx-control input')!).type('Ada', { force: true }).blur({ force: true }));
      cy.wrap(null).should(() => expect((q('fx-output') as any).value).to.equal('Ada'));
    });

    it('can be edited: the label changes, the ref stays', () => {
      add('output', { label: 'Total' });
      clickAt('fx-output');
      cy.get('#editprops').click();
      cy.get('#propsForm [name="name"]').should('have.attr', 'readonly');
      fill({ label: 'Sum' });
      apply();
      source().then(doc => expect(doc.querySelector('fx-output label')!.textContent).to.equal('Sum'));
    });

    it('is a thing that stands in a group of its own on the page', () => {
      open(EMPTY_PAGE);
      add('output', { label: 'Total' });
      cy.then(() => expect(outline()).to.equal('group[fx-output]'));
    });
  });

  describe('switch', () => {
    it('is made of cases and a button for each', () => {
      chooseTile('switch');
      cy.get('#propsForm [name="cases"]').should('have.value', '2');
      cy.get('#propsForm [name="buttons"]').should('be.checked');
      fill({ cases: '3' });
      apply();
      source().then(doc => {
        const sw = doc.querySelector('fx-switch')!;
        expect(sw.querySelectorAll(':scope > fx-case').length).to.equal(3);
        expect(sw.querySelectorAll(':scope > fx-trigger fx-toggle').length).to.equal(3);
        const ids = [...sw.querySelectorAll(':scope > fx-case')].map(c => c.id);
        expect(new Set(ids).size, 'distinct ids').to.equal(3);
        expect([...sw.querySelectorAll('fx-toggle')].map(t => t.getAttribute('case'))).to.deep.equal(ids);
        expect(sw.querySelector('fx-case')!.getAttribute('selected')).to.equal('true');
      });
    });

    it('can be made without buttons', () => {
      chooseTile('switch');
      fill({ buttons: false });
      apply();
      source().then(doc => {
        expect(doc.querySelectorAll('fx-switch > fx-case').length).to.equal(2);
        expect(doc.querySelector('fx-switch fx-trigger')).to.equal(null);
      });
    });

    it('shows every case while editing, so each can be filled', () => {
      add('switch', {});
      cy.then(() => {
        const cases = qa('fx-switch > fx-case');
        expect(cases.length).to.equal(2);
        for (const c of cases) expect(getComputedStyle(c).display, c.id).to.not.equal('none');
      });
    });

    it('takes fields into a case', () => {
      add('switch', {});
      dragTile('text', 'fx-switch > fx-case:nth-of-type(2) h3', 0.5, 0.9);
      fill({ label: 'Name' });
      apply();
      source().then(doc => expect(doc.querySelector('fx-switch > fx-case:nth-of-type(2) fx-control[ref="name"]')).to.not.equal(null));
    });

    it('works in preview: a button shows its case', () => {
      add('switch', {});
      afterRender(() => cy.get('#edit').uncheck());
      cy.then(() => {
        const cases = qa('fx-switch > fx-case');
        expect(getComputedStyle(cases[0]).display, 'first case').to.not.equal('none');
        expect(getComputedStyle(cases[1]).display, 'second case').to.equal('none');
      });
      cy.then(() => cy.wrap(qa('fx-switch > fx-trigger button')[1]).click());
      cy.wrap(null).should(() => {
        const cases = qa('fx-switch > fx-case');
        expect(getComputedStyle(cases[1]).display, 'second case').to.not.equal('none');
      });
    });

    it('stands directly in the form, and is one step in the history', () => {
      open(EMPTY_PAGE);
      add('switch', {});
      source().then(doc => expect(doc.querySelector('fx-fore > fx-switch')).to.not.equal(null));
      undo();
      source().then(doc => expect(doc.querySelector('fx-switch')).to.equal(null));
    });
  });

  describe('details and section (html)', () => {
    it('adds details with a summary, that can start unfolded', () => {
      chooseTile('details');
      tagline().should('have.text', '<details>');
      fill({ summary: 'More', open: true });
      apply();
      source().then(doc => {
        const d = doc.querySelector('details')!;
        expect(d.querySelector(':scope > summary')!.textContent).to.equal('More');
        expect(d.hasAttribute('open')).to.equal(true);
      });
    });

    it('shows details open while editing, whatever the page says', () => {
      add('details', { summary: 'More' });
      source().then(doc => expect(doc.querySelector('details')!.hasAttribute('open')).to.equal(false));
      cy.then(() => expect(q('details')!.hasAttribute('open')).to.equal(true));
    });

    it('takes things into details, after the summary', () => {
      add('details', { summary: 'More' });
      add('text', { label: 'Name' });
      source().then(doc => {
        const d = doc.querySelector('details')!;
        expect(d.querySelector(':scope > summary')).to.not.equal(null);
        expect(d.querySelector(':scope fx-control[ref="name"]')).to.not.equal(null);
      });
    });

    it('adds a plain html section with a heading', () => {
      chooseTile('section');
      tagline().should('have.text', '<section>');
      fill({ title: 'Contact' });
      apply();
      source().then(doc => expect(doc.querySelector('section > h3')!.textContent).to.equal('Contact'));
    });

    it('takes things into a section', () => {
      add('section', { title: 'Contact' });
      add('text', { label: 'Name' });
      source().then(doc => expect(doc.querySelector('section fx-control[ref="name"]')).to.not.equal(null));
    });
  });

  describe('relevant on the new things', () => {
    it('a choice can be hidden by a rule like any field', () => {
      add('select', { label: 'Colour', relevant: 'false()' });
      binds().should('deep.equal', ['<fx-bind ref="colour" relevant="false()"></fx-bind>']);
    });
  });
});
