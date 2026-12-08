import {
  EMPTY_PAGE,
  add,
  afterRender,
  apply,
  cancel,
  chooseTile,
  clickAt,
  data,
  fill,
  open,
  outline,
  q,
  ready,
  redo,
  refs,
  select,
  source,
  undo,
  dragTile,
  hoverTile,
  openContents,
  dragSelected,
  STUDIO,
} from '../../support/studio';

describe('studio: basics', () => {
  beforeEach(() => open(EMPTY_PAGE));

  it('on an empty page the toolbar hangs off the page and offers only the add button', () => {
    cy.get('#tools').should('be.visible').and('have.class', 'root');
    cy.get('#addbtn').should('be.visible');
    cy.get('#grip').should('not.be.visible');
    cy.get('#del').should('not.be.visible');
    cy.then(() => {
      expect(getComputedStyle(q('fx-fore')!, '::before').content).to.contain('This page is empty');
    });
  });

  it('keeps the add button on the toolbar of the selected element', () => {
    add('text', { label: 'Name' });
    clickAt('fx-control');
    cy.get('#tools').should('be.visible').and('not.have.class', 'root');
    cy.get('#grip, #up, #down, #editprops, #del, #addbtn').should('be.visible');
  });

  it('goes back to the page-level toolbar when nothing is selected', () => {
    add('text', { label: 'Name' });
    clickAt('fx-fore', 0.5, 0.9);
    cy.get('#tools').should('have.class', 'root');
    cy.get('#del').should('not.be.visible');
  });

  it('offers the things that can be added, in groups', () => {
    cy.get('#addbtn').click();
    cy.get('#pop .grp').then($g =>
      expect([...$g].map(g => g.textContent)).to.deep.equal(['Controls', 'Container', 'Content']),
    );
    cy.get('#pop .tile').then($t => {
      expect([...$t].map(t => t.getAttribute('data-kind'))).to.deep.equal([
        'text', 'textarea', 'number', 'email', 'password', 'tel', 'url', 'date', 'time', 'datetime-local',
        'checkbox', 'radio', 'select', 'range', 'color', 'upload', 'output', 'button',
        'group', 'cols2', 'cols3', 'repeat', 'switch', 'tabs', 'dialog',
        'heading', 'paragraph', 'section', 'details',
      ]);
    });
  });

  describe('adding a field', () => {
    it('needs a label, and the name follows the label', () => {
      chooseTile('text');
      fill({ label: '' });
      cy.get('#applyProps').should('be.disabled');
      fill({ label: 'Full name' });
      cy.get('#applyProps').should('be.enabled');
      cy.get('#propsForm [name="name"]').should('have.value', 'full-name');
    });

    it('keeps a name the user edited', () => {
      chooseTile('text');
      fill({ name: 'person', label: 'Full name' });
      cy.get('#propsForm [name="name"]').should('have.value', 'person');
    });

    it('creates the control and its data', () => {
      add('text', { label: 'Full name' });
      cy.then(() => {
        expect(refs()).to.deep.equal(['full-name']);
        expect(q('fx-control label')!.textContent).to.equal('Full name');
      });
      data().should('equal', '<data> <full-name></full-name> </data>');
    });

    it('makes names unique', () => {
      add('text', { label: 'Item' });
      add('text', { label: 'Item' });
      cy.then(() => expect(refs()).to.deep.equal(['item', 'item2']));
    });

    it('cancelling leaves nothing behind', () => {
      source().then(before => {
        chooseTile('text');
        cancel();
        source().then(after => {
          expect(after.documentElement.outerHTML).to.equal(before.documentElement.outerHTML);
        });
      });
      data().should('equal', '<data></data>');
    });

    it('adds each kind of input with the right widget', () => {
      add('number', { label: 'Age' });
      add('date', { label: 'Born' });
      add('textarea', { label: 'Notes' });
      add('checkbox', { label: 'Agree' });
      cy.then(() => {
        expect(q('fx-control[ref="age"] input')!.getAttribute('type')).to.equal('number');
        expect(q('fx-control[ref="born"] input')!.getAttribute('type')).to.equal('date');
        expect(q('fx-control[ref="notes"] textarea')).to.exist;
        expect(q('fx-control[ref="agree"] input')!.getAttribute('type')).to.equal('checkbox');
      });
    });

    it('adds headings and paragraphs, which have no data', () => {
      add('heading', { text: 'My form' });
      add('paragraph', { text: 'Please fill in.' });
      cy.then(() => {
        expect(q('h2')!.textContent).to.equal('My form');
        expect(q('p')!.textContent).to.equal('Please fill in.');
      });
      data().should('equal', '<data></data>');
    });

    it('adds below the selected element', () => {
      add('text', { label: 'First' });
      add('text', { label: 'Second' });
      clickAt('fx-control[ref="first"]', 0.5, 0.2); // upper half: insertion point before it
      add('text', { label: 'Zero' });
      cy.then(() => expect(refs()).to.deep.equal(['zero', 'first', 'second']));
    });
  });

  describe('editing', () => {
    it('opens the dialog of a field with a double-click and changes its label', () => {
      add('text', { label: 'Name' });
      cy.then(() => {
        const w = q('fx-control')!.ownerDocument.defaultView as any;
        clickAt('fx-control');
        q('fx-control')!.dispatchEvent(
          new w.MouseEvent('dblclick', { bubbles: true, cancelable: true }),
        );
      });
      fill({ label: 'Surname' });
      apply();
      cy.then(() => expect(q('fx-control label')!.textContent).to.equal('Surname'));
      // the data name stays: it is read-only once created
      cy.then(() => expect(refs()).to.deep.equal(['name']));
    });

    it('deletes a field together with its data', () => {
      add('text', { label: 'Name' });
      select('fx-control');
      afterRender(() => cy.get('#del').click());
      cy.then(() => expect(refs()).to.deep.equal([]));
      data().should('equal', '<data></data>');
    });

    it('moves a field up and down', () => {
      add('text', { label: 'A' });
      add('text', { label: 'B' });
      select('fx-control[ref="b"]');
      afterRender(() => cy.get('#up').click());
      cy.then(() => expect(refs()).to.deep.equal(['b', 'a']));
      select('fx-control[ref="b"]');
      afterRender(() => cy.get('#down').click());
      cy.then(() => expect(refs()).to.deep.equal(['a', 'b']));
    });
  });

  describe('history', () => {
    it('undoes and redoes with the buttons and the keyboard', () => {
      add('text', { label: 'A' });
      add('text', { label: 'B' });
      undo();
      cy.then(() => expect(refs()).to.deep.equal(['a']));
      data().should('equal', '<data> <a></a> </data>');
      redo();
      cy.then(() => expect(refs()).to.deep.equal(['a', 'b']));
      afterRender(() => cy.get('body').type('{ctrl}z'));
      cy.then(() => expect(refs()).to.deep.equal(['a']));
      afterRender(() => cy.get('body').type('{ctrl}{shift}z'));
      cy.then(() => expect(refs()).to.deep.equal(['a', 'b']));
    });

    it('starts with nothing to undo or redo', () => {
      cy.get('#undo').should('be.disabled');
      cy.get('#redo').should('be.disabled');
    });
  });

  describe('modes', () => {
    it('shows the live form when edit is switched off', () => {
      add('text', { label: 'Name' });
      afterRender(() => cy.get('#edit').uncheck());
      cy.get('#tools').should('not.be.visible');
      cy.then(() => {
        const input = q('fx-control input') as HTMLInputElement;
        expect(getComputedStyle(input).pointerEvents).to.not.equal('none');
      });
      afterRender(() => cy.get('#edit').check());
      cy.get('#tools').should('be.visible');
    });

    it('switches the soft theme on and off, and saves the choice with the page', () => {
      source().then(doc => {
        expect(doc.querySelector('fx-fore')!.classList.contains('fs-theme')).to.be.true;
        expect(doc.getElementById('fs-theme')!.textContent).to.contain('--fs-accent');
      });
      afterRender(() => cy.get('#theme').uncheck());
      source().then(doc => {
        expect(doc.querySelector('fx-fore')!.classList.contains('fs-theme')).to.be.false;
        // the column layout stays available without the theme
        expect(doc.getElementById('fs-theme')!.textContent)
          .to.contain('fs-cols-2')
          .and.not.contain('--fs-accent');
      });
    });
  });
});

