/// <reference types="cypress" />
/**
 * Helpers for the Fore Studio specs (cypress/e2e/studio).
 *
 * The studio shows the page being edited in an iframe that is re-created after every edit, so elements in it
 * must be looked up fresh each time. After an edit, `afterRender` waits until the frame has loaded again and
 * Fore inside it is ready. Native drag and drop cannot be driven by Cypress, so drags are synthetic
 * dragstart/dragover/drop events with a DataTransfer, like in drag-drop-interface.cy.ts.
 */

type StudioHooks = {
  loads(): number;
  source(): string;
  instance(): string | null;
  binds(): string[];
};

export const STUDIO = 'studio/index.html';
/** a page without the starting section, for specs that check structure from the page level */
export const EMPTY_PAGE = '?new=empty';

const hooks = (win: Window): StudioHooks => (win as any).__studio;

/** the document of the page being edited */
export const frameDoc = (): Document =>
  (Cypress.$('#frame')[0] as HTMLIFrameElement).contentDocument as Document;

/** an element of the page being edited */
export const q = <T extends HTMLElement = HTMLElement>(sel: string): T | null =>
  frameDoc().querySelector(sel) as T | null;
export const qa = <T extends HTMLElement = HTMLElement>(sel: string): T[] =>
  Array.from(frameDoc().querySelectorAll(sel)) as T[];

/** wait until the studio is up and Fore inside the page frame is ready */
export function ready(minLoads = 1) {
  // generous: the first page after a heavy spec can take a while to come up
  cy.window({ timeout: 15000 }).should(win => {
    expect(hooks(win)?.loads(), 'page frame loads').to.be.at.least(minLoads);
  });
  cy.get('#frame', { timeout: 15000 }).should($f => {
    const doc = ($f[0] as HTMLIFrameElement).contentDocument;
    expect(doc?.querySelector('fx-fore.fx-ready'), 'fore ready in the page frame').to.exist;
  });
}

/** run an action that edits the page and wait for the page frame to be rebuilt */
export function afterRender(action: () => void) {
  cy.window().then(win => {
    const before = hooks(win).loads();
    action();
    cy.window().should(w => {
      expect(hooks(w).loads(), 'page frame rebuilt').to.be.greaterThan(before);
    });
    ready();
  });
}

export function open(query = '') {
  cy.visit(`${STUDIO}${query}`);
  ready();
}

/** the saved form of the page, as a document */
export function source(): Cypress.Chainable<Document> {
  return cy.window().then(win => new DOMParser().parseFromString(hooks(win).source(), 'text/html'));
}

/** the data behind the page, whitespace-collapsed: <data> <name></name> </data> */
export function data(): Cypress.Chainable<string> {
  return cy.window().then(win => (hooks(win).instance() ?? '').replace(/\s+/g, ' ').trim());
}

export function binds(): Cypress.Chainable<string[]> {
  return cy.window().then(win => hooks(win).binds());
}

/* ---------- menu and dialog ---------- */

/** open the menu with whichever add button is showing, and pick a tile */
export function chooseTile(kind: string) {
  cy.get('#pop').then($pop => {
    if ($pop.is('[hidden]')) cy.get('#addbtn').click();
  });
  cy.get(`#pop .tile[data-kind="${kind}"]`).click();
}

/** fill in fields of the properties dialog; booleans toggle checkboxes, strings go into text fields or selects */
export function fill(values: Record<string, string | boolean>) {
  cy.get('#props').should('have.attr', 'open');
  Object.entries(values).forEach(([name, value]) => {
    const field = () => cy.get(`#propsForm [name="${name}"]`);
    if (typeof value === 'boolean') {
      field().then($f => (value ? cy.wrap($f).check() : cy.wrap($f).uncheck()));
    } else {
      field().then($f => {
        if ($f.is('select')) cy.wrap($f).select(value);
        else if (value === '') cy.wrap($f).clear();
        // fails here, not somewhere later, if keys go missing (as they did when the page took the focus)
        else cy.wrap($f).clear().type(value).should('have.value', value);
      });
    }
  });
}

