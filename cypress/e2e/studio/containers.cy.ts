import {
  EMPTY_PAGE,
  add,
  afterRender,
  apply,
  clickAt,
  data,
  dragSelected,
  dragTile,
  fill,
  hoverSelected,
  indicator,
  open,
  outline,
  q,
  ready,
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

describe('studio: containers', () => {
  beforeEach(() => open(EMPTY_PAGE));

  describe('sections and columns', () => {
    it('lays a column group out as a grid, not as a block', () => {
      add('cols2');
      cy.then(() => {
        const g = q('fx-group')!;
        expect(getComputedStyle(g).display).to.equal('grid');
        expect(g.className).to.contain('fs-cols-2');
      });
    });

    it('puts two fields side by side and wraps the third', () => {
      add('cols2');
      dropField('text', 'A', 'fx-group');
      add('text', { label: 'B' });
      add('text', { label: 'C' });
      cy.then(() => {
        const [a, b, c] = ['a', 'b', 'c'].map(r =>
          q(`fx-control[ref="${r}"]`)!.getBoundingClientRect(),
        );
        expect(b.left, 'B beside A').to.be.greaterThan(a.right - 1);
        expect(Math.abs(b.top - a.top)).to.be.lessThan(2);
        expect(c.top, 'C below').to.be.greaterThan(a.bottom - 1);
      });
    });

    it('changes the number of columns of a group', () => {
      add('cols2');
      cy.get('#editprops').click();
      fill({ cols: '3' });
      apply();
      cy.then(() => expect(q('fx-group')!.className).to.contain('fs-cols-3'));
      cy.get('#editprops').click();
      fill({ cols: '1' });
      apply();
      source().then(doc => {
        expect(doc.querySelector('fx-group')!.className).to.not.match(/fs-cols/);
      });
    });

    it('shows a drop hint in an empty group, also when it only has a title', () => {
      add('cols2');
      cy.then(() =>
        expect(getComputedStyle(q('fx-group')!, '::after').content).to.contain(
          'Drop components here',
        ),
      );
      add('section', { title: 'Details' });
      cy.then(() => {
        const section = q('fx-group.fs-card')!;
        expect(getComputedStyle(section, '::after').content, 'title only').to.contain(
          'Drop components here',
        );
      });
    });

    it('drops the hint once the group has a field', () => {
      add('section', { title: 'Details' });
      add('text', { label: 'Name' }); // the insertion point is inside the new section
      cy.then(() =>
        expect(getComputedStyle(q('fx-group.fs-card')!, '::after').content).to.equal('none'),
      );
      cy.then(() => expect(outline()).to.equal('fs-card[h:Details,name]'));
    });

    it('adds into a new container, not after it', () => {
      add('cols3');
      add('text', { label: 'A' });
      cy.then(() => expect(outline()).to.equal('fs-cols-3[a]'));
    });
  });

  describe('dropping', () => {
    it('drops a field into an empty group', () => {
      add('cols2');
      dropField('text', 'Name', 'fx-group');
      cy.then(() => expect(outline()).to.equal('fs-cols-2[name]'));
    });

    it('shows where a drop would go: into, before and after', () => {
      add('cols2');
      dropField('text', 'Name', 'fx-group');
      add('text', { label: 'City' });
      clickAt('fx-control[ref="city"]');
      hoverSelected('fx-control[ref="name"]', 0.1, 0.5).should(
        'equal',
        'fx-control(name) <- box-shadow:-4px 0 0 0 #e04bff',
      );
      hoverSelected('fx-control[ref="name"]', 0.9, 0.5).should(
        'equal',
        'fx-control(name) <- box-shadow:4px 0 0 0 #e04bff',
      );
    });

    it('uses left and right for fields side by side, top and bottom for stacked ones', () => {
      add('text', { label: 'A' });
      add('text', { label: 'B' });
      clickAt('fx-control[ref="b"]');
      hoverSelected('fx-control[ref="a"]', 0.5, 0.1).should(
        'equal',
        'fx-control(a) <- box-shadow:0 -4px 0 0 #e04bff',
      );
      hoverSelected('fx-control[ref="a"]', 0.5, 0.9).should(
        'equal',
        'fx-control(a) <- box-shadow:0 4px 0 0 #e04bff',
      );
    });

    it('drops before and after fields in columns', () => {
      add('cols2');
      dropField('text', 'A', 'fx-group');
      add('text', { label: 'B' });
      dropField('number', 'Zero', 'fx-control[ref="a"]', 0.1, 0.5); // left edge: before A
      cy.then(() => expect(refs()).to.deep.equal(['zero', 'a', 'b']));
      dropField('date', 'Last', 'fx-control[ref="b"]', 0.5, 0.9); // B is alone in its row: its lower edge is after it
      cy.then(() => expect(refs()).to.deep.equal(['zero', 'a', 'b', 'last']));
    });

    it('drops onto the page when no element is hit', () => {
      add('text', { label: 'A' });
      dropField('text', 'B', 'fx-fore', 0.5, 0.95);
      cy.then(() => expect(refs()).to.deep.equal(['a', 'b']));
    });
  });

  describe('moving', () => {
    beforeEach(() => {
      add('cols2');
      dropField('text', 'A', 'fx-group');
      add('text', { label: 'B' });
      add('text', { label: 'C' });
    });

    it('moves a field to the other side of its neighbour', () => {
      select('fx-control[ref="a"]');
      dragSelected('fx-control[ref="b"]', 0.9, 0.5);
      cy.then(() => expect(refs()).to.deep.equal(['b', 'a', 'c']));
    });

    it('moves a field before another, from below', () => {
      select('fx-control[ref="c"]');
      dragSelected('fx-control[ref="a"]', 0.1, 0.5);
      cy.then(() => expect(refs()).to.deep.equal(['c', 'a', 'b']));
    });

    it('moves a field out of a group onto the page', () => {
      select('fx-control[ref="a"]');
      dragSelected('fx-fore', 0.5, 0.97);
      cy.then(() => expect(outline()).to.equal('fs-cols-2[b,c] | group[a]'));
      data().should('equal', '<data> <a></a> <b></b> <c></c> </data>');
    });

    it('does not let a group be dropped into itself', () => {
      select('fx-group');
      hoverSelected('fx-control[ref="b"]', 0.5, 0.5).should('equal', '');
    });

    it('undoes a move', () => {
      select('fx-control[ref="c"]');
      dragSelected('fx-control[ref="a"]', 0.1, 0.5);
      undo();
      cy.then(() => expect(refs()).to.deep.equal(['a', 'b', 'c']));
    });
  });

  describe('nesting', () => {
    it('puts a section inside a column group, next to fields', () => {
      add('cols2');
      dropField('text', 'A', 'fx-group');
      add('text', { label: 'B' });
      add('section', { title: 'Details' });
      cy.then(() => expect(outline()).to.equal('fs-cols-2[a,b,fs-card[h:Details]]'));
      select('fx-group.fs-card', 0.02, 0.9);
      dragSelected('fx-control[ref="b"]', 0.1, 0.5);
      cy.then(() => expect(outline()).to.equal('fs-cols-2[a,fs-card[h:Details],b]'));
    });

    it('keeps adding inside the section it just filled', () => {
      add('section', { title: 'Details' });
      add('text', { label: 'Name' });
      add('section', { title: 'More' });
      cy.then(() => expect(outline()).to.equal('fs-card[h:Details,name,fs-card[h:More]]'));
      data().should('equal', '<data> <name></name> </data>');
    });
  });
});