describe('studio: a new page', () => {
  beforeEach(() => open());

  it('starts with a section to add into, and its toolbar', () => {
    cy.then(() => expect(outline()).to.equal('fs-card[h:My form]'));
    cy.get('#tools').should('be.visible').and('not.have.class', 'root');
    cy.get('#menu').should('not.exist');
  });

  it('puts the first fields into that section', () => {
    add('text', { label: 'Name' });
    add('text', { label: 'City' });
    cy.then(() => expect(outline()).to.equal('fs-card[h:My form,name,city]'));
  });

  describe('dropping into the section', () => {
    const drop = (kind: string, label: string, sel: string, fx: number, fy: number) => {
      dragTile(kind, sel, fx, fy);
      fill({ label });
      apply();
    };

    it('shows the section as the target while hovering its empty part', () => {
      hoverTile('text', 'fx-group.fs-card', 0.5, 0.6).should(
        'equal',
        'fx-group <- outline:2px dashed #e04bff',
      );
    });

    it('drops a component into the section, after its title', () => {
      drop('text', 'Name', 'fx-group.fs-card', 0.5, 0.6);
      cy.then(() => expect(outline()).to.equal('fs-card[h:My form,name]'));
      data().should('equal', '<data> <name></name> </data>');
    });

    it('drops onto the title: below it stays in the section, above it goes before the title', () => {
      hoverTile('text', 'fx-group.fs-card h3', 0.5, 0.9).should(
        'equal',
        'h3 <- box-shadow:0 4px 0 0 #e04bff',
      );
      drop('text', 'Below', 'fx-group.fs-card h3', 0.5, 0.9);
      drop('text', 'Above', 'fx-group.fs-card h3', 0.5, 0.1);
      cy.then(() => expect(outline()).to.equal('fs-card[above,h:My form,below]'));
    });

    it('drops below the section: onto the page, outside it', () => {
      hoverTile('text', 'fx-fore', 0.5, 0.97).should(
        'equal',
        'fx-fore <- outline:2px dashed #e04bff',
      );
      drop('text', 'Name', 'fx-fore', 0.5, 0.97);
      cy.then(() => expect(outline()).to.equal('fs-card[h:My form] | group[name]'));
    });

    it('drops containers into the section too: columns and a repeat', () => {
      dragTile('cols2', 'fx-group.fs-card', 0.5, 0.6);
      apply();
      cy.then(() => expect(outline()).to.equal('fs-card[h:My form,fs-cols-2[]]'));
      dragTile('repeat', 'fx-group.fs-card h3', 0.5, 0.9); // below the title, still inside the section
      fill({ name: 'orders' });
      apply();
      cy.then(() =>
        expect(outline()).to.equal(
          'fs-card[h:My form,fs-repeat[repeat(orders/item)<text,btn:Remove>,btn:Add],fs-cols-2[]]',
        ),
      );
      data().should('equal', '<data> <orders> <item> <text></text> </item> </orders> </data>');
    });

    it('can be undone', () => {
      drop('text', 'Name', 'fx-group.fs-card', 0.5, 0.6);
      undo();
      cy.then(() => expect(outline()).to.equal('fs-card[h:My form]'));
      data().should('equal', '<data></data>');
    });
  });

  describe('adding goes into the section, not beside it', () => {
    it('into the section when it is selected by its lower edge, where a click used to mean "after it"', () => {
      select('fx-group.fs-card');
      add('text', { label: 'Name' });
      cy.then(() => expect(outline()).to.equal('fs-card[h:My form,name]'));
    });

    it('into the section when it is selected by its upper edge too', () => {
      select('fx-group.fs-card', 0.5, 0.03);
      add('text', { label: 'Name' });
      cy.then(() => expect(outline()).to.equal('fs-card[h:My form,name]'));
    });

    it('into the section after clicking empty space, where nothing is selected', () => {
      clickAt('fx-fore', 0.5, 0.97);
      cy.get('#tools').should('have.class', 'root');
      add('text', { label: 'Name' });
      cy.then(() => expect(outline()).to.equal('fs-card[h:My form,name]'));
    });

    it('into the section, whatever kind of component is added', () => {
      clickAt('fx-fore', 0.5, 0.97);
      add('cols2');
      add('paragraph', { text: 'Hello' });
      cy.then(() => expect(outline()).to.equal('fs-card[h:My form,fs-cols-2[p]]'));
    });

    it('keeps adding after the thing that was added, inside the section', () => {
      add('text', { label: 'First' });
      add('text', { label: 'Second' });
      cy.then(() => expect(outline()).to.equal('fs-card[h:My form,first,second]'));
    });

    it('beside things only where there is no single section to go into', () => {
      open(EMPTY_PAGE);
      add('heading', { text: 'A' });
      add('group', { title: 'S' });
      clickAt('fx-fore', 0.5, 0.97);
      add('text', { label: 'Name' });
      cy.then(() => expect(outline()).to.equal('h:A | fs-card[h:S] | group[name]'));
    });

    it('beside a repeat that is all a page has, not into its rows', () => {
      openContents(
        '<html><body><fx-fore><fx-model><fx-instance><data><x>1</x></data></fx-instance></fx-model><fx-repeat ref="x"><template><div>{.}</div></template></fx-repeat></fx-fore></body></html>',
        'only-repeat.html',
      );
      add('text', { label: 'Note' });
      source().then(doc => {
        expect(
          doc.querySelector('fx-fore > fx-group > fx-control[ref="note"]'),
          'on the page',
        ).to.not.equal(null);
        expect(doc.querySelector('fx-repeat fx-control'), 'not in the repeat').to.equal(null);
      });
    });

    it('after the group around a repeat, not into it', () => {
      add('repeat', { name: 'orders' });
      add('text', { label: 'Total' });
      cy.then(() =>
        expect(outline()).to.equal(
          'fs-card[h:My form,fs-repeat[repeat(orders/item)<text,btn:Remove>,btn:Add],total]',
        ),
      );
    });
  });

  it('starts a bare page with ?new=empty', () => {
    open(EMPTY_PAGE);
    cy.then(() => expect(outline()).to.equal(''));
  });
});