export const apply = () => afterRender(() => cy.get('#applyProps').click());
export const cancel = () => afterRender(() => cy.get('#cancelProps').click());

/** pick a tile, fill in its dialog and apply it */
export function add(kind: string, values: Record<string, string | boolean> = {}) {
  chooseTile(kind);
  fill(values);
  apply();
}

/* ---------- working on the page ---------- */

function pointOf(el: HTMLElement, fx: number, fy: number) {
  const r = el.getBoundingClientRect();
  return { clientX: r.left + r.width * fx, clientY: r.top + r.height * fy };
}

/** click a point of an element in the page frame (fx, fy are fractions of its box) */
export function clickAt(sel: string, fx = 0.5, fy = 0.5) {
  cy.then(() => {
    const el = q(sel);
    expect(el, sel).to.exist;
    const w = frameDoc().defaultView as any;
    el!.dispatchEvent(
      new w.MouseEvent('click', { bubbles: true, cancelable: true, ...pointOf(el!, fx, fy) }),
    );
  });
}

/** select a whole element by clicking in its padding, away from its children */
/** nothing selected: the click on the form itself asks for its settings, which are not wanted here */
export function deselect() {
  clickAt('fx-fore', 0.5, 0.97);
  cy.get('#cancelProps').click();
  cy.get('#tools').should('have.class', 'root');
}

export function select(sel: string, fx = 0.97, fy = 0.9) {
  clickAt(sel, fx, fy);
  cy.get('#tools').should('be.visible');
}

function dropOn(sel: string, fx: number, fy: number) {
  const el = q(sel);
  expect(el, `drop target ${sel}`).to.exist;
  const w = frameDoc().defaultView as any;
  const init = {
    bubbles: true,
    cancelable: true,
    ...pointOf(el!, fx, fy),
    dataTransfer: new w.DataTransfer(),
  };
  el!.dispatchEvent(new w.DragEvent('dragover', init));
  el!.dispatchEvent(new w.DragEvent('drop', init));
}

/** what the drop indicator currently marks, as "tag(ref) <- css", or '' */
export function indicator(): Cypress.Chainable<string> {
  return cy.then(() => {
    const css = frameDoc().getElementById('fs-dyn')?.textContent ?? '';
    return [...css.matchAll(/\[data-fs="(n\d+)"\]\{([^}]*e04bff[^}]*)\}/g)]
      .map(m => {
        const el = q(`[data-fs="${m[1]}"]`)!;
        return `${el.localName}${el.getAttribute('ref') ? `(${el.getAttribute('ref')})` : ''} <- ${m[2].split(';')[0]}`;
      })
      .join(' ; ');
  });
}

/** drag a menu tile onto a point of an element in the page frame (opens the dialog of the new thing) */
export function dragTile(kind: string, sel: string, fx = 0.5, fy = 0.5) {
  cy.window().then(win => {
    const tile = win.document.querySelector(`#pop .tile[data-kind="${kind}"]`) as HTMLElement;
    const w = win as any;
    tile.dispatchEvent(
      new w.DragEvent('dragstart', { bubbles: true, dataTransfer: new w.DataTransfer() }),
    );
    dropOn(sel, fx, fy);
    tile.dispatchEvent(new w.DragEvent('dragend', { bubbles: true }));
  });
  cy.get('#props').should('have.attr', 'open');
}

/** hover a menu tile over a point of an element in the page frame: returns what the drop indicator shows, then ends the drag without dropping */
export function hoverTile(
  kind: string,
  sel: string,
  fx = 0.5,
  fy = 0.5,
): Cypress.Chainable<string> {
  return cy.window().then(win => {
    const w = win as any;
    const tile = win.document.querySelector(`#pop .tile[data-kind="${kind}"]`) as HTMLElement;
    tile.dispatchEvent(
      new w.DragEvent('dragstart', { bubbles: true, dataTransfer: new w.DataTransfer() }),
    );
    const el = q(sel)!;
    const fw = frameDoc().defaultView as any;
    el.dispatchEvent(
      new fw.DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        ...pointOf(el, fx, fy),
        dataTransfer: new fw.DataTransfer(),
      }),
    );
    return indicator().then(text => {
      tile.dispatchEvent(new w.DragEvent('dragend', { bubbles: true }));
      return text;
    });
  });
}

