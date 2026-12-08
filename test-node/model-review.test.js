// What a review of the model found: each case failed before its fix.
import * as slimdom from 'slimdom';

import { createModel } from '../src/model/create-model.js';

const xmlDom = { createDocument: () => slimdom.parseXmlDocument('<xml/>') };
const xml = source => slimdom.parseXmlDocument(source);
const dataOf = model =>
  slimdom.serializeToWellFormedString(model.getInstance('default').getInstanceData());
const modelOf = (source, binds = [], options = {}) =>
  createModel({ instances: { default: { xml: xml(source) } }, binds }, { xmlDom, ...options });

describe('initial', () => {
  it('leaves what was written to a new node before the update', () => {
    const model = modelOf('<d><item><date/></item></d>', [
      { ref: 'item/date', initial: "'INITIAL'" },
    ]);
    model.run([
      { type: 'insert', ref: 'item' },
      { type: 'setvalue', ref: 'item[2]/date', text: 'typed' },
    ]);
    expect(model.item('item[2]/date').value).toBe('typed');
  });

  it('is still applied to a new node nobody wrote to', () => {
    const model = modelOf('<d><item><date/></item></d>', [
      { ref: 'item/date', initial: "'INITIAL'" },
    ]);
    model.insert({ ref: 'item' });
    expect(model.item('item[2]/date').value).toBe('INITIAL');
  });
});

describe('inserting into an empty list', () => {
  it('recalculates what reads the children of the context', () => {
    const model = modelOf('<order><items><n/></items></order>', [
      { ref: 'items/n', calculate: 'count(../item)' },
    ]);
    model.insert({ ref: 'items/item', context: 'items', origin: xml('<item/>').documentElement });
    expect(model.item('items/n').value).toBe('1');
  });

  it('works for a JSON array', () => {
    const model = createModel({ instances: { default: { json: { items: [] } } } }, { xmlDom });
    const changes = model.insert({ ref: '?items', origin: { a: 1 } });
    expect(changes.errors).toEqual([]);
    expect(model.getInstance('default').getInstanceData()).toEqual({ items: [{ a: 1 }] });
  });
});

describe('variables of a run', () => {
  const run = actions => {
    const model = modelOf('<d><a/></d>');
    const changes = model.run(actions, { detail: { go: true, name: 'x' } });
    return { model, changes };
  };

  it('are seen by if', () => {
    const { model, changes } = run({ type: 'setvalue', ref: 'a', text: 'yes', if: '$go' });
    expect(changes.errors).toEqual([]);
    expect(dataOf(model)).toContain('<a>yes</a>');
  });

  it('are seen by while', () => {
    const { model, changes } = run({
      type: 'setvalue',
      ref: 'a',
      text: 'yes',
      while: "$go and a = ''",
    });
    expect(changes.errors).toEqual([]);
    expect(dataOf(model)).toContain('<a>yes</a>');
  });

  it('are seen by the {} parts of an attribute name', () => {
    const { model, changes } = run({ type: 'setattribute', ref: 'a', name: '{$name}', value: '1' });
    expect(changes.errors).toEqual([]);
    expect(dataOf(model)).toContain('<a x="1"/>');
  });
});

describe('variables of a submission', () => {
  it('are seen by its resource and headers, and by the actions of its answer', async () => {
    const sent = [];
    const model = createModel(
      {
        instances: { default: { xml: xml('<d><a/></d>') } },
        submissions: {
          s: {
            resource: 'x/{$id}',
            headers: { token: '$id' },
            error: [{ type: 'setvalue', ref: 'a', text: 'gone', if: '$status = 404' }],
          },
        },
      },
      {
        xmlDom,
        http: async request => {
          sent.push(request);
          return { status: 404, headers: {}, body: '' };
        },
      },
    );
    await model.runAsync({ type: 'send', submission: 's' }, { detail: { id: '7' } });
    expect(sent[0].url).toBe('x/7');
    expect(sent[0].headers.token).toBe('7');
    expect(dataOf(model)).toContain('<a>gone</a>');
  });
});

describe('changesets', () => {
  it('say that nodes went when a value replaces children', () => {
    const model = modelOf('<d><a><b>1</b></a></d>');
    expect(model.setValue('a', 'x').restructured).toBe(true);
  });
});