describe('studio: the dialog says which element it is about', () => {
  beforeEach(() => open(EMPTY_PAGE));

  const tagline = () => cy.get('#propsForm .tagline');

  it('names the element of a new component, before it has anything to tell it apart', () => {
    chooseTile('text');
    tagline().should('have.text', '<fx-control>');
    cancel();
    chooseTile('group');
    tagline().should('have.text', '<fx-group class="fs-card">');
    cancel();
    chooseTile('heading');
    tagline().should('have.text', '<h2>');
    cancel();
  });

  it('adds the ref of a field that is edited', () => {
    add('text', { label: 'Full name' });
    clickAt('fx-control');
    cy.get('#editprops').click();
    tagline().should('have.text', '<fx-control ref="full-name">');
    cy.get('#propsForm h3').should('have.text', 'Edit field');
    cy.get('#cancelProps').click();
  });

  it('tells a group from a repeat, and a button from a field', () => {
    add('repeat', { name: 'orders' });
    select('fx-group');
    cy.get('#editprops').click();
    cy.get('#props').should('have.attr', 'open');
    tagline().should('contain.text', '<fx-group class="fs-repeat">');
    cy.get('#propsForm [name="name"]')
      .should('have.value', 'orders/item')
      .and('have.attr', 'readonly');
    cy.get('#cancelProps').click();
    cy.get('#props').should('not.have.attr', 'open');
    clickAt('fx-repeatitem fx-trigger');
    cy.get('#editprops').click();
    cy.get('#props').should('have.attr', 'open');
    tagline().should('have.text', '<fx-trigger>');
    cy.get('#cancelProps').click();
  });

  it('keeps the dialog title as it was: what it is called, not its tag', () => {
    chooseTile('text');
    cy.get('#propsForm h3').should('have.text', 'New field');
    cancel();
  });
});

