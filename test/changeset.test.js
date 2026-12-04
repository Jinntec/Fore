import { fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';
import { ChangeRecorder } from '../src/model/changeset.js';

const item = (path, props = {}) => ({
  path,
  value: '',
  relevant: true,
  readonly: false,
  required: false,
  constraint: true,
  ...props,
});

describe('ChangeRecorder', () => {
  it('reports a value against the one before the first change', () => {
    const recorder = new ChangeRecorder();
    const qty = item('qty', { value: '3' });
    recorder.touch(qty, { oldValue: '1' });
    recorder.touch(qty, { oldValue: '2' });
    const changes = recorder.take();
    expect(changes.values).to.deep.equal([{ path: 'qty', old: '1', new: '3' }]);
    expect(changes.items).to.deep.equal([qty]);
  });

  it('lists a touched item without a value change when the value is back', () => {
    const recorder = new ChangeRecorder();
    const qty = item('qty', { value: '1' });
    recorder.touch(qty, { oldValue: '1' });
    const changes = recorder.take();
    expect(changes.items).to.have.length(1);
    expect(changes.values).to.deep.equal([]);
  });

  it('reports states that differ from the ones last reported', () => {
    const recorder = new ChangeRecorder();
    const note = item('note');
    recorder.touch(note);
    expect(recorder.take().states).to.deep.equal([]);

    note.relevant = false;
    recorder.touch(note, { recomputed: true });
    expect(recorder.take().states).to.deep.equal([
      { path: 'note', relevant: false, readonly: false, required: false, valid: true },
    ]);

    recorder.touch(note, { recomputed: true });
    expect(recorder.take().states).to.deep.equal([]);
  });

  it('reports removals and forgets earlier changes of the removed item', () => {
    const recorder = new ChangeRecorder();
    const row = item('row[1]');
    recorder.touch(row);
    recorder.remove(row);
    const changes = recorder.take();
    expect(changes.items).to.deep.equal([]);
    expect(changes.structure).to.deep.equal([{ type: 'remove', path: 'row[1]' }]);
    expect(recorder.isEmpty).to.be.true;
  });

  it('tells subscribers until they unsubscribe', () => {
    const recorder = new ChangeRecorder();
    const heard = [];
    const unsubscribe = recorder.subscribe(touched => heard.push(touched.path));
    recorder.touch(item('a'));
    unsubscribe();
    recorder.touch(item('b'));
    expect(heard).to.deep.equal(['a']);
  });
});

describe('changesets of a model in a form', () => {
  it('come with refresh-done after an action', async () => {
    const el = fixtureSync(`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data><qty>2</qty><price>5</price><total></total><note></note></data>
          </fx-instance>
          <fx-bind ref="total" calculate="../qty * ../price"></fx-bind>
          <fx-bind ref="note" relevant="../total > 20"></fx-bind>
        </fx-model>
        <fx-control ref="qty"></fx-control>
        <fx-trigger><button>six</button><fx-setvalue ref="qty" value="6"></fx-setvalue></fx-trigger>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');

    const refreshed = oneEvent(el, 'refresh-done');
    el.querySelector('button').click();
    const { changes } = (await refreshed).detail;

    expect(changes.values).to.deep.equal([
      { path: '$default/qty[1]', old: '2', new: '6' },
      { path: '$default/total[1]', old: '10', new: '30' },
    ]);
    expect(changes.states.find(s => s.path === '$default/note[1]').relevant).to.be.true;
  });
});