/** drag the selected element (by its grip) onto a point of another element; waits for the page to be rebuilt */
export function dragSelected(sel: string, fx = 0.5, fy = 0.5) {
  afterRender(() => {
    cy.window().then(win => {
      const w = win as any;
      const grip = win.document.getElementById('grip') as HTMLElement;
      grip.dispatchEvent(
        new w.DragEvent('dragstart', { bubbles: true, dataTransfer: new w.DataTransfer() }),
      );
      dropOn(sel, fx, fy);
      grip.dispatchEvent(new w.DragEvent('dragend', { bubbles: true }));
    });
  });
}

/** like dragSelected, but only hovers: returns what the drop indicator shows, then ends the drag without dropping */
export function hoverSelected(sel: string, fx = 0.5, fy = 0.5): Cypress.Chainable<string> {
  return cy.window().then(win => {
    const w = win as any;
    const grip = win.document.getElementById('grip') as HTMLElement;
    grip.dispatchEvent(
      new w.DragEvent('dragstart', { bubbles: true, dataTransfer: new w.DataTransfer() }),
    );
    const el = q(sel)!;
    const fw = frameDoc().defaultView as any;
    el.dispatchEvent(
      new fw.DragEvent('dragover', {
        bubbles: true,
        cancelable: true,
        ...pointOf(el, fx, fy),
        dataTransfer: new fw.DataTransfer(),
      }),
    );
    return indicator().then(text => {
      grip.dispatchEvent(new w.DragEvent('dragend', { bubbles: true }));
      return text;
    });
  });
}

export const undo = () => afterRender(() => cy.get('#undo').click());
export const redo = () => afterRender(() => cy.get('#redo').click());

/** the controls of the page frame as their refs, in document order */
export const refs = (sel = 'fx-control') => qa(sel).map(c => c.getAttribute('ref'));

/** a compact description of the page frame's structure, for assertions */
export function outline(): string {
  const describe = (n: Element): string => {
    if (n.localName === 'fx-control') return n.getAttribute('ref') ?? 'control';
    if (n.localName === 'fx-trigger') return `btn:${n.textContent?.trim()}`;
    if (/^h\d$/.test(n.localName)) return `h:${n.textContent}`;
    if (n.localName === 'fx-repeat') {
      const rows = Array.from(n.querySelectorAll(':scope > fx-repeatitem'));
      return `repeat(${n.getAttribute('ref')})<${rows.map(r => Array.from(r.children).map(describe).join(',')).join(' / ')}>`;
    }
    if (n.localName === 'fx-group') {
      const kids = Array.from(n.children).filter(c => c.hasAttribute('data-fs'));
      return `${n.className.split(' ')[0] || 'group'}[${kids.map(describe).join(',')}]`;
    }
    return n.localName;
  };
  return Array.from(frameDoc().querySelector('fx-fore')!.children)
    .filter(c => c.localName !== 'fx-model')
    .map(describe)
    .join(' | ');
}

/**
 * open a file's contents in the studio as if the user had picked it from disk; waits for the page frame to be
 * rebuilt, and for Fore in it to be ready unless the page cannot be (it has no location to load relative data from)
 */
export function openContents(contents: string, fileName = 'page.html', waitForReady = true) {
  cy.window().then(win => {
    const loads = hooks(win).loads();
    cy.get('#file').selectFile(
      { contents: Cypress.Buffer.from(contents), fileName, mimeType: 'text/html' },
      { force: true },
    );
    cy.window().should(w => {
      expect(hooks(w).loads(), 'page frame rebuilt').to.be.greaterThan(loads);
    });
    if (waitForReady) ready();
  });
}

/** the studio's number of examples found in the opened documentation page, 0 for an ordinary page */
export const snippetCount = () =>
  cy.window().then(win => (win as any).__studio.snippets() as number);

/** the files an opened page pulls in through fx-include, with the text each would be saved as and whether it changed */
export type Part = { src: string; name: string; text: string; changed: boolean };
export const parts = () => cy.window().then(win => (win as any).__studio.parts() as Part[]);