describe('studio: the dialog calls things what the markup calls them', () => {
  beforeEach(() => open(EMPTY_PAGE));

  /** the label of every field of the dialog, without its input, hint or star */
  const labels = () =>
    cy
      .get('#propsForm label.f, #propsForm label.sw')
      .then($l => [...$l].map(l => Cypress.$(l).clone().children().remove().end().text().trim()));

  it('uses the names of the element and attributes for a new field', () => {
    chooseTile('text');
    labels().should('deep.equal', [
      'label',
      'ref',
      'type',
      'option',
      'required',
      'readonly',
      'required if',
      'readonly if',
      'constraint',
      'relevant',
      'fx-alert',
    ]);
    cy.get('#propsForm .grp').should('have.text', 'fx-bind');
    cancel();
  });

  it('uses the same names for a field that is edited', () => {
    add('text', { label: 'Name' });
    clickAt('fx-control');
    cy.get('#editprops').click();
    labels().should('deep.equal', [
      'label',
      'ref',
      'type',
      'option',
      'required',
      'readonly',
      'required if',
      'readonly if',
      'constraint',
      'relevant',
      'fx-alert',
    ]);
    cy.get('#cancelProps').click();
  });

  it('uses the class names for the look of a group', () => {
    chooseTile('group');
    labels().should('deep.equal', ['h3', 'class', 'fs-card']);
    cy.get('#propsForm [name="cols"] option').then($o =>
      expect([...$o].map(o => o.textContent)).to.deep.equal([
        '(no columns)',
        'fs-cols-2',
        'fs-cols-3',
        'fs-cols-4',
      ]),
    );
    cancel();
  });

  it('names the element for headings, paragraphs and buttons', () => {
    chooseTile('heading');
    labels().should('deep.equal', ['h2']);
    cancel();
    chooseTile('paragraph');
    labels().should('deep.equal', ['p']);
    cancel();
    add('repeat', { name: 'orders' });
    clickAt('fx-repeatitem fx-trigger');
    cy.get('#editprops').click();
    // and what it does, with the attribute of that action
    labels().should('deep.equal', ['button', 'ref']);
    cy.get('#propsForm [data-card="action:0"] code').should('have.text', '<fx-delete>');
    cy.get('#cancelProps').click();
  });

  it('asks for the whole ref of a repeat, collection and item', () => {
    chooseTile('repeat');
    labels().should('deep.equal', ['ref']);
    cy.get('#propsForm [name="name"]').should('have.value', 'items/item');
    fill({ name: 'orders/line' });
    apply();
    cy.then(() =>
      expect(outline()).to.equal('fs-repeat[repeat(orders/line)<text,btn:Remove>,btn:Add]'),
    );
    data().should('equal', '<data> <orders> <line> <text></text> </line> </orders> </data>');
  });

  it('accepts just a collection name for a repeat, and makes it item rows', () => {
    add('repeat', { name: 'orders' });
    cy.then(() =>
      expect(outline()).to.equal('fs-repeat[repeat(orders/item)<text,btn:Remove>,btn:Add]'),
    );
  });

  it('refuses anything but collection/item for a repeat', () => {
    chooseTile('repeat');
    fill({ name: 'a/b/c' });
    cy.get('#applyProps').should('be.disabled');
    cy.get('#propsForm [data-err="name"]').should('contain.text', 'collection/item');
    fill({ name: 'orders/line' });
    cy.get('#applyProps').should('be.enabled');
    cancel();
  });
});

