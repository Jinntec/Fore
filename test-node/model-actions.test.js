// Actions run on a model in plain Node: definitions in, one changeset out.
import * as slimdom from 'slimdom';

import { createModel } from '../src/model/create-model.js';

const xmlDom = { createDocument: () => slimdom.parseXmlDocument('<xml/>') };
const xml = source => slimdom.parseXmlDocument(source);
const dataOf = model =>
  slimdom.serializeToWellFormedString(model.getInstance('default').getInstanceData());

function cart() {
  return createModel(
    {
      instances: {
        default: {
          xml: xml(
            '<cart><item><n>a</n><qty>1</qty></item><item><n>b</n><qty>2</qty></item>' +
              '<count>0</count><total/><flag>false</flag></cart>',
          ),
        },
      },
      binds: [
        { ref: 'total', calculate: 'sum(../item/qty)' },
        { ref: 'item/qty', constraint: '. > 0' },
      ],
    },
    { xmlDom },
  );
}

describe('running actions', () => {
  it('sets a value from an expression or a literal, and updates once', () => {
    const model = cart();
    const changes = model.run([
      { type: 'setvalue', ref: 'item[1]/qty', value: '../../item[2]/qty + 10' },
      { type: 'setvalue', ref: 'item[2]/n', text: 'bee' },
    ]);
    expect(dataOf(model)).toContain('<qty>12</qty>');
    expect(dataOf(model)).toContain('<n>bee</n>');
    expect(changes.values.map(v => v.path)).toEqual([
      '$default/item[1]/qty[1]',
      '$default/item[2]/n[1]',
      '$default/total[1]',
    ]);
    expect(changes.errors).toEqual([]);
  });

  it('does nothing for what it does not find and reports what fails', () => {
    const model = cart();
    expect(model.run({ type: 'setvalue', ref: 'nothing', text: 'x' }).values).toEqual([]);
    const changes = model.run([
      { type: 'setvalue', ref: 'total', text: '5' },
      { type: 'setvalue', ref: 'count', text: '1' },
      { type: 'frobnicate' },
    ]);
    expect(changes.errors.map(e => e.message)).toEqual([
      "'total' is readonly and cannot be written to",
      "unknown action 'frobnicate'",
    ]);
    // what came after the failure still ran
    expect(dataOf(model)).toContain('<count>1</count>');
  });

  it('runs actions with a context, for each node of iterate, if and while', () => {
    const model = cart();
    model.run({ type: 'setvalue', ref: 'qty', text: '7', iterate: 'item' });
    expect(dataOf(model)).toContain('<qty>7</qty><');
    expect(model.item('total').value).toBe('14');

    model.run({ type: 'setvalue', ref: 'count', text: '9', if: 'false()' });
    expect(model.item('count').value).toBe('0');

    model.run({
      type: 'setvalue',
      context: 'count',
      value: '. + 1',
      while: '. < 5',
    });
    expect(model.item('count').value).toBe('5');

    model.run({ type: 'setvalue', ref: 'qty', text: '3', context: 'item[2]' });
    expect(model.item('total').value).toBe('10');
  });

  it('stops a loop which does not end', () => {
    const model = cart();
    const changes = model.run({ type: 'setvalue', ref: 'count', text: '1', while: 'true()' });
    expect(changes.errors[0].message).toMatch(/did not end/);
  });

  it('inserts and deletes, with the new rows validated', () => {
    const model = cart();
    const changes = model.run([
      { type: 'insert', ref: 'item', origin: 'item[1]' },
      { type: 'delete', ref: 'item[1]' },
    ]);
    expect(dataOf(model)).toContain(
      '<item><n>b</n><qty>2</qty></item><item><n>a</n><qty>1</qty></item>',
    );
    expect(changes.values.find(v => v.path === '$default/total[1]')).toBeUndefined();
    expect(model.validate().valid).toBe(true);
  });

  it('toggles booleans and sets attributes', () => {
    const model = cart();
    model.run([
      { type: 'toggleboolean', ref: 'flag' },
      { type: 'setattribute', ref: 'item[1]', name: 'id-{../count}', value: "'x'" },
    ]);
    expect(dataOf(model)).toContain('<flag>true</flag>');
    expect(dataOf(model)).toContain('<item id-0="x">');
    model.run({ type: 'setattribute', ref: 'item[1]', name: 'id-0', value: "'y'" });
    expect(dataOf(model)).toContain('<item id-0="y">');
  });

  it('uses the detail as variables, and a context given by the caller', () => {
    const model = cart();
    model.run(
      { type: 'setvalue', ref: 'qty', value: '$amount' },
      { context: 'item[2]', detail: { amount: 42 } },
    );
    expect(model.item('item[2]/qty').value).toBe('42');
  });

  it('lists what a page would show or do as effects', () => {
    const changes = cart().run([
      { type: 'message', value: "concat('total ', total)", level: 'ephemeral' },
      { type: 'load', url: 'https://example.org/' },
    ]);
    expect(changes.effects).toEqual([
      { type: 'message', level: 'ephemeral', text: 'total 3' },
      { type: 'load', url: 'https://example.org/' },
    ]);
  });
});
