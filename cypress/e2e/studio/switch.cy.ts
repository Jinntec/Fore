import {
  EMPTY_PAGE,
  add,
  afterRender,
  apply,
  dragTile,
  fill,
  open,
  openContents,
  qa,
  select,
  source,
  undo,
} from '../../support/studio';

/** select the switch itself, by its padding below the last case, and open its dialog */
const editSwitch = () => {
  select('fx-switch', 0.5, 0.995);
  cy.get('#editprops').click();
};

const shape = () =>
  source().then(doc => {
    const sw = doc.querySelector('fx-switch')!;
    const cases = [...sw.querySelectorAll(':scope > fx-case')];
    const buttons = [...sw.querySelectorAll(':scope > fx-trigger fx-toggle')].map(t => t.getAttribute('case'));
    return { cases: cases.map(c => c.id), buttons, sw };
  });

describe('studio: editing a switch that is already there', () => {
  beforeEach(() => {
    open(EMPTY_PAGE);
    add('switch', {});
  });

  it('opens the dialog of a switch, with what it has', () => {
    editSwitch();
    cy.get('#propsForm h3').should('have.text', 'Edit switch');
    cy.get('#propsForm .tagline').should('have.text', '<fx-switch>');
    cy.get('#propsForm [name="cases"]').should('have.value', '2');
    cy.get('#propsForm [name="buttons"]').should('be.checked');
    cy.get('#cancelProps').click();
  });

  it('adds cases, each with a button, after the ones it has', () => {
    shape().then(before => {
      editSwitch();
      fill({ cases: '4' });
      apply();
      shape().then(after => {
        expect(after.cases.length).to.equal(4);
        expect(after.cases.slice(0, 2), 'the first two stay').to.deep.equal(before.cases);
        expect(after.buttons.sort(), 'a button for each').to.deep.equal([...after.cases].sort());
        expect(new Set(after.cases).size, 'distinct ids').to.equal(4);
      });
    });
  });

  it('takes cases off the end, with their buttons', () => {
    shape().then(before => {
      editSwitch();
      fill({ cases: '1' });
      apply();
      shape().then(after => {
        expect(after.cases).to.deep.equal([before.cases[0]]);
        expect(after.buttons).to.deep.equal([before.cases[0]]);
      });
    });
  });

  it('does not take off a case that has content, and says which', () => {
    dragTile('text', 'fx-switch > fx-case:nth-of-type(2) h3', 0.5, 0.9);
    fill({ label: 'Name' });
    apply();
    editSwitch();
    fill({ cases: '1' });
    cy.get('#propsForm [data-err="cases"]').should('contain.text', 'Case 2 has content');
    cy.get('#applyProps').should('be.disabled');
    fill({ cases: '2' });
    cy.get('#propsForm [data-err="cases"]').should('have.text', '');
    cy.get('#applyProps').should('be.enabled');
    cy.get('#cancelProps').click();
  });

  it('takes buttons away and brings them back for every case', () => {
    editSwitch();
    fill({ buttons: false });
    apply();
    shape().then(s => expect(s.buttons).to.deep.equal([]));
    editSwitch();
    cy.get('#propsForm [name="buttons"]').should('not.be.checked');
    fill({ buttons: true, cases: '3' });
    apply();
    shape().then(s => {
      expect(s.cases.length).to.equal(3);
      expect(s.buttons.sort()).to.deep.equal([...s.cases].sort());
    });
  });

  it('keeps buttons that do more than switch', () => {
    openContents(
      '<!doctype html><html><head><meta charset="utf-8"></head><body><fx-fore><fx-switch>' +
        '<fx-trigger><button>One</button><fx-toggle case="a"></fx-toggle></fx-trigger>' +
        '<fx-trigger><button>Two</button><fx-toggle case="b"></fx-toggle><fx-message>Hello</fx-message></fx-trigger>' +
        '<fx-case id="a"><h3>A</h3></fx-case><fx-case id="b"><h3>B</h3></fx-case></fx-switch></fx-fore></body></html>',
      'switch.html',
    );
    editSwitch();
    cy.get('#propsForm [name="buttons"]').should('be.checked'); // the first one is a plain switch button
    fill({ buttons: false });
    apply();
    source().then(doc => {
      const left = [...doc.querySelectorAll('fx-switch > fx-trigger')];
      expect(left.length, 'only the plain one goes').to.equal(1);
      expect(left[0].querySelector('button')!.textContent).to.equal('Two');
      expect(left[0].querySelector('fx-message')).to.not.equal(null);
    });
  });

  it('is one step in the history', () => {
    shape().then(before => {
      editSwitch();
      fill({ cases: '3' });
      apply();
      undo();
      shape().then(after => {
        expect(after.cases).to.deep.equal(before.cases);
        expect(after.buttons).to.deep.equal(before.buttons);
      });
    });
  });

  it('cancel changes nothing', () => {
    shape().then(before => {
      editSwitch();
      fill({ cases: '5', buttons: false });
      cy.get('#cancelProps').click();
      shape().then(after => {
        expect(after.cases).to.deep.equal(before.cases);
        expect(after.buttons).to.deep.equal(before.buttons);
      });
    });
  });

  it('takes the button along when a case is deleted', () => {
    shape().then(before => {
      select('fx-switch > fx-case:nth-of-type(2)', 0.97, 0.9);
      afterRender(() => cy.get('#del').click());
      shape().then(after => {
        expect(after.cases).to.deep.equal([before.cases[0]]);
        expect(after.buttons).to.deep.equal([before.cases[0]]);
      });
    });
  });

  it('still switches in preview after it was changed', () => {
    editSwitch();
    fill({ cases: '3' });
    apply();
    afterRender(() => cy.get('#edit').uncheck());
    cy.then(() => cy.wrap(qa('fx-switch > fx-trigger button')[2]).click());
    cy.wrap(null).should(() => {
      const cases = qa('fx-switch > fx-case');
      expect(cases.length).to.equal(3);
      expect(getComputedStyle(cases[2]).display, 'third case').to.not.equal('none');
      expect(getComputedStyle(cases[0]).display, 'first case').to.equal('none');
    });
  });

  it('keeps what is in the other cases when a case is added', () => {
    dragTile('text', 'fx-switch > fx-case:nth-of-type(1) h3', 0.5, 0.9);
    fill({ label: 'Name' });
    apply();
    editSwitch();
    fill({ cases: '3' });
    apply();
    source().then(doc => {
      expect(doc.querySelector('fx-switch > fx-case:nth-of-type(1) fx-control[ref="name"]')).to.not.equal(null);
      expect(doc.querySelectorAll('fx-switch > fx-case').length).to.equal(3);
    });
  });

  it('labels the buttons of new cases with their heading', () => {
    editSwitch();
    fill({ cases: '3' });
    apply();
    cy.then(() => expect(qa('fx-switch > fx-trigger button').map(b => b.textContent)).to.deep.equal(['Page 1', 'Page 2', 'Page 3']));
  });
});
