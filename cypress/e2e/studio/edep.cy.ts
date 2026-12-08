import {
  afterRender,
  apply,
  chooseTile,
  clickAt,
  fill,
  parts,
  q,
  qa,
  ready,
  source,
  STUDIO,
  undo,
} from '../../support/studio';

/**
 * demo/edep/edit.html is the hard case: a whole application with a form at the top level, 21 instances (most of them
 * loaded from files), 17 fx-include parts, fx-functions with JavaScript and XQuery, and web components.
 */
describe('studio: the EDEp editor (demo/edep/edit.html)', () => {
  beforeEach(() => {
    cy.visit(`${STUDIO}?open=${encodeURIComponent('../edep/edit.html')}`);
    ready();
    // the form of the page has 8 controls; the rest come from its parts, which are fetched before the page is shown
    cy.wrap(null, { timeout: 15000 }).should(() =>
      expect(qa('fx-control').length, 'controls with the parts').to.be.greaterThan(100),
    );
  });

  it('opens it and shows the form with its data', () => {
    cy.get('#name').should('have.text', 'edit.html');
    cy.then(() => expect(qa('details').length, 'the collapsible sections').to.equal(16));
  });

  it('opens every section while editing, since clicks are blocked and could not open them', () => {
    cy.then(() => expect(qa<HTMLDetailsElement>('details').every(d => d.open)).to.be.true);
    clickAt('details summary');
    cy.then(() => expect((q('details') as HTMLDetailsElement).open).to.be.true);
  });

  it('shows the content of all 17 parts, the ones that load on a toggle as well', () => {
    parts().then(list => {
      expect(list).to.have.length(17);
      expect(
        list.every(p => !p.changed),
        'nothing is changed by opening them',
      ).to.be.true;
    });
    cy.then(() => {
      const empty = qa('fx-include').filter(
        i => !i.querySelector('[data-fx-include-content],[data-fx-include-replacement]'),
      );
      expect(
        empty.map(i => i.getAttribute('id') ?? i.className),
        'includes without content',
      ).to.deep.equal([]);
    });
  });

  it('keeps everything of the page when it is saved: elements, functions, instances, scripts and comments', () => {
    cy.request('edep/edit.html').then(response => {
      // what the dev server sends has its own script added, and a ?t=<time> on module scripts: not part of the file
      const text = (response.body as string)
        .replace(/[ \t]*<script type="module" src="\/@vite\/client"><\/script>\r?\n?/, '')
        .replace(/(<script[^>]*\bsrc="[^"]*?)\?t=\d+(")/g, '$1$2');
      const original = new DOMParser().parseFromString(text, 'text/html');
      source().then(saved => {
        const tags = (d: Document) => {
          const m: Record<string, number> = {};
          d.querySelectorAll('*').forEach(e => (m[e.localName] = (m[e.localName] || 0) + 1));
          return m;
        };
        expect(tags(saved), 'elements').to.deep.equal(tags(original));
        const texts = (d: Document, sel: string) =>
          Array.from(d.querySelectorAll(sel)).map(e => e.textContent);
        expect(texts(saved, 'fx-function'), 'fx-function bodies').to.deep.equal(
          texts(original, 'fx-function'),
        );
        const attrs = (d: Document) =>
          Array.from(d.querySelectorAll('fx-instance')).map(i =>
            i.getAttributeNames().sort().join(','),
          );
        expect(attrs(saved), 'instance attributes').to.deep.equal(attrs(original));
        const scripts = (d: Document) =>
          Array.from(d.querySelectorAll('script')).map(s => s.getAttribute('src') ?? 'inline');
        expect(scripts(saved), 'scripts').to.deep.equal(scripts(original));
        const comments = (html: string) => (html.match(/<!--/g) || []).length;
        expect(comments(saved.documentElement.outerHTML), 'comments').to.equal(
          comments(original.documentElement.outerHTML),
        );
        expect(saved.documentElement.outerHTML).to.not.contain('@vite/client');
        const includes = Array.from(saved.querySelectorAll('fx-include[src]'));
        expect(includes, 'the includes are still there').to.have.length(17);
        expect(
          includes.every(i => i.children.length === 0),
          'and empty, as in the file',
        ).to.be.true;
      });
    });
  });

  describe('the parts can be selected and edited', () => {
    it('selects a control of an included part itself, and says which file it is saved in', () => {
      clickAt('#object fx-repeat fx-control');
      cy.get('#tools').should('be.visible').and('not.have.class', 'root');
      cy.get('#partTag').should('be.visible').and('have.text', 'object.html');
      cy.then(() => {
        const css = q('head')!.ownerDocument.getElementById('fs-dyn')!.textContent!;
        const id = css.match(/data-fs="(n\d+)"\]\{outline:2px solid/)![1];
        expect(q(`[data-fs="${id}"]`)!.localName).to.equal('fx-control');
      });
    });

    it('selects the title field of the page itself, which is saved in the page', () => {
      clickAt('#edeptitle');
      cy.get('#tools').should('be.visible');
      cy.get('#partTag').should('not.be.visible');
    });

    it('saves a change in a part to that part only', () => {
      clickAt('#object fx-repeat fx-control');
      cy.get('#editprops').click();
      fill({ label: 'Kind' });
      apply();
      parts().then(list => {
        const changed = list.filter(p => p.changed);
        expect(changed.map(p => p.name)).to.deep.equal(['object.html']);
        expect(changed[0].text).to.contain('<label>Kind</label>');
        expect(changed[0].text.trimStart().startsWith('<fx-group'), 'still a fragment').to.be.true;
      });
      cy.get('#save').should('have.text', 'Save (+1)');
      source().then(doc => expect(doc.documentElement.outerHTML).to.not.contain('Kind'));
      undo();
      parts().then(list => expect(list.every(p => !p.changed)).to.be.true);
    });
  });

  it('shows the parts in preview too', () => {
    afterRender(() => cy.get('#edit').uncheck());
    cy.wrap(null, { timeout: 10000 }).should(() => {
      expect(
        q('fx-include[src="parts/verification.html"]') ?? q('fx-include[immediate]'),
        'an include',
      ).to.not.equal(null);
      expect(qa('fx-control').length).to.be.greaterThan(100);
    });
  });

  it('binds a new field by name: its data comes from a file, and the page creates missing nodes itself', () => {
    chooseTile('text');
    cy.get('#propsForm')
      .should('contain.text', 'ref')
      .and('contain.text', 'created when the form runs');
    fill({ label: 'Smoke' });
    apply();
    source().then(doc => {
      expect(doc.querySelector('fx-control[ref="smoke"] > label')!.textContent).to.equal('Smoke');
    });
    cy.window().then(win =>
      expect((win as any).__studio.instance(), 'no data added to the page').to.equal(null),
    );
  });

  it('takes an edit and gives it back, quickly', () => {
    source().then(before => {
      const original = before.documentElement.outerHTML;
      cy.get('#addbtn').click();
      cy.get('#pop .tile[data-kind="heading"]').click();
      cy.get('#propsForm [name="text"]').clear().type('Note');
      const started = Date.now();
      afterRender(() => cy.get('#applyProps').click());
      cy.then(() => expect(Date.now() - started, 'ms to rebuild the page').to.be.lessThan(10000)); // a CI runner needs about 6s
      source().then(doc => expect(doc.documentElement.outerHTML).to.contain('<h2>Note</h2>'));
      afterRender(() => cy.get('#undo').click());
      source().then(after => expect(after.documentElement.outerHTML).to.equal(original));
    });
  });
});
