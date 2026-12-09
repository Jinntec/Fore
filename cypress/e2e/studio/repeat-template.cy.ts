import { clickAt, open, openContents, q, qa } from '../../support/studio';

const page = (items: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Rows</title></head>
<body>
<fx-fore>
  <fx-model><fx-instance type="html"><data><items>${items}</items></data></fx-instance></fx-model>
  <fx-group><h3>List</h3>
    <fx-repeat ref="items/item"><template>
      <fx-control ref="doc" as="node"><label>Doc</label><input class="widget" type="text"></fx-control>
      <fx-control ref="name"><label>Name</label><input class="widget" type="text"></fx-control>
      <fx-trigger><button>Remove</button><fx-delete ref="."></fx-delete></fx-trigger>
    </template></fx-repeat>
  </fx-group>
</fx-fore>
</body></html>`;

const shown = (e: Element | null) => !!e && e.getClientRects().length > 0;

describe('studio: a repeat shows its template', () => {
  beforeEach(() => open());

  it('once, however many rows the data has', () => {
    openContents(page('<item><name>a</name></item><item><name>b</name></item><item><name>c</name></item>'));
    cy.wrap(null).should(() => {
      expect(qa('fx-repeat > fx-repeatitem').length).to.equal(3);
      expect(qa('fx-repeat > fx-repeatitem').filter(shown).length, 'rows in view').to.equal(1);
      expect(qa('fx-repeat fx-control').filter(shown).length, 'fields in view').to.equal(1);
    });
  });

  it('also when the data has no rows, and the template can be selected', () => {
    openContents(page(''));
    cy.wrap(null).should(() => {
      expect(qa('fx-repeat > fx-repeatitem').length).to.equal(0);
      expect(shown(q('fx-repeat .fs-template fx-control'))).to.equal(true);
    });
    clickAt('fx-repeat .fs-template fx-control');
    cy.get('#tools').should('be.visible');
    cy.get('#editprops').click();
    cy.get('#propsForm [name="name"]').should('have.value', 'doc');
    cy.get('#cancelProps').click();
  });

  it('does not bind the copy: its controls would be evaluated against the wrong node', () => {
    openContents(page('<item><doc><a/></doc><name>x</name></item>'));
    cy.wrap(null).should(() => {
      expect(qa('fx-repeat .fs-template').length).to.equal(1);
      expect(qa('fx-repeat .fs-template [ref], fx-repeat .fs-template [as]').length, 'bound elements in the copy').to.equal(0);
      expect(qa('fx-repeat .fs-template fx-control').length).to.equal(2);
    });
  });

  it('keeps the page as it is: no copy of the template gets saved', () => {
    openContents(page(''));
    cy.window().then(win => {
      const src = (win as any).__studio.source() as string;
      expect(src).to.not.contain('fs-template');
      expect(src.match(/<fx-control/g)!.length).to.equal(2);
    });
  });
});
