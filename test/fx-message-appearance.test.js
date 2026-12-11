/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, elementUpdated } from '@open-wc/testing';

import '../index.js';
import { FxFore } from '../src/fx-fore.js';

describe('fx-message appearance', () => {
  async function setup() {
    const el = fixtureSync(html`<fx-fore></fx-fore>`);
    await elementUpdated(el);
    const calls = [];
    ['message', 'sticky', 'error', 'warn'].forEach(id => {
      const toast = el.shadowRoot.querySelector(`#${id}`);
      toast.showToast = (text, options) => calls.push({ id, text, options });
    });
    return { el, calls };
  }

  it('passes no options without an appearance', async () => {
    const { el, calls } = await setup();
    el._showMessage('ephemeral', 'hi', null);
    expect(calls).to.deep.equal([{ id: 'message', text: 'hi', options: { duration: 3000 } }]);
  });

  it('toast adds only the appearance class', async () => {
    const { el, calls } = await setup();
    el._showMessage('ephemeral', 'hi', 'toast');
    expect(calls[0].options).to.deep.equal({ className: 'appearance-toast', duration: 3000 });
  });

  it('banner is a top, full-width bar with a close button, on the toast of the level', async () => {
    const { el, calls } = await setup();
    el._showMessage('sticky', 'hi', 'banner');
    expect(calls[0].id).to.equal('sticky');
    expect(calls[0].options).to.deep.equal({
      gravity: 'top',
      position: 'center',
      close: true,
      className: 'appearance-banner',
    });
  });

  it('an unknown appearance warns and falls back to the default look', async () => {
    const { el, calls } = await setup();
    const warn = console.warn;
    const warnings = [];
    console.warn = (...args) => warnings.push(args.join(' '));
    try {
      el._showMessage('ephemeral', 'hi', 'nope');
    } finally {
      console.warn = warn;
    }
    expect(calls[0].options).to.deep.equal({ duration: 3000 });
    expect(warnings.join()).to.include("unknown appearance 'nope'");
  });

  it('registers custom appearances', async () => {
    FxFore.registerMessageAppearance('corner', { gravity: 'bottom', position: 'right' });
    const { el, calls } = await setup();
    el._showMessage('ephemeral', 'hi', 'corner');
    expect(calls[0].options).to.deep.equal({
      gravity: 'bottom',
      position: 'right',
      className: 'appearance-corner',
      duration: 3000,
    });
    delete FxFore.messageAppearances.corner;
  });

  it('keeps an ephemeral message long enough to read it', async () => {
    const { el, calls } = await setup();
    const long = 'BOOM. The mine was exactly where you clicked. Mines are like that.';
    el._showMessage('ephemeral', long, null);
    expect(calls[0].options.duration).to.equal(1500 + 12 * 300);
    el._showMessage('ephemeral', 'word '.repeat(100), null);
    expect(calls[1].options.duration).to.equal(12000);
  });

  it('a duration of the appearance wins over the reading time', async () => {
    FxFore.registerMessageAppearance('brief', { duration: 1000 });
    const { el, calls } = await setup();
    el._showMessage('ephemeral', 'word '.repeat(30), 'brief');
    expect(calls[0].options.duration).to.equal(1000);
    delete FxFore.messageAppearances.brief;
  });

  it('an explicit duration wins over reading time, appearance and level', async () => {
    FxFore.registerMessageAppearance('brief', { duration: 1000 });
    const { el, calls } = await setup();
    el._showMessage('ephemeral', 'hi', null, 10000);
    el._showMessage('ephemeral', 'hi', 'brief', 10000);
    el._showMessage('sticky', 'hi', 'banner', 10000);
    expect(calls.map(c => [c.id, c.options.duration])).to.deep.equal([
      ['message', 10000],
      ['message', 10000],
      ['sticky', 10000],
    ]);
    delete FxFore.messageAppearances.brief;
  });

  it('a sticky message without a duration keeps the one of its toast', async () => {
    const { el, calls } = await setup();
    el._showMessage('sticky', 'hi', 'banner');
    expect(calls[0].options).to.not.have.property('duration');
  });

  it('fx-message passes its duration through the message event', async () => {
    const el = fixtureSync(html`
      <fx-fore>
        <fx-message id="d" level="sticky" duration="10000">Hello</fx-message>
        <fx-message id="n">Hello</fx-message>
      </fx-fore>
    `);
    await elementUpdated(el);
    const seen = [];
    el.addEventListener('message', e => seen.push(e.detail), { capture: true });
    await document.getElementById('d').perform();
    await document.getElementById('n').perform();
    expect(seen[0].duration).to.equal(10000);
    expect(seen[1].duration).to.equal(null);
  });

  it('fx-message passes its appearance through the message event', async () => {
    const el = fixtureSync(html`
      <fx-fore>
        <fx-message id="m" appearance="banner">Hello</fx-message>
      </fx-fore>
    `);
    await elementUpdated(el);
    const seen = [];
    el.addEventListener('message', e => seen.push(e.detail), { capture: true });
    await document.getElementById('m').perform();
    expect(seen[0].appearance).to.equal('banner');
    expect(seen[0].level).to.equal('ephemeral');
  });
});
