/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, oneEvent } from '@open-wc/testing';
import sinon from 'sinon';

import '../index.js';
import { Fore } from '../src/fore.js';

const response = (body, contentType, status = 200) =>
  new Response(body, { status, headers: contentType ? { 'content-type': contentType } : {} });

describe('Fore utilities', () => {
  afterEach(() => sinon.restore());

  describe('loadHtml', () => {
    let host;
    let errors;

    beforeEach(() => {
      host = fixtureSync(html`<div></div>`);
      errors = [];
      host.addEventListener('error', e => {
        // an 'error' event reaching window would fail the mocha run
        e.stopPropagation();
        errors.push(e.detail.message);
      });
    });

    it('returns the markup of a text/html response', async () => {
      sinon.stub(window, 'fetch').resolves(response('<p>x</p>', 'text/html; charset=utf-8'));
      expect(await Fore.loadHtml('some.html', host)).to.equal('<p>x</p>');
    });

    it('does not fetch cross-origin urls', async () => {
      const fetch = sinon.stub(window, 'fetch');
      expect(await Fore.loadHtml('https://example.invalid/x.html', host)).to.be.undefined;
      expect(fetch.called).to.be.false;
      expect(errors[0]).to.contain('cross-origin');
    });

    it('refuses a response redirected to another origin', async () => {
      const redirected = response('<p/>', 'text/html');
      Object.defineProperty(redirected, 'url', { value: 'https://example.invalid/x.html' });
      sinon.stub(window, 'fetch').resolves(redirected);
      expect(await Fore.loadHtml('some.html', host)).to.be.undefined;
    });

    it('reports a failing fetch', async () => {
      sinon.stub(window, 'fetch').rejects(new Error('offline'));
      sinon.stub(Fore, 'dispatch');
      expect(await Fore.loadHtml('some.html', host)).to.be.undefined;
      expect(Fore.dispatch.firstCall.args[2].message).to.contain("couldn't be loaded");
    });
  });

  describe('loadForeFromSrc', () => {
    const markup = '<html><body><fx-fore class="loaded"><p>in</p></fx-fore></body></html>';

    it('replaces the host with the selected element, copying attributes but src', async () => {
      const wrapper = fixtureSync(html`<div><span id="host" src="x.html" data-a="1"></span></div>`);
      sinon.stub(window, 'fetch').resolves(response(markup, 'text/html'));
      const loaded = await Fore.loadForeFromSrc(wrapper.firstElementChild, 'x.html', 'fx-fore');
      expect(wrapper.firstElementChild).to.equal(loaded);
      expect(loaded.getAttribute('from-src')).to.equal('x.html');
      expect(loaded.getAttribute('data-a')).to.equal('1');
      expect(loaded.id).to.equal('host');
      expect(loaded.hasAttribute('src')).to.be.false;
    });

    it('keeps the host if the selector matches nothing', async () => {
      const wrapper = fixtureSync(html`<div><span></span></div>`);
      sinon.stub(window, 'fetch').resolves(response(markup, 'text/html'));
      await Fore.loadForeFromSrc(wrapper.firstElementChild, 'x.html', 'fx-nothing');
      expect(wrapper.firstElementChild.localName).to.equal('span');
    });

    it('returns null without src', async () => {
      expect(await Fore.loadForeFromSrc(document.createElement('div'), '', 'fx-fore')).to.be.null;
    });
  });

  describe('handleResponse', () => {
    it('parses html', async () => {
      const doc = await Fore.handleResponse(response('<p>h</p>', 'text/html'));
      expect(doc.querySelector('p').textContent).to.equal('h');
    });

    ['text/plain', 'text/markdown'].forEach(type => {
      it(`returns ${type} as string`, async () => {
        expect(await Fore.handleResponse(response('# t', type))).to.equal('# t');
      });
    });

    it('parses json', async () => {
      const result = await Fore.handleResponse(response('{"a":1}', 'application/json'));
      expect(result).to.deep.equal({ a: 1 });
    });

    it('parses xml', async () => {
      const doc = await Fore.handleResponse(response('<a><b/></a>', 'application/xml'));
      expect(doc.documentElement.nodeName).to.equal('a');
    });

    it('returns "done" for other content types', async () => {
      expect(await Fore.handleResponse(response('x', 'image/png'))).to.equal('done');
    });

    it('alerts and throws on an error status', async () => {
      const alert = sinon.stub(window, 'alert');
      let error;
      await Fore.handleResponse(response('', 'text/plain', 404)).catch(e => {
        error = e;
      });
      expect(error.message).to.contain('404');
      expect(alert.calledOnce).to.be.true;
    });
  });

  it('determines the content type of an instance', () => {
    expect(Fore.getContentType({ type: 'xml' }, 'application/x-www-form-urlencoded')).to.equal(
      'application/x-www-form-urlencoded; charset=UTF-8',
    );
    expect(Fore.getContentType({ type: 'xml' })).to.equal('application/xml; charset=UTF-8');
    expect(Fore.getContentType({ type: 'json' })).to.equal('application/json');
    expect(Fore.getContentType({ type: 'other' })).to.be.null;
  });

  it('strips the braces of an expression', () => {
    expect(Fore.getExpression('{a/b}')).to.equal('a/b');
    expect(Fore.getExpression('a/b')).to.equal('a/b');
  });

  it('evaluates placeholders mixed with static text', async () => {
    const el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data><name>bar</name></data>
          </fx-instance>
        </fx-model>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
    const context = el.getModel().getDefaultContext();
    const evaluate = input => Fore.evaluateTemplateString(input, context, el);
    expect(evaluate('foo {name}!')).to.equal('foo bar!');
    expect(evaluate('{name}-{name}')).to.equal('bar-bar');
    expect(evaluate('keep {}')).to.equal('keep {}');
    expect(evaluate(null)).to.equal('');
  });

  it('keeps an expression that cannot be evaluated and reports it', async () => {
    const el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data><name>bar</name></data>
          </fx-instance>
        </fx-model>
        <p></p>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
    const errors = [];
    // fx-fore swallows 'error' events reaching it, so listen on a child
    const scope = el.querySelector('p');
    scope.addEventListener('error', e => {
      e.stopPropagation();
      errors.push(e.detail.expr);
    });
    const context = el.getModel().getDefaultContext();
    expect(Fore.evaluateTemplateString('bad {(} good {name}', context, scope)).to.equal(
      'bad {(} good bar',
    );
    expect(errors).to.deep.equal(['(']);
  });

  it('converts simple element names into Fore elements', () => {
    const source = new DOMParser().parseFromString(
      '<div id="root"><model><instance id="i"></instance></model><p class="a">text <output ref="x"></output></p></div>',
      'text/html',
    );
    const converted = Fore.copyDom(source.getElementById('root'));
    expect(converted.localName).to.equal('fx-fore');
    expect(converted.querySelector('fx-model > fx-instance#i')).to.exist;
    const paragraph = converted.querySelector('p');
    expect(paragraph.className).to.equal('a');
    expect(paragraph.querySelector('fx-output').getAttribute('ref')).to.equal('x');
    expect(paragraph.textContent).to.equal('text ');
    expect(converted.hasAttribute('class')).to.be.false;
  });

  it('formats serialized XML', () => {
    expect(Fore.formatXml('<a><b>c</b></a>')).to.equal('<a>\n  <b>c</b>\n</a>');
  });

  it('finds the owning fx-fore of elements and text nodes', () => {
    const el = fixtureSync(html`<fx-fore><div>text</div></fx-fore>`);
    const div = el.querySelector('div');
    expect(Fore.getFore(div)).to.equal(el);
    expect(Fore.getFore(div.firstChild)).to.equal(el);
  });

  it('describes an element for messages', () => {
    const div = document.createElement('div');
    div.setAttribute('a', '1');
    expect(Fore.stringifiedComponent(div)).to.equal('<div a="1">…</div>');
  });

  it('fades elements in and out', async () => {
    const div = fixtureSync(html`<div>x</div>`);
    await Fore.fadeOutElement(div, 5);
    await Fore.fadeInElement(div);
    expect(getComputedStyle(div).opacity).to.equal('1');
  });

  it('does not dispatch on detached targets', async () => {
    const div = document.createElement('div');
    const spy = sinon.spy();
    div.addEventListener('x', spy);
    await Fore.dispatch(div, 'x', {});
    expect(spy.called).to.be.false;
  });
});
