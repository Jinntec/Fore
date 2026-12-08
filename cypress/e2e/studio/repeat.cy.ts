import {
  EMPTY_PAGE,
  add,
  afterRender,
  apply,
  binds,
  clickAt,
  data,
  dragSelected,
  dragTile,
  fill,
  frameDoc,
  hoverSelected,
  open,
  outline,
  q,
  qa,
  redo,
  refs,
  select,
  source,
  undo,
} from '../../support/studio';

const dropField = (kind: string, label: string, sel: string, fx = 0.5, fy = 0.5) => {
  dragTile(kind, sel, fx, fy);
  fill({ label });
  apply();
};

/** the inner "row" counts of every repeat in the live page, per outer row: "orders:2/1" */
const rowCounts = () =>
  qa('fx-fore > fx-group.fs-repeat')
    .map(g => {
      const rows = Array.from(g.querySelectorAll(':scope > fx-repeat > fx-repeatitem'));
      return `${g.querySelector('fx-repeat')!.getAttribute('ref')!.split('/')[0]}:${rows.map(r => r.querySelectorAll('fx-repeat > fx-repeatitem').length).join('/')}`;
    })
    .join(' ');

describe('studio: repeats', () => {
  beforeEach(() => open(EMPTY_PAGE));

  describe('creating', () => {
    it('asks for the name of the repeat and builds a row with a field, Remove and Add', () => {
      cy.get('#addbtn').click();
      cy.get('.tile[data-kind="repeat"]').should('contain.text', 'Repeat').click();
      cy.get('#propsForm h3').should('have.text', 'New repeat');
      cy.get('#propsForm [name="name"]').should('exist');
      fill({ name: 'orders' });
      apply();
      cy.then(() =>
        expect(outline()).to.equal('fs-repeat[repeat(orders/item)<text,btn:Remove>,btn:Add]'),
      );
      data().should('equal', '<data> <orders> <item> <text></text> </item> </orders> </data>');
    });

    it('needs a name', () => {
      cy.get('#addbtn').click();
      cy.get('.tile[data-kind="repeat"]').click();
      fill({ name: '' });
      cy.get('#applyProps').should('be.disabled');
      cy.get('#cancelProps').click();
    });

    it('writes a class the page can style', () => {
      add('repeat', { name: 'orders' });
      source().then(doc => {
        expect(doc.querySelectorAll('fx-group.fs-repeat > fx-repeat > template').length).to.equal(
          1,
        );
      });
    });
  });

  describe('working in preview', () => {
    beforeEach(() => {
      add('repeat', { name: 'orders' });
      afterRender(() => cy.get('#edit').uncheck());
    });

    it('adds and removes rows', () => {
      const rows = () => qa('fx-repeatitem').length;
      cy.then(() => expect(rows()).to.equal(1));
      cy.then(() => cy.wrap(q('fx-trigger:has(fx-insert) button')!).click());
      cy.wrap(null).should(() => expect(rows()).to.equal(2));
      cy.then(() =>
        cy.wrap(qa('fx-repeatitem')[1].querySelector<HTMLElement>('fx-trigger button')!).click(),
      );
      cy.wrap(null).should(() => expect(rows()).to.equal(1));
    });
  });

  describe('fields in rows', () => {
    beforeEach(() => add('repeat', { name: 'orders' }));

    it('drops a field into the row; its data goes into every item', () => {
      dropField('number', 'Amount', 'fx-repeatitem fx-control', 0.9, 0.5);
      cy.then(() =>
        expect(outline()).to.equal(
          'fs-repeat[repeat(orders/item)<text,amount,btn:Remove>,btn:Add]',
        ),
      );
      data().should(
        'equal',
        '<data> <orders> <item> <text></text> <amount></amount> </item> </orders> </data>',
      );
    });

    it('keeps a rule on a row field under the full path', () => {
      dropField('number', 'Amount', 'fx-repeatitem fx-control', 0.9, 0.5);
      clickAt('fx-repeatitem fx-control[ref="amount"]');
      cy.get('#editprops').click();
      fill({ requiredExpr: 'true()' });
      apply();
      binds().should('deep.equal', [
        '<fx-bind ref="orders/item/amount" required="true()"></fx-bind>',
      ]);
    });

    it('moves a field out of the repeat: it gets its own data and its rule follows', () => {
      dropField('number', 'Amount', 'fx-repeatitem fx-control', 0.9, 0.5);
      clickAt('fx-repeatitem fx-control[ref="amount"]');
      cy.get('#editprops').click();
      fill({ requiredExpr: 'true()' });
      apply();
      select('fx-repeatitem fx-control[ref="amount"]');
      dragSelected('fx-fore > fx-group.fs-repeat', 0.5, 0.97);
      cy.then(() =>
        expect(outline()).to.equal(
          'fs-repeat[repeat(orders/item)<text,btn:Remove>,btn:Add] | group[amount]',
        ),
      );
      data().should(
        'equal',
        '<data> <orders> <item> <text></text> </item> </orders> <amount></amount> </data>',
      );
      binds().should('deep.equal', ['<fx-bind ref="amount" required="true()"></fx-bind>']);
    });

    it('moves a field back in, and the move can be undone and redone', () => {
      dropField('number', 'Amount', 'fx-repeatitem fx-control', 0.9, 0.5);
      select('fx-repeatitem fx-control[ref="amount"]');
      dragSelected('fx-fore > fx-group.fs-repeat', 0.5, 0.97);
      const out =
        '<data> <orders> <item> <text></text> </item> </orders> <amount></amount> </data>';
      const inn =
        '<data> <orders> <item> <text></text> <amount></amount> </item> </orders> </data>';
      data().should('equal', out);
      undo();
      data().should('equal', inn);
      redo();
      data().should('equal', out);
      // back in, with a unique name if needed
      select('fx-control[ref="amount"]');
      dragSelected('fx-repeatitem fx-control[ref="text"]', 0.9, 0.5);
      data().should('equal', inn);
    });

    it('deleting a repeat removes everything it owned', () => {
      dropField('number', 'Amount', 'fx-repeatitem fx-control', 0.9, 0.5);
      select('fx-fore > fx-group.fs-repeat', 0.97, 0.95);
      afterRender(() => cy.get('#del').click());
      cy.then(() => expect(outline()).to.equal(''));
      data().should('equal', '<data></data>');
    });
  });

  describe('a repeat inside a repeat', () => {
    beforeEach(() => {
      add('repeat', { name: 'orders' });
      dragTile('repeat', 'fx-repeatitem fx-control', 0.9, 0.5);
      fill({ name: 'tags' });
      apply();
    });

    it('is placed in the row, next to the field, with nested data', () => {
      cy.then(() =>
        expect(outline()).to.equal(
          'fs-repeat[repeat(orders/item)<text,fs-repeat[repeat(tags/item)<text,btn:Remove>,btn:Add],btn:Remove>,btn:Add]',
        ),
      );
      data().should(
        'equal',
        '<data> <orders> <item> <text></text> <tags> <item> <text></text> </item> </tags> </item> </orders> </data>',
      );
    });

    it('works in preview: every outer row has its own inner rows', () => {
      afterRender(() => cy.get('#edit').uncheck());
      cy.then(() => expect(rowCounts()).to.equal('orders:1'));
      cy.then(() => q('fx-fore > fx-group.fs-repeat > fx-trigger button')!.click());
      cy.then(() =>
        cy
          .wrap(null)
          .should(() =>
            expect(qa('fx-fore > fx-group.fs-repeat > fx-repeat > fx-repeatitem').length).to.equal(
              2,
            ),
          ),
      );
      cy.then(() =>
        qa('fx-fore > fx-group.fs-repeat > fx-repeat > fx-repeatitem')[0]
          .querySelector<HTMLElement>('fx-group.fs-repeat > fx-trigger button')!
          .click(),
      );
      cy.then(() =>
        cy.wrap(null).should(() => {
          const outer = qa('fx-fore > fx-group.fs-repeat > fx-repeat > fx-repeatitem');
          expect(
            outer.map(r => r.querySelectorAll('fx-repeat > fx-repeatitem').length),
          ).to.deep.equal([2, 1]);
        }),
      );
    });

    it('cannot be dropped into itself or anything inside it', () => {
      select('fx-fore > fx-group.fs-repeat', 0.97, 0.95);
      hoverSelected('fx-repeatitem fx-group.fs-repeat fx-control', 0.5, 0.5).should('equal', '');
      hoverSelected('fx-repeatitem > fx-control', 0.5, 0.5).should('equal', '');
    });

    it('moves out of the outer repeat; its data moves to the page', () => {
      select('fx-repeatitem fx-group.fs-repeat', 0.97, 0.95);
      dragSelected('fx-fore > fx-group.fs-repeat', 0.5, 0.98);
      cy.then(() => expect(qa('fx-fore > fx-group').length).to.equal(2));
      data().should(
        'equal',
        '<data> <orders> <item> <text></text> </item> </orders> <tags> <item> <text></text> </item> </tags> </data>',
      );
    });
  });

  describe('between two repeats', () => {
    beforeEach(() => {
      add('repeat', { name: 'orders' });
      add('repeat', { name: 'invoices' });
      dragTile(
        'repeat',
        'fx-fore > fx-group.fs-repeat:nth-of-type(1) fx-repeatitem fx-control',
        0.9,
        0.5,
      );
      fill({ name: 'tags' });
      apply();
    });

    const before =
      '<data> <orders> <item> <text></text> <tags> <item> <text></text> </item> </tags> </item> </orders> <invoices> <item> <text></text> </item> </invoices> </data>';
    const after =
      '<data> <orders> <item> <text></text> </item> </orders> <invoices> <item> <text></text> <tags> <item> <text></text> </item> </tags> </item> </invoices> </data>';

    const move = () => {
      select('fx-repeatitem fx-group.fs-repeat', 0.97, 0.95);
      dragSelected(
        'fx-fore > fx-group.fs-repeat:nth-of-type(2) fx-repeatitem fx-control',
        0.9,
        0.5,
      );
    };

    it('moves an inner repeat from one repeat to another, with its data', () => {
      data().should('equal', before);
      move();
      cy.then(() => {
        const groups = qa('fx-fore > fx-group.fs-repeat');
        expect(
          groups[0].querySelectorAll('fx-repeatitem fx-group.fs-repeat').length,
          'orders',
        ).to.equal(0);
        expect(
          groups[1].querySelectorAll('fx-repeatitem fx-group.fs-repeat').length,
          'invoices',
        ).to.equal(1);
      });
      data().should('equal', after);
    });

    it('undoes and redoes that move', () => {
      move();
      undo();
      data().should('equal', before);
      cy.then(() =>
        expect(
          qa('fx-fore > fx-group.fs-repeat')[0].querySelectorAll('fx-repeatitem fx-group.fs-repeat')
            .length,
        ).to.equal(1),
      );
      redo();
      data().should('equal', after);
      cy.then(() =>
        expect(
          qa('fx-fore > fx-group.fs-repeat')[1].querySelectorAll('fx-repeatitem fx-group.fs-repeat')
            .length,
        ).to.equal(1),
      );
    });

    it('steps all the way back through the history', () => {
      move();
      for (let i = 0; i < 4; i++) undo();
      data().should('equal', '<data></data>');
      cy.get('#undo').should('be.disabled');
      for (let i = 0; i < 4; i++) redo();
      data().should('equal', after);
    });

    it('works in preview after the move', () => {
      move();
      afterRender(() => cy.get('#edit').uncheck());
      cy.then(() => q('fx-fore > fx-group.fs-repeat:nth-of-type(2) > fx-trigger button')!.click());
      cy.then(() =>
        cy
          .wrap(null)
          .should(() =>
            expect(
              qa('fx-fore > fx-group.fs-repeat:nth-of-type(2) > fx-repeat > fx-repeatitem').length,
            ).to.equal(2),
          ),
      );
      cy.then(() =>
        qa('fx-fore > fx-group.fs-repeat:nth-of-type(2) > fx-repeat > fx-repeatitem')[0]
          .querySelector<HTMLElement>('fx-group.fs-repeat > fx-trigger button')!
          .click(),
      );
      cy.then(() =>
        cy.wrap(null).should(() => expect(rowCounts()).to.equal('orders:0 invoices:2/1')),
      );
    });
  });
});
