import * as openDemos from '../../fixtures/studio-demos.json';
import * as demos from '../../fixtures/studio-demo-examples.json';
import { openContents, q, ready, snippetCount, source, STUDIO } from '../../support/studio';

/**
 * The demos linked from doc/demos.html (cypress/fixtures/studio-demos.json), opened in the studio the way a
 * user would: by URL. Most of them are documentation pages with several examples, and every example is opened
 * (cypress/fixtures/studio-demo-examples.json holds how many each page has). A slow spec, one page load per
 * example; run it on its own: npx cypress run --spec cypress/e2e/studio/demos.cy.ts
 */
describe('studio: every example of the curated demos opens', () => {
  const examples = demos.examples as Record<string, number>;
  Object.entries(examples).forEach(([demo, count]) => {
    for (let n = 1; n <= Math.max(count, 1); n++) {
      it(count ? `${demo} · example ${n} of ${count}` : `${demo} (a form of its own)`, () => {
        const snippet = count ? `&snippet=${n}` : '';
        cy.visit(`${STUDIO}?open=${encodeURIComponent(`../${demo}`)}${snippet}`);
        ready();
        cy.get('#extDlg').then($dlg => {
          if ($dlg.is('[open]')) {
            // the form lives in another file: the studio asks whether to open that
            expect($dlg.text(), 'asks about the other file').to.contain('another file');
            return;
          }
          cy.get('#name').should('not.have.text', 'untitled.html');
          // ready is not enough: a page can run and still show nothing
          cy.wrap(null).should(() => {
            const fore = q('fx-fore')!; // it may have no box of its own (display: contents)
            const seen = [fore, ...fore.querySelectorAll('*')].some(e => e.getBoundingClientRect().height > 0);
            expect(seen, 'the form can be seen').to.be.true;
          });
          snippetCount().should('equal', count);
          source().then(doc => {
            expect(doc.querySelectorAll('fx-fore').length, 'a form').to.be.greaterThan(0);
            expect(doc.documentElement.outerHTML, 'no studio ids in the saved page').to.not.contain(
              'data-fs',
            );
          });
        });
      });
    }
  });

  it('lists why the others do not open', () => {
    expect(Object.keys(openDemos.known)).to.have.length.greaterThan(0);
    Object.entries(openDemos.known).forEach(([file, reason]) => {
      expect(reason, file).to.be.a('string').and.not.be.empty;
    });
  });

  it('knows every curated demo that is meant to open', () => {
    expect(Object.keys(examples).sort()).to.deep.equal([...openDemos.open].sort());
  });
});

/** every example must come back unchanged after saving it and opening the saved page again */
describe('studio: every example of the curated demos survives saving', () => {
  const examples = demos.examples as Record<string, number>;
  Object.entries(examples).forEach(([demo, count]) => {
    for (let n = 1; n <= Math.max(count, 1); n++) {
      it(count ? `${demo} · example ${n} of ${count}` : `${demo} (a form of its own)`, () => {
        const snippet = count ? `&snippet=${n}` : '';
        cy.visit(`${STUDIO}?open=${encodeURIComponent(`../${demo}`)}${snippet}`);
        ready();
        // a form that lives in another file is not opened here: nothing to save
        cy.get('#extDlg').then($dlg => {
          if ($dlg.is('[open]')) return;
          roundTrip();
        });
      });
    }
  });
});

function roundTrip() {
  source().then(first => {
    cy.window().then(win => {
      const saved = (win as any).__studio.source() as string;
      openContents(saved, 'saved.html', false); // no location: relative data of a demo cannot load
      source().then(second => {
        expect(second.querySelector('fx-fore')!.innerHTML).to.equal(
          first.querySelector('fx-fore')!.innerHTML,
        );
      });
    });
  });
}
