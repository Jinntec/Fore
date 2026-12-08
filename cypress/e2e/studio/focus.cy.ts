import { afterRender, fill, frameDoc, open, openContents } from '../../support/studio';

/** like components that take focus when they are ready: editors for source or text, for instance */
const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Greedy</title></head>
<body>
<fx-fore>
  <fx-model><fx-instance type="html"><data><a></a></data></fx-instance></fx-model>
  <fx-group><fx-control ref="a"><label>A</label></fx-control></fx-group>
</fx-fore>
<input id="greedy" autofocus>
<script>
  setInterval(() => document.querySelector('#greedy').focus(), 20);
</script>
</body></html>`;

const focused = () => cy.document().its('activeElement.id');

describe('studio: a page that takes the focus', () => {
  beforeEach(() => {
    open();
    openContents(PAGE);
  });

  it('cannot take it from a dialog of the studio', () => {
    cy.get('#gear').click();
    cy.get('#propsForm [name="id"]').focus();
    cy.wait(300);
    cy.document().then(doc => expect(doc.activeElement!.getAttribute('name')).to.equal('id'));
    fill({ id: 'a-long-name-typed-slowly' });
    cy.get('#cancelProps').click();
  });

  it('can in preview, as it would without the studio', () => {
    afterRender(() => cy.get('#edit').uncheck());
    focused().should('equal', 'frame');
    cy.then(() => expect(frameDoc().activeElement!.id).to.equal('greedy'));
  });
});

describe('studio: text dragged within a field', () => {
  beforeEach(() => open());

  it('is not refused, when the drag is over the text itself', () => {
    cy.window().then((win: any) => {
      const box = win.document.createElement('div');
      box.contentEditable = 'true';
      box.textContent = 'some text';
      win.document.body.append(box);
      const e = new win.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: new win.DataTransfer() });
      box.firstChild.dispatchEvent(e);
      expect(e.defaultPrevented).to.be.false;
      box.remove();
    });
  });
});
