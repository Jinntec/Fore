import {
  EMPTY_PAGE,
  add,
  clickAt,
  frameDoc,
  indicator,
  open,
  outline,
  q,
  ready,
  select,
  STUDIO,
} from '../../support/studio';

/** a drag event in the studio window (menu, toolbar) or in the page frame */
function event(win: Window, type: string, init: Record<string, unknown> = {}) {
  const w = win as any;
  return new w.DragEvent(type, {
    bubbles: true,
    cancelable: true,
    dataTransfer: new w.DataTransfer(),
    ...init,
  });
}

describe('studio: how a drag is accepted', () => {
  beforeEach(() => {
    open(EMPTY_PAGE);
    add('text', { label: 'A' });
    add('text', { label: 'B' });
  });

  const startTile = (win: Window) =>
    (win.document.querySelector('#pop .tile[data-kind="number"]') as HTMLElement).dispatchEvent(
      event(win, 'dragstart'),
    );
  const startGrip = (win: Window) =>
    (win.document.getElementById('grip') as HTMLElement).dispatchEvent(event(win, 'dragstart'));
  /** a drag event over an element of the page (the drop effect is not checked: a script-made DataTransfer ignores it) */
  const over = (type: string, sel: string) => {
    const el = q(sel)!;
    const fw = frameDoc().defaultView as any;
    const r = el.getBoundingClientRect();
    const dt = new fw.DataTransfer();
    const e = new fw.DragEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
      dataTransfer: dt,
    });
    el.dispatchEvent(e);
    return e as DragEvent;
  };

  it('accepts a drag of a menu tile when it enters and while it is over the page, ', () => {
    cy.window().then(win => {
      startTile(win);
      expect(over('dragenter', 'fx-control[ref="a"]').defaultPrevented, 'dragenter accepted').to.be
        .true;
      const e = over('dragover', 'fx-control[ref="a"]');
      expect(e.defaultPrevented, 'dragover accepted').to.be.true;
      win.document.querySelector('#pop .tile')!.dispatchEvent(event(win, 'dragend'));
    });
  });

  it('accepts a drag of a selected component ', () => {
    select('fx-control[ref="a"]');
    cy.window().then(win => {
      startGrip(win);
      expect(over('dragenter', 'fx-control[ref="b"]').defaultPrevented).to.be.true;
      const e = over('dragover', 'fx-control[ref="b"]');
      expect(e.defaultPrevented).to.be.true;
      (win.document.getElementById('grip') as HTMLElement).dispatchEvent(event(win, 'dragend'));
    });
  });

  it('shows nothing and adds nothing for a drag it did not start, like a file dragged in from the desktop', () => {
    cy.then(() => {
      over('dragenter', 'fx-control[ref="a"]');
      over('dragover', 'fx-control[ref="a"]');
      over('drop', 'fx-control[ref="a"]');
    });
    indicator().should('equal', '');
    cy.get('#props').should('not.have.attr', 'open');
    cy.then(() => expect(outline()).to.equal('group[a,b]'));
  });

  it('shows and drops nothing any more once the drag is over', () => {
    cy.window().then(win => {
      startTile(win);
      win.document.querySelector('#pop .tile')!.dispatchEvent(event(win, 'dragend'));
      over('dragover', 'fx-control[ref="a"]');
      over('drop', 'fx-control[ref="a"]');
    });
    indicator().should('equal', '');
    cy.get('#props').should('not.have.attr', 'open');
  });
});

describe('studio: the menu while a tile is dragged from it', () => {
  beforeEach(() => {
    open(EMPTY_PAGE);
    add('text', { label: 'A' });
    cy.get('#addbtn').click();
    cy.get('#pop').should('be.visible');
  });

  const tile = (win: Window) =>
    win.document.querySelector('#pop .tile[data-kind="number"]') as HTMLElement;

  it('fades a moment after the drag started, and stays what it is for the mouse', () => {
    cy.window().then(win => {
      tile(win).dispatchEvent(event(win, 'dragstart'));
    });
    cy.get('#pop')
      .should('have.class', 'dragging')
      .and('have.css', 'opacity', '0.25')
      .and('have.css', 'pointer-events', 'auto');
    cy.window().then(win => {
      tile(win).dispatchEvent(event(win, 'dragend'));
    });
    cy.get('#pop').should('not.be.visible');
  });

  it('does not fade when the drag is over before the moment has passed', () => {
    cy.window().then(win => {
      tile(win).dispatchEvent(event(win, 'dragstart'));
      tile(win).dispatchEvent(event(win, 'dragend'));
    });
    cy.wait(500);
    cy.get('#pop').should('not.have.class', 'dragging');
  });

  it('hands what is dragged over the menu to the page below it', () => {
    cy.window().then(win => {
      tile(win).dispatchEvent(event(win, 'dragstart'));
      const pop = win.document.getElementById('pop') as HTMLElement;
      const r = pop.getBoundingClientRect();
      const e = event(win, 'dragover', {
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
      });
      pop.dispatchEvent(e);
      expect(e.defaultPrevented, 'accepted over the menu').to.be.true;
    });
    indicator().should('not.equal', '');
  });

  it('drops what is dropped on the menu onto the page below it', () => {
    cy.window().then(win => {
      tile(win).dispatchEvent(event(win, 'dragstart'));
      const pop = win.document.getElementById('pop') as HTMLElement;
      const r = pop.getBoundingClientRect();
      const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      pop.dispatchEvent(event(win, 'dragover', at));
      pop.dispatchEvent(event(win, 'drop', at));
    });
    cy.get('#props').should('have.attr', 'open');
    cy.get('#propsForm h3').should('contain.text', 'New field');
    cy.get('#cancelProps').click();
  });
});

describe('studio: the drag diagnostic (?debug=dnd)', () => {
  it('is off unless asked for', () => {
    open(EMPTY_PAGE);
    cy.get('#dndHud').should('not.exist');
  });

  it('shows the drag events of the studio and of the page', () => {
    cy.visit(`${STUDIO}?new=empty&debug=dnd`);
    ready();
    add('text', { label: 'A' });
    cy.get('#addbtn').click();
    cy.window().then(win => {
      (win.document.querySelector('#pop .tile') as HTMLElement).dispatchEvent(
        event(win, 'dragstart'),
      );
      const el = q('fx-control[ref="a"]')!;
      const fw = frameDoc().defaultView as any;
      const r = el.getBoundingClientRect();
      el.dispatchEvent(
        new fw.DragEvent('dragover', {
          bubbles: true,
          cancelable: true,
          clientX: r.left + 5,
          clientY: r.top + 5,
          dataTransfer: new fw.DataTransfer(),
        }),
      );
      (win.document.querySelector('#pop .tile') as HTMLElement).dispatchEvent(
        event(win, 'dragend'),
      );
    });
    cy.get('#dndHud')
      .should('contain.text', 'studio dragstart')
      .and('contain.text', 'page   dragover')
      .and('contain.text', 'prevented');
  });
});
