import { frameDoc, ready, source, STUDIO } from '../../support/studio';

const openExample = (page: string) => {
  cy.visit(`${STUDIO}?open=../${page}&snippet=1`);
  ready();
};
const scripts = () =>
  source().then(doc => [...doc.querySelectorAll('script')].map(s => s.getAttribute('src') ?? s.textContent));

describe('studio: an example keeps the scripts of its page', () => {
  it('saves them, so the example runs on its own', () => {
    openExample('switch.html');
    scripts().should('deep.equal', ['./demo.js']);
    source().then(doc => {
      expect(doc.body.lastElementChild!.localName, 'after the form').to.equal('script');
    });
  });

  it('shows the widgets those scripts bring', () => {
    openExample('switch.html');
    cy.wrap(null).should(() => {
      const win = frameDoc().defaultView as any;
      expect(win.customElements.get('paper-button'), 'paper-button').to.not.be.undefined;
    });
  });

  it('keeps inline scripts as they are written, not as the dev server serves them', () => {
    openExample('fx-json-items.html');
    scripts().should(list => {
      expect(list.join(), 'the inline import').to.contain("import './demo.js'");
      expect(list.join()).to.not.contain('html-proxy');
    });
  });

  it('does the same for a page with a form of its own', () => {
    cy.visit(`${STUDIO}?open=../kanban.html`);
    ready();
    source().then(doc => {
      expect(doc.documentElement.outerHTML).to.not.contain('html-proxy');
      expect(doc.documentElement.outerHTML).to.not.contain('@vite');
    });
  });

  it('leaves out a script that is about the documentation page itself', () => {
    openExample('switch-tabs.html');
    scripts().should('deep.equal', ['./demo.js']);
  });
});
