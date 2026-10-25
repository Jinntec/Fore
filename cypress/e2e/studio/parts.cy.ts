import {
  EMPTY_PAGE,
  afterRender,
  apply,
  clickAt,
  data,
  dragSelected,
  dragTile,
  fill,
  open,
  openContents,
  parts,
  q,
  qa,
  ready,
  refs,
  select,
  source,
  STUDIO,
  undo,
} from '../../support/studio';

/** the (only) place a page with includes is saved in: the page itself, plus one file for each part that changed */
describe('studio: parts that a page includes (fx-include)', () => {
  beforeEach(() => {
    cy.visit(`${STUDIO}?open=samples/with-parts.html`);
    cy.get('#name').should('have.text', 'with-parts.html');
    cy.wrap(null).should(() =>
      expect(qa('fx-control').length, 'controls of the page and its parts').to.equal(5),
    );
  });

  describe('opening', () => {
    it('shows the content of every part, also the one that loads on a toggle', () => {
      cy.then(() => expect(refs()).to.deep.equal(['street', 'city', 'note', 'boxed', 'extra']));
    });

    it('opens the sections the parts are in, since they could not be opened while editing', () => {
      cy.then(() => expect((q('details#more') as HTMLDetailsElement).open).to.be.true);
    });

    it('knows the files, and none of them is changed yet', () => {
      parts().then(list => {
        expect(list.map(p => p.name)).to.deep.equal(['address.html', 'notes.html', 'box.html']);
        expect(list.every(p => !p.changed)).to.be.true;
      });
      cy.get('#save').should('have.text', 'Save');
    });

    it('shows the parts in preview too, without waiting for their events', () => {
      afterRender(() => cy.get('#edit').uncheck());
      cy.wrap(null).should(() =>
        expect(refs()).to.deep.equal(['street', 'city', 'note', 'boxed', 'extra']),
      );
    });

    it('cannot find the parts of a page that was picked from disk, and leaves its includes alone', () => {
      cy.get('#file').selectFile(
        {
          contents: Cypress.Buffer.from(
            '<html><body><fx-fore><fx-include src="parts/address.html" immediate></fx-include></fx-fore></body></html>',
          ),
          fileName: 'plain.html',
        },
        { force: true },
      );
      cy.get('#name').should('have.text', 'plain.html');
      parts().then(list => expect(list).to.have.length(0));
    });
  });

  describe('selecting', () => {
    it('selects a control of a part itself, and says which file it is saved in', () => {
      clickAt('fx-control[ref="street"]');
      cy.get('#tools').should('be.visible').and('not.have.class', 'root');
      cy.get('#partTag').should('be.visible').and('have.text', 'address.html');
    });

    it('names the file of a part reached through a selector', () => {
      clickAt('fx-control[ref="boxed"]');
      cy.get('#partTag').should('have.text', 'box.html');
    });

    it('shows no file for a control of the page itself', () => {
      clickAt('fx-control[ref="extra"]');
      cy.get('#tools').should('be.visible');
      cy.get('#partTag').should('not.be.visible');
    });
  });

  describe('editing a part', () => {
    const editLabel = (ref: string, label: string) => {
      clickAt(`fx-control[ref="${ref}"]`);
      cy.get('#editprops').click();
      fill({ label });
      apply();
    };

    it('changes only the file of that part, and the Save button says so', () => {
      editLabel('street', 'Street and number');
      parts().then(list => {
        expect(list.filter(p => p.changed).map(p => p.name)).to.deep.equal(['address.html']);
        expect(list[0].text).to.contain('<label>Street and number</label>');
        expect(list[0].text).to.contain('<h3>Address</h3>');
      });
      cy.get('#save')
        .should('have.text', 'Save (+1)')
        .and('have.attr', 'title')
        .and('contain', 'address.html');
    });

    it('leaves the include in the saved page as it was, with nothing of the part in it', () => {
      editLabel('street', 'Street and number');
      source().then(doc => {
        const include = doc.querySelector('fx-include[src="parts/address.html"]')!;
        expect(include.getAttribute('src')).to.equal('parts/address.html');
        expect(include.hasAttribute('immediate')).to.be.true;
        expect(include.children.length, 'nothing inside the include').to.equal(0);
        expect(doc.documentElement.outerHTML)
          .to.not.contain('Street and number')
          .and.not.contain('data-fs');
      });
    });

    it('keeps what the file has around the part: a fragment with comments, and a document with a selector', () => {
      editLabel('note', 'My note');
      editLabel('boxed', 'In the box');
      parts().then(list => {
        const notes = list.find(p => p.name === 'notes.html')!;
        expect(notes.text)
          .to.contain('<!-- notes of the page -->')
          .and.to.contain('<h3>Notes</h3>')
          .and.to.contain('<label>My note</label>');
        expect(notes.text).to.not.contain('<html');
        const box = list.find(p => p.name === 'box.html')!;
        expect(box.text)
          .to.contain('<title>A box</title>')
          .and.to.contain('This paragraph is not part of the include.');
        expect(box.text).to.contain('<label>In the box</label>').and.to.contain('<!DOCTYPE html>');
      });
    });

    it('adds a component to a part, with its data on the page', () => {
      dragTile('text', 'fx-group.address h3', 0.5, 0.9);
      fill({ label: 'Phone' });
      apply();
      cy.then(() =>
        expect(refs()).to.deep.equal(['phone', 'street', 'city', 'note', 'boxed', 'extra']),
      );
      parts().then(list => {
        const address = list.find(p => p.name === 'address.html')!;
        expect(address.changed).to.be.true;
        expect(address.text).to.contain('<label>Phone</label>');
      });
      data().should('contain', '<phone></phone>');
    });

    it('moves a component from a part to the page: it leaves the file of the part', () => {
      select('fx-control[ref="city"]');
      dragSelected('fx-fore', 0.5, 0.97);
      parts().then(list => {
        expect(list.find(p => p.name === 'address.html')!.text).to.not.contain('ref="city"');
      });
      source().then(doc => {
        expect(
          doc.querySelector('fx-fore > fx-group > fx-control[ref="city"]'),
          'on the page now',
        ).to.not.equal(null);
      });
    });

    it('deletes a component of a part', () => {
      select('fx-control[ref="city"]');
      afterRender(() => cy.get('#del').click());
      parts().then(list =>
        expect(list.find(p => p.name === 'address.html')!.text).to.not.contain('City'),
      );
      data().should('not.contain', '<city>');
    });

    it('undoes an edit of a part completely', () => {
      editLabel('street', 'Street and number');
      undo();
      parts().then(list => expect(list.every(p => !p.changed)).to.be.true);
      cy.get('#save').should('have.text', 'Save');
      cy.then(() => expect(q('fx-control[ref="street"] label')!.textContent).to.equal('Street'));
    });
  });

  describe('saving', () => {
    beforeEach(() =>
      cy.exec(
        'rm -f cypress/downloads/with-parts.html cypress/downloads/address.html cypress/downloads/notes.html cypress/downloads/box.html',
      ),
    );

    it('writes the page and the part that changed, and nothing else', () => {
      clickAt('fx-control[ref="street"]');
      cy.get('#editprops').click();
      fill({ label: 'Street and number' });
      apply();
      cy.get('#save').click();
      cy.readFile('cypress/downloads/with-parts.html', { timeout: 10000 }).then((html: string) => {
        expect(html).to.contain('<fx-include immediate="" src="parts/address.html"></fx-include>');
        expect(html).to.not.contain('Street and number');
      });
      cy.readFile('cypress/downloads/address.html', { timeout: 10000 }).then((html: string) => {
        expect(html.trimStart().startsWith('<fx-group'), 'a fragment, as it was').to.be.true;
        expect(html).to.contain('<label>Street and number</label>').and.not.contain('data-fs');
      });
      cy.exec('ls cypress/downloads')
        .its('stdout')
        .should('not.contain', 'notes.html')
        .and('not.contain', 'box.html');
    });

    it('leaves the dev server out of the saved page and the parts', () => {
      clickAt('fx-control[ref="boxed"]');
      cy.get('#editprops').click();
      fill({ label: 'In the box' });
      apply();
      cy.get('#save').click();
      cy.readFile('cypress/downloads/with-parts.html', { timeout: 10000 }).should(
        'not.contain',
        '@vite/client',
      );
      cy.readFile('cypress/downloads/box.html', { timeout: 10000 }).should(
        'not.contain',
        '@vite/client',
      );
    });

    it('writes only the page when no part changed', () => {
      cy.get('#save').click();
      cy.readFile('cypress/downloads/with-parts.html', { timeout: 10000 });
      cy.exec('ls cypress/downloads').its('stdout').should('not.contain', 'address.html');
    });
  });
});
