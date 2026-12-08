import {
  EMPTY_PAGE,
  add,
  afterRender,
  clickAt,
  frameDoc,
  indicator,
  open,
  openContents,
  outline,
  q,
  ready,
  select,
  source,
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

describe('studio: what a drag carries', () => {
  beforeEach(() => open());

  const types = (selector: string) =>
    cy.get(selector).then($e => {
      const dataTransfer = new DataTransfer();
      $e[0].dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer }));
      const carried = [...dataTransfer.types];
      $e[0].dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer }));
      return cy.wrap(carried);
    });

  it('is nothing a browser could open, for a tile of the menu', () => {
    cy.get('#addbtn').click();
    types('#pop .tile[data-kind="text"]').should('deep.equal', ['application/x-fore-studio']);
  });

  it('is nothing a browser could open, for the grip', () => {
    clickAt('fx-fore', 0.5, 0.5);
    cy.get('#tools').should('be.visible');
    types('#grip').should('deep.equal', ['application/x-fore-studio']);
  });
});

describe('studio: drops nobody handles', () => {
  beforeEach(() => open());

  /** a drag that is not the studio's own, like a link, a file or marked text */
  const foreign = (type: string, target: Element, win: any) => {
    const dataTransfer = new win.DataTransfer();
    dataTransfer.setData('text/uri-list', 'https://example.invalid/');
    const e = new win.DragEvent(type, { bubbles: true, cancelable: true, composed: true, dataTransfer });
    target.dispatchEvent(e);
    return e.defaultPrevented;
  };

  it('are refused in the studio', () => {
    cy.window().then(win => {
      for (const sel of ['body', 'header', '#frame']) {
        const target = win.document.querySelector(sel) ?? win.document.body;
        expect(foreign('dragover', target, win), `dragover ${sel}`).to.be.true;
        expect(foreign('drop', target, win), `drop ${sel}`).to.be.true;
      }
    });
  });

  it('are refused in the page', () => {
    cy.then(() => {
      const d: any = frameDoc();
      expect(foreign('dragover', d.body, d.defaultView)).to.be.true;
      expect(foreign('drop', d.body, d.defaultView)).to.be.true;
    });
  });

  it('leave text fields alone', () => {
    cy.get('#gear').click();
    cy.window().then(win => {
      const input = win.document.querySelector('#propsForm [name="id"]')!;
      expect(foreign('drop', input, win)).to.be.false;
    });
    cy.get('#cancelProps').click();
  });
});

describe('studio: a page that asks before it is left', () => {
  const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Asks</title></head>
<body>
<fx-fore show-confirmation>
  <fx-model><fx-instance type="html"><data><a></a></data></fx-instance></fx-model>
  <fx-group><fx-control ref="a"><label>A</label></fx-control></fx-group>
</fx-fore>
<script>
  addEventListener('beforeunload', e => e.preventDefault());
  window.onbeforeunload = () => 'stay';
</script>
</body></html>`;

  // a test cannot see the browser's prompt (it needs a real user), so ask the page the question it would be asked
  const asks = () => {
    const win: any = frameDoc().defaultView;
    const e = new win.Event('beforeunload', { cancelable: true });
    win.dispatchEvent(e);
    return e.defaultPrevented;
  };

  beforeEach(() => {
    open();
    openContents(PAGE);
  });

  it('is not allowed to while it is edited', () => {
    cy.then(() => expect(asks()).to.be.false);
    source().then(doc => {
      expect(doc.querySelector('fx-fore')!.hasAttribute('show-confirmation')).to.be.true;
      expect(doc.documentElement.outerHTML).to.not.contain('stopImmediatePropagation');
    });
  });

  it('nor in preview, which is rebuilt as well', () => {
    afterRender(() => cy.get('#edit').uncheck());
    cy.then(() => expect(asks()).to.be.false);
  });
});
