/* eslint-disable no-unused-expressions */
/**
 * Tiny City (demo/tiny-city) - undo and redo, limited to the city, its history, the rules and the
 * scenario (`undo-instances` on the demo's fx-model).
 */
import { expect } from '@open-wc/testing';

import {
  city,
  tile,
  catalog,
  run,
  doc,
  history,
  cityValue,
  nextDay,
  play,
} from './tiny-city-model.js';

const undo = [{ undo: true }];
const redo = [{ redo: true }];
const typeAt = (el, x, y) =>
  doc(el, 'city').querySelector(`tile[x="${x}"][y="${y}"]`).getAttribute('type');
const money = el => Number(cityValue(el, 'treasury'));
const tool = el => doc(el, 'ui').querySelector('tool').textContent;
const cost = (el, type) =>
  doc(el, 'catalog').querySelector(`building[type="${type}"]`).getAttribute('cost');
const manager = el => el.getModel().undoManager;

describe('Tiny City undo', () => {
  it('undoes and redoes a construction, map and treasury together', async () => {
    const el = await city({ build: play('house', 3, 5), undo, redo });
    await run(el, 'build');

    await run(el, 'undo');
    expect([typeAt(el, 3, 5), money(el), tool(el)]).to.deep.equal(['grass', 10000, 'house']);

    await run(el, 'redo');
    expect([typeAt(el, 3, 5), money(el)]).to.deep.equal(['house', 9500]);
  });

  it('records no step for choosing a tool or for a rejected construction', async () => {
    const el = await city({
      choose: [["instance('ui')/tool", "'shop'"]],
      build: play('house', 3, 5),
      again: play('road', 3, 5),
    });
    await run(el, 'choose');
    expect(manager(el).undoStack.length).to.equal(0);

    await run(el, 'build');
    await run(el, 'again');
    expect(manager(el).undoStack.length).to.equal(1);
  });

  it('undoes Next Day as one step', async () => {
    const el = await city({ build: play('house', 3, 5), next: [nextDay], undo });
    await run(el, 'build');
    await run(el, 'next');
    expect(manager(el).undoStack.length).to.equal(2);

    await run(el, 'undo');
    expect([cityValue(el, 'day'), money(el)]).to.deep.equal(['1', 9500]);
    expect(history(el)).to.deep.equal([]);
  });

  it('takes rules and city back together', async () => {
    const el = await city({
      cheaper: [catalog('house', 'cost', 100), tile(1, 1, 'road')],
      undo,
    });
    await run(el, 'cheaper');
    expect(cost(el, 'house')).to.equal('100');

    await run(el, 'undo');
    expect([cost(el, 'house'), typeAt(el, 1, 1)]).to.deep.equal(['500', 'grass']);
  });

  it('forgets the history when a demo game opens or closes', async () => {
    const el = await city({
      build: play('house', 3, 5),
      open: [{ call: 'replay-open' }],
      step: [...play('road', 2, 2)],
      close: [{ call: 'replay-close' }],
      undo,
    });
    await run(el, 'build');
    await run(el, 'open');
    expect(manager(el).canUndo()).to.be.false;

    await run(el, 'step');
    await run(el, 'close');
    expect(manager(el).canUndo()).to.be.false;

    await run(el, 'undo');
    expect([typeAt(el, 3, 5), typeAt(el, 2, 2)]).to.deep.equal(['house', 'grass']);
  });
});
