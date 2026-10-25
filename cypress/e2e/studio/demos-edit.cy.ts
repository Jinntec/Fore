import * as demos from '../../fixtures/studio-demo-examples.json';
import { add, qa, ready, source, STUDIO, undo } from '../../support/studio';

/**
 * A smoke run for editing: in every example of every curated demo, add a field and undo it again. The page must
 * take the edit (the field shows up, in the live page and in the saved source) and give it back (undo restores the
 * saved source exactly). A form that lives in another file is not edited here: the studio asks about that file.
 * Slow, like demos.cy.ts: npx cypress run --spec cypress/e2e/studio/demos-edit.cy.ts
 */
function smoke() {
  source().then(before => {
    const original = before.documentElement.outerHTML;
    add('text', { label: 'Smoke' });
    cy.then(() => {
      expect(
        qa('fx-control').some(c => c.querySelector('label')?.textContent === 'Smoke'),
        'the field in the live page',
      ).to.be.true;
    });
    source().then(doc => {
      expect(doc.documentElement.outerHTML, 'the field in the saved page').to.contain(
        '<label>Smoke</label>',
      );
    });
    undo();
    source().then(after => {
      expect(after.documentElement.outerHTML, 'undo restores the saved page').to.equal(original);
    });
  });
}

describe('studio: editing every example of the curated demos', () => {
  const examples = demos.examples as Record<string, number>;
  Object.entries(examples).forEach(([demo, count]) => {
    for (let n = 1; n <= Math.max(count, 1); n++) {
      it(count ? `${demo} · example ${n} of ${count}` : `${demo} (a form of its own)`, () => {
        const snippet = count ? `&snippet=${n}` : '';
        cy.visit(`${STUDIO}?open=${encodeURIComponent(`../${demo}`)}${snippet}`);
        ready();
        cy.get('#extDlg').then($dlg => {
          if ($dlg.is('[open]')) {
            expect($dlg.text(), 'a form in another file is not edited here').to.contain(
              'another file',
            );
          } else {
            smoke();
          }
        });
      });
    }
  });
});