describe('studio: what may stand directly in a form', () => {
  beforeEach(() => open(EMPTY_PAGE));

  it('gives a field that would land directly in the form an fx-group of its own', () => {
    add('text', { label: 'Name' });
    cy.then(() => expect(outline()).to.equal('group[name]'));
    source().then(doc => {
      expect(doc.querySelector('fx-fore > fx-control'), 'no field directly in the form').to.equal(
        null,
      );
      expect(doc.querySelector('fx-fore > fx-group > fx-control[ref="name"]')).to.not.equal(null);
      expect(
        doc.querySelector('fx-fore > fx-group')!.outerHTML.startsWith('<fx-group>'),
        'a plain group',
      ).to.be.true;
    });
  });

  it('puts the next field into that group, not into a new one', () => {
    add('text', { label: 'A' });
    add('text', { label: 'B' });
    cy.then(() => expect(outline()).to.equal('group[a,b]'));
  });

  it('wraps every kind of field, not just text', () => {
    add('number', { label: 'N' });
    cy.then(() => expect(outline()).to.equal('group[n]'));
  });

  it('leaves what may stand there as it is: groups, columns, repeats and plain HTML', () => {
    add('heading', { text: 'Title' });
    add('paragraph', { text: 'Intro' });
    add('group', { title: 'S' });
    clickAt('fx-fore', 0.5, 0.97);
    add('cols2');
    clickAt('fx-fore', 0.5, 0.97);
    add('repeat', { name: 'orders' });
    cy.then(() =>
      expect(outline()).to.equal(
        'h:Title | p | fs-card[h:S] | fs-cols-2[] | fs-repeat[repeat(orders/item)<text,btn:Remove>,btn:Add]',
      ),
    );
  });

  it('wraps a field that is dropped on the form itself', () => {
    add('text', { label: 'A' });
    dragTile('number', 'fx-fore', 0.5, 0.97);
    fill({ label: 'B' });
    apply();
    cy.then(() => expect(outline()).to.equal('group[a] | group[b]'));
  });

  it('wraps a field that is dropped before or after a group in the form', () => {
    add('group', { title: 'S' });
    dragTile('text', 'fx-group.fs-card', 0.5, 0.02);
    fill({ label: 'Before' });
    apply();
    cy.then(() => expect(outline()).to.equal('group[before] | fs-card[h:S]'));
  });

  it('wraps a field that is moved out of its group into the form', () => {
    add('group', { title: 'S' });
    add('text', { label: 'A' });
    select('fx-control[ref="a"]');
    dragSelected('fx-fore', 0.5, 0.99);
    cy.then(() => expect(outline()).to.equal('fs-card[h:S] | group[a]'));
  });

  it('does not wrap what is already in a group, and a field moved within the form stays in its group', () => {
    add('group', { title: 'S' });
    add('text', { label: 'A' });
    add('text', { label: 'B' });
    select('fx-control[ref="b"]');
    dragSelected('fx-control[ref="a"]', 0.5, 0.05);
    cy.then(() => expect(outline()).to.equal('fs-card[h:S,b,a]'));
  });

  it('keeps the wrapping in the history: undo takes the field and its group away together', () => {
    add('text', { label: 'A' });
    undo();
    cy.then(() => expect(outline()).to.equal(''));
    redo();
    cy.then(() => expect(outline()).to.equal('group[a]'));
  });

  it('does not rewrite a page that already has a field directly in the form, but adds beside it with a group', () => {
    cy.visit(`${STUDIO}?open=samples/external-data.html`);
    ready();
    source().then(doc =>
      expect(doc.querySelector('fx-fore > fx-control[ref="name"]'), 'as in the file').to.not.equal(
        null,
      ),
    );
    add('text', { label: 'Phone' });
    source().then(doc => {
      expect(
        doc.querySelector('fx-fore > fx-control[ref="name"]'),
        'the old field stays where it was',
      ).to.not.equal(null);
      expect(
        doc.querySelector('fx-fore > fx-group > fx-control[ref="phone"]'),
        'the new one has a group',
      ).to.not.equal(null);
    });
  });
});
