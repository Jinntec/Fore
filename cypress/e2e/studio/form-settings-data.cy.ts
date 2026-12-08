import { afterRender, apply, fill, open, openContents, qa, ready, source, STUDIO, undo } from '../../support/studio';

const FILE = new URL('/demo/studio/samples/contact-data.xml', Cypress.config('baseUrl')!).href;
const gear = () => cy.get('#gear');
const tab = (name: string) => cy.get(`#propsForm [data-tab="${name}"]`).click();
const addRow = (kind: string) => cy.get(`#propsForm [data-add="${kind}"]`).click();
const instances = () => source().then(doc => [...doc.querySelectorAll('fx-model > fx-instance')]);
const subs = () => source().then(doc => [...doc.querySelectorAll('fx-model > fx-submission')]);
const attrs = (e: Element) =>
  Object.fromEntries([...e.attributes].filter(a => a.name !== 'data-fs').map(a => [a.name, a.value]));

describe('studio: instances and submissions in the settings of the form', () => {
  beforeEach(() => {
    open();
    gear().click();
  });

  describe('tabs', () => {
    it('are named after the elements, with a count', () => {
      cy.get('#propsForm .tabs button').then($b => {
        expect([...$b].map(b => b.textContent!.replace(/\s+/g, ' ').trim())).to.deep.equal([
          'fx-fore',
          'fx-instance 1',
          'fx-bind',
          'fx-submission',
        ]);
      });
    });

    it('show one section at a time', () => {
      cy.get('#propsForm [name="init-on"]').should('be.visible');
      tab('fx-instance');
      cy.get('#propsForm [name="init-on"]').should('not.be.visible');
      cy.get('#propsForm [name="i0-id"]').should('be.visible');
      tab('fx-submission');
      cy.get('#propsForm [data-add="submission"]').should('be.visible');
      cy.get('#cancelProps').click();
    });
  });

  describe('instances', () => {
    it('has an address on a new page, so a file is found by its relative name', () => {
      tab('fx-instance');
      cy.get('#propsForm [data-card="instance:0"]').should('not.contain.text', 'no address yet');
      addRow('instance');
      fill({ 'i1-id': 'other', 'i1-type': 'xml', 'i1-src': '../samples/contact-data.xml' });
      apply();
      ready(2);
      instances().then(list => expect(list[1].getAttribute('src')).to.equal('../samples/contact-data.xml'));
    });

    it('shows the instance the page has, which cannot be removed', () => {
      tab('fx-instance');
      cy.get('#propsForm [name="i0-type"]').should('have.value', 'html');
      cy.get('#propsForm [data-rm="instance:0"]').should('be.disabled');
      cy.get('#cancelProps').click();
    });

    it('adds an inline instance with an id', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'other' });
      apply();
      instances().then(list => {
        expect(list.length).to.equal(2);
        expect(attrs(list[1])).to.deep.equal({ id: 'other', type: 'html' });
        expect(list[1].querySelector('data')).to.not.equal(null);
        expect(attrs(list[0])).to.deep.equal({ type: 'html' });
      });
    });

    it('adds a json instance with an empty object', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'config', 'i1-type': 'json' });
      apply();
      instances().then(list => expect(list[1].textContent!.trim()).to.equal('{}'));
    });

    it('adds an instance that is loaded from a file, without content', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'countries', 'i1-type': 'xml', 'i1-src': FILE });
      apply();
      instances().then(list => {
        expect(attrs(list[1])).to.deep.equal({ id: 'countries', type: 'xml', src: FILE });
        expect(list[1].children.length).to.equal(0);
      });
    });

    it('wants an id, a plain one, and one that is not taken', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': '' });
      cy.get('#applyProps').should('be.disabled');
      cy.get('#propsForm [data-err="i1-id"]').should('contain.text', 'needs an id');
      fill({ 'i1-id': 'a b' });
      cy.get('#propsForm [data-err="i1-id"]').should('contain.text', 'plain name');
      fill({ 'i1-id': 'default' });
      cy.get('#propsForm [data-err="i1-id"]').should('contain.text', 'already used');
      fill({ 'i1-id': 'other' });
      cy.get('#applyProps').should('be.enabled');
      cy.get('#cancelProps').click();
    });

    it('does not take inline xml, which the browser would turn into html', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'x', 'i1-type': 'xml' });
      cy.get('#propsForm [data-err="i1-src"]').should('contain.text', 'file');
      cy.get('#applyProps').should('be.disabled');
      fill({ 'i1-src': 'x.xml' });
      cy.get('#applyProps').should('be.enabled');
      cy.get('#cancelProps').click();
    });

    it('removes an instance that nothing uses', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'other' });
      apply();
      gear().click();
      tab('fx-instance');
      cy.get('#propsForm [data-rm="instance:1"]').click();
      cy.get('#propsForm [data-count="instance"]').should('have.text', '1');
      apply();
      instances().then(list => expect(list.length).to.equal(1));
    });

    it('changes the id of an instance', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'other' });
      apply();
      gear().click();
      tab('fx-instance');
      fill({ 'i1-id': 'second' });
      apply();
      instances().then(list => expect(attrs(list[1])).to.include({ id: 'second', type: 'html' }));
    });

    it('sets and clears the src of an instance', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'countries', 'i1-type': 'xml', 'i1-src': FILE });
      apply();
      gear().click();
      tab('fx-instance');
      fill({ 'i1-src': `${FILE}?again` });
      apply();
      instances().then(list => expect(list[1].getAttribute('src')).to.equal(`${FILE}?again`));
    });

    it('is one step in the history, and cancel changes nothing', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'other' });
      cy.get('#cancelProps').click();
      instances().then(list => expect(list.length).to.equal(1));
      gear().click();
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'other' });
      apply();
      undo();
      instances().then(list => expect(list.length).to.equal(1));
    });
  });

  describe('submissions', () => {
    const addSave = (extra: Record<string, string | boolean> = {}) => {
      tab('fx-submission');
      addRow('submission');
      fill({ 's0-id': 'save', 's0-url': '/api/save', ...extra });
    };

    it('adds a submission with a button that sends it', () => {
      addSave();
      apply();
      subs().then(list => {
        expect(list.length).to.equal(1);
        expect(attrs(list[0])).to.deep.equal({ id: 'save', url: '/api/save', method: 'post', replace: 'all' });
      });
      source().then(doc => {
        const send = doc.querySelector('fx-fore fx-trigger fx-send[submission="save"]');
        expect(send, 'fx-send').to.not.equal(null);
        expect(send!.parentElement!.querySelector('button')!.textContent).to.equal('Send');
        expect(doc.querySelector('fx-fore > fx-trigger'), 'not loose in the form').to.equal(null);
      });
    });

    it('can leave the button out', () => {
      addSave({ 's0-send': false });
      apply();
      subs().then(list => expect(list.length).to.equal(1));
      source().then(doc => expect(doc.querySelector('fx-send')).to.equal(null));
    });

    it('writes method, ref and replace as chosen', () => {
      addSave({ 's0-method': 'put', 's0-ref': 'name', 's0-replace': 'none' });
      apply();
      subs().then(list =>
        expect(attrs(list[0])).to.deep.equal({ id: 'save', url: '/api/save', method: 'put', replace: 'none', ref: 'name' }),
      );
    });

    it('wants an id and a url', () => {
      tab('fx-submission');
      addRow('submission');
      cy.get('#applyProps').should('be.disabled'); // the url is still missing
      fill({ 's0-id': '' });
      cy.get('#propsForm [data-err="s0-id"]').should('contain.text', 'needs an id');
      fill({ 's0-id': 'save' });
      cy.get('#propsForm [data-err="s0-url"]').should('contain.text', 'Where');
      cy.get('#applyProps').should('be.disabled');
      fill({ 's0-url': '/x' });
      cy.get('#applyProps').should('be.enabled');
      cy.get('#cancelProps').click();
    });

    it('sends the answer to one of the instances', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'answer' });
      tab('fx-submission');
      addRow('submission');
      cy.get('#propsForm [name="s0-instance"] option').then($o => {
        expect([...$o].map(o => (o as HTMLOptionElement).value)).to.deep.equal(['', 'answer']);
      });
      fill({ 's0-id': 'save', 's0-url': '/x', 's0-replace': 'instance', 's0-instance': 'answer' });
      cy.get('#applyProps').should('be.enabled');
      apply();
      subs().then(list => expect(list[0].getAttribute('instance')).to.equal('answer'));
    });

    it('follows the id of an instance that is renamed in the same dialog', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'answer' });
      tab('fx-submission');
      addRow('submission');
      fill({ 's0-id': 'save', 's0-url': '/x', 's0-replace': 'instance', 's0-instance': 'answer' });
      tab('fx-instance');
      fill({ 'i1-id': 'reply' });
      tab('fx-submission');
      cy.get('#propsForm [name="s0-instance"]').should('have.value', 'reply');
      cy.get('#applyProps').should('be.enabled');
      apply();
      subs().then(list => expect(list[0].getAttribute('instance')).to.equal('reply'));
    });

    it('keeps an instance that a submission answers into', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'answer' });
      tab('fx-submission');
      addRow('submission');
      fill({ 's0-id': 'save', 's0-url': '/x', 's0-replace': 'instance', 's0-instance': 'answer' });
      apply();
      gear().click();
      tab('fx-instance');
      cy.get('#propsForm [data-rm="instance:1"]').should('be.disabled').and('have.attr', 'title').and('contain', 'Used in 1');
      cy.get('#cancelProps').click();
    });

    it('follows an instance that was renamed', () => {
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'answer' });
      tab('fx-submission');
      addRow('submission');
      fill({ 's0-id': 'save', 's0-url': '/x', 's0-replace': 'instance', 's0-instance': 'answer' });
      apply();
      gear().click();
      tab('fx-instance');
      fill({ 'i1-id': 'reply' });
      apply();
      subs().then(list => expect(list[0].getAttribute('instance')).to.equal('reply'));
    });

    it('removes the submission together with its button', () => {
      addSave();
      apply();
      gear().click();
      tab('fx-submission');
      cy.get('#propsForm [data-rm="submission:0"]').click();
      apply();
      subs().then(list => expect(list.length).to.equal(0));
      source().then(doc => {
        expect(doc.querySelector('fx-send')).to.equal(null);
        expect(doc.querySelector('fx-trigger'), 'the button goes with it').to.equal(null);
      });
    });

    it('renames the submission in its button', () => {
      addSave();
      apply();
      gear().click();
      tab('fx-submission');
      fill({ 's0-id': 'store' });
      apply();
      source().then(doc => {
        expect(doc.querySelector('fx-submission')!.getAttribute('id')).to.equal('store');
        expect(doc.querySelector('fx-send')!.getAttribute('submission')).to.equal('store');
      });
    });

    it('is one step in the history', () => {
      addSave();
      apply();
      undo();
      subs().then(list => expect(list.length).to.equal(0));
      source().then(doc => expect(doc.querySelector('fx-send')).to.equal(null));
    });
  });

  describe('the form itself, as before', () => {
    it('applies the attributes of the first tab together with the cards', () => {
      fill({ 'init-on': 'click' });
      tab('fx-instance');
      addRow('instance');
      fill({ 'i1-id': 'other' });
      apply();
      source().then(doc => expect(doc.querySelector('fx-fore')!.getAttribute('init-on')).to.equal('click'));
      instances().then(list => expect(list.length).to.equal(2));
    });
  });

  describe('messages of a submission', () => {
    const msgs = (sub: Element) =>
      [...sub.querySelectorAll(':scope > fx-message')].map(m => `${m.getAttribute('event')}: ${m.textContent}`);

    it('are two fields, named after the events', () => {
      tab('fx-submission');
      addRow('submission');
      cy.get('#propsForm [name="s0-done"]').should('have.value', '');
      cy.get('#propsForm [name="s0-error"]').should('have.value', '');
      cy.get('#propsForm [data-card="submission:0"]').should('contain.text', 'submit-done').and('contain.text', 'submit-error');
      cy.get('#cancelProps').click();
    });

    it('become fx-message elements inside the submission', () => {
      tab('fx-submission');
      addRow('submission');
      fill({ 's0-id': 'save', 's0-url': '/x', 's0-done': 'Saved', 's0-error': 'Could not save' });
      apply();
      subs().then(list => expect(msgs(list[0])).to.deep.equal(['submit-done: Saved', 'submit-error: Could not save']));
    });

    it('are not there when the fields stay empty', () => {
      tab('fx-submission');
      addRow('submission');
      fill({ 's0-id': 'save', 's0-url': '/x' });
      apply();
      subs().then(list => expect(list[0].querySelector('fx-message')).to.equal(null));
    });

    it('can be just one of the two', () => {
      tab('fx-submission');
      addRow('submission');
      fill({ 's0-id': 'save', 's0-url': '/x', 's0-error': 'Oops' });
      apply();
      subs().then(list => expect(msgs(list[0])).to.deep.equal(['submit-error: Oops']));
    });

    it('show up again, and change or go', () => {
      tab('fx-submission');
      addRow('submission');
      fill({ 's0-id': 'save', 's0-url': '/x', 's0-done': 'Saved', 's0-error': 'Oops' });
      apply();
      gear().click();
      tab('fx-submission');
      cy.get('#propsForm [name="s0-done"]').should('have.value', 'Saved');
      fill({ 's0-done': 'All good', 's0-error': '' });
      apply();
      subs().then(list => expect(msgs(list[0])).to.deep.equal(['submit-done: All good']));
    });

    it('are shown by the page: one when it worked, the other when it failed', () => {
      const send = (n: string, id: string, url: string) => {
        addRow('submission');
        fill({
          [`s${n}-id`]: id,
          [`s${n}-url`]: url,
          [`s${n}-method`]: 'get',
          [`s${n}-replace`]: 'none',
          [`s${n}-done`]: `${id} worked`,
          [`s${n}-error`]: `${id} failed`,
        });
      };
      tab('fx-submission');
      send('0', 'good', '/demo/studio/samples/contact-data.xml');
      send('1', 'bad', '/demo/studio/samples/no-such-file.xml');
      apply();
      afterRender(() => cy.get('#edit').uncheck());
      const toasts = () => qa('.toastify').map(t => t.textContent!.trim());
      cy.then(() => cy.wrap(qa('fx-trigger button')[0]).click());
      cy.wrap(null).should(() => expect(toasts()).to.include('good worked'));
      cy.then(() => cy.wrap(qa('fx-trigger button')[1]).click());
      cy.wrap(null).should(() => expect(toasts()).to.include('bad failed'));
    });

    it('are one step in the history with the rest of the submission', () => {
      tab('fx-submission');
      addRow('submission');
      fill({ 's0-id': 'save', 's0-url': '/x', 's0-done': 'Saved' });
      apply();
      undo();
      subs().then(list => expect(list.length).to.equal(0));
    });

    it('of an existing page are shown, and the actions around them stay', () => {
      cy.get('#cancelProps').click();
      cy.visit(`${STUDIO}?open=${encodeURIComponent('/demo/submission1.html')}&snippet=1`);
      ready();
      gear().click();
      tab('fx-submission');
      cy.get('#propsForm [name="s0-done"]').should('have.value', 'have submitted');
      cy.get('#propsForm [name="s0-error"]').should('have.value', 'Error occured');
      fill({ 's0-done': 'Sent' });
      apply();
      subs().then(list => {
        expect(msgs(list[0])).to.deep.equal(['submit-done: Sent', 'submit-error: Error occured']);
        expect(list[0].querySelector('fx-action[event="submit"] fx-setvalue'), 'the submit action stays').to.not.equal(null);
      });
    });

    it('with markup of their own are left alone', () => {
      cy.get('#cancelProps').click();
      openContents(
        '<!doctype html><html><head><meta charset="utf-8"></head><body><fx-fore><fx-model><fx-instance type="html"><data></data></fx-instance>' +
          '<fx-submission id="s" url="/x"><fx-message event="submit-done">Done <b>now</b></fx-message></fx-submission></fx-model>' +
          '<fx-group><h3>X</h3></fx-group></fx-fore></body></html>',
        'markup.html',
      );
      gear().click();
      tab('fx-submission');
      cy.get('#propsForm [name="s0-done"]').should('have.attr', 'readonly');
      fill({ 's0-error': 'Oops' });
      apply();
      subs().then(list => {
        expect(list[0].querySelector('fx-message[event="submit-done"] b'), 'its markup stays').to.not.equal(null);
        expect(msgs(list[0]).some(m => m === 'submit-error: Oops')).to.equal(true);
      });
    });
  });

  describe('a page chosen from disk', () => {
    it('says that without an address a file needs its full address', () => {
      cy.get('#cancelProps').click();
      openContents(
        '<!doctype html><html><head><meta charset="utf-8"></head><body><fx-fore><fx-model><fx-instance type="html"><data></data></fx-instance></fx-model><fx-group><h3>Disk</h3></fx-group></fx-fore></body></html>',
        'disk.html',
      );
      gear().click();
      tab('fx-instance');
      cy.get('#propsForm [data-card="instance:0"]').should('contain.text', 'no address yet');
      cy.get('#cancelProps').click();
    });
  });

  describe('pages that are written another way', () => {
    it('keeps method="POST" and what the page left unsaid', () => {
      cy.get('#cancelProps').click();
      cy.visit(`${STUDIO}?open=${encodeURIComponent('/demo/submission1.html')}&snippet=1`);
      ready();
      gear().click();
      tab('fx-submission');
      cy.get('#propsForm [name="s0-method"]').should('have.value', 'POST');
      cy.get('#propsForm [name="s0-instance"]').should('have.value', 'other');
      fill({ 's0-url': '#echo2' });
      apply();
      subs().then(list => {
        expect(list[0].getAttribute('method')).to.equal('POST');
        expect(list[0].getAttribute('url')).to.equal('#echo2');
        expect(list[0].getAttribute('instance')).to.equal('other');
        expect(list[0].getAttribute('replace')).to.equal('instance');
      });
    });

    it('does not write attributes the page never had', () => {
      cy.get('#cancelProps').click();
      cy.visit(`${STUDIO}?open=${encodeURIComponent('/demo/submission1.html')}&snippet=1`);
      ready();
      gear().click();
      fill({ strict: false });
      tab('fx-instance');
      fill({ 'i1-src': '' });
      apply();
      instances().then(list => expect(list[1].hasAttribute('src')).to.equal(false));
    });
  });
});
