// A whole model in plain Node: definition and data in, operation, expected changeset out.
import { registerCustomXPathFunction } from 'fontoxpath';
import * as slimdom from 'slimdom';

import { createModel } from '../src/model/create-model.js';

const xmlDom = { createDocument: () => slimdom.parseXmlDocument('<xml/>') };
const xml = source => slimdom.parseXmlDocument(source);
/** the changeset without the live objects */
const plain = ({ values, states, structure, errors }) => ({ values, states, structure, errors });

function order() {
  return createModel(
    {
      instances: {
        default: { xml: xml('<order><qty>2</qty><price>5</price><total/><note/></order>') },
      },
      binds: [
        { ref: 'qty', constraint: '. > 0', required: 'true()', alert: 'too few' },
        { ref: 'total', calculate: '../qty * ../price' },
        { ref: 'note', relevant: '../total > 20' },
      ],
    },
    { xmlDom },
  );
}

describe('createModel', () => {
  it('computes the model when it is set up', () => {
    const model = order();
    expect(model.item('total').value).toBe('10');
    expect(model.item('total').readonly).toBe(true);
    expect(model.item('qty').required).toBe(true);
    expect(model.item('note').relevant).toBe(false);
    expect(model.initialChanges.errors).toEqual([]);
  });

  it('returns what a value change changed', () => {
    const changes = order().setValue('qty', 6);
    expect(plain(changes)).toEqual({
      values: [
        { path: '$default/qty[1]', old: '2', new: '6' },
        { path: '$default/total[1]', old: '10', new: '30' },
      ],
      states: [
        { path: '$default/note[1]', relevant: true, readonly: false, required: false, valid: true },
      ],
      structure: [],
      errors: [],
    });
  });

  it('returns an empty changeset if nothing changes', () => {
    const changes = order().setValue('qty', '2');
    expect(plain(changes)).toEqual({ values: [], states: [], structure: [], errors: [] });
  });

  it('validates', () => {
    const model = order();
    expect(model.validate().valid).toBe(true);
    const changes = model.setValue('qty', 0);
    expect(changes.states).toContainEqual(
      expect.objectContaining({ path: '$default/qty[1]', valid: false }),
    );
    expect(model.validate().valid).toBe(false);
    expect(model.item('qty').alerts).toEqual(['too few']);
    model.setValue('qty', '');
    expect(model.validate().valid).toBe(false);
  });

  it('adopts nodes no bind names', () => {
    const model = order();
    const changes = model.setValue('price', 20);
    expect(changes.values.map(v => v.path)).toEqual(['$default/price[1]', '$default/total[1]']);
    expect(model.item('price')).toBe(model.item('price'));
  });

  it('rebuilds when a bind selects other nodes', () => {
    const model = createModel(
      {
        instances: { default: { xml: xml('<d><on>yes</on><a/><b/></d>') } },
        binds: [{ ref: "*[../on = 'yes'][name() = 'a']", required: 'true()' }],
      },
      { xmlDom },
    );
    expect(model.item('a').required).toBe(true);
    const changes = model.setValue('on', 'no');
    // the node is still there, only its facets are gone: nothing is removed. The item of `on` was
    // made for the write, so the client is told of it
    expect(changes.structure).toEqual([{ type: 'add', path: '$default/on[1]', value: 'no' }]);
    expect(changes.states).toEqual([
      expect.objectContaining({ path: '$default/a[1]', required: false }),
    ]);
    expect(model.item('a').required).toBe(false);
  });

  it('computes nested binds across instances and follows another branch', () => {
    const model = createModel(
      {
        instances: {
          data: { xml: xml('<d><item><n>1</n><gross/></item><item><n>2</n><gross/></item></d>') },
          rates: { xml: xml('<r><mode>low</mode><low>1</low><high>10</high></r>') },
        },
        binds: [
          {
            ref: 'item',
            binds: [
              {
                ref: 'gross',
                calculate:
                  "if (instance('rates')/mode = 'low') then ../n * instance('rates')/low else ../n * instance('rates')/high",
              },
            ],
          },
        ],
      },
      { xmlDom },
    );
    expect(model.item('item[2]/gross').value).toBe('2');
    model.setValue("instance('rates')/mode", 'high');
    expect(model.item('item[2]/gross').value).toBe('20');
    const changes = model.setValue("instance('rates')/high", 100);
    expect(changes.values.map(v => v.new)).toEqual(['100', '100', '200']);
    expect(changes.errors).toEqual([]);
  });

  it('works on JSON instances', () => {
    const model = createModel({
      instances: { default: { json: { name: '', qty: 2, double: 0 } } },
      binds: [
        { ref: '?name', required: 'true()' },
        { ref: '?double', calculate: "instance('default')?qty" },
      ],
    });
    expect(model.item('?double').value).toBe(2);
    expect(model.validate().valid).toBe(false);
    const changes = model.setValue('?qty', 4);
    expect(model.item('?double').value).toBe(4);
    expect(changes.values.map(v => v.new)).toEqual([4, 4]);
    model.setValue('?name', 'x');
    expect(model.validate().valid).toBe(true);
  });

  it('applies initial and whitespace once and inherits readonly', () => {
    const model = createModel(
      {
        instances: { default: { xml: xml('<d><g><v/></g><w>  a   b </w></d>') } },
        binds: [
          { ref: 'g', readonly: 'true()', binds: [{ ref: 'v', initial: "'start'" }] },
          { ref: 'w', whitespace: 'collapse' },
        ],
      },
      { xmlDom },
    );
    expect(model.item('g/v').value).toBe('start');
    expect(model.item('g/v').readonly).toBe(true);
    expect(model.item('w').value).toBe(' a b ');
  });

  it('reports failing expressions in the changeset', () => {
    const model = createModel(
      {
        instances: { default: { xml: xml('<d><a/></d>') } },
        binds: [{ ref: 'a', required: 'nope()' }],
      },
      { xmlDom },
    );
    expect(model.initialChanges.errors.map(e => e.expr)).toContain('nope()');
  });
});

describe('declared constraints', () => {
  it('are validated on JSON instances', () => {
    const model = createModel({
      instances: { default: { json: { count: 1 } } },
      binds: [{ ref: '?count', constraint: '. >= 0' }],
    });
    expect(model.validate().valid).toBe(true);
    model.setValue('?count', -1);
    expect(model.validate().valid).toBe(false);
  });

  it('all count, also those of inner binds without ref', () => {
    const model = createModel(
      {
        instances: { default: { xml: xml('<d><a>x</a></d>') } },
        binds: [
          {
            ref: 'a',
            constraint: 'string-length(.) > 0',
            alert: 'empty',
            binds: [
              {
                constraint: 'string-length(.) < 3',
                alert: 'too long',
                binds: [{ required: 'true()' }],
              },
            ],
          },
        ],
      },
      { xmlDom },
    );
    expect(model.validate().valid).toBe(true);
    expect(model.item('a').required).toBe(true);
    model.setValue('a', 'long');
    expect(model.validate().valid).toBe(false);
    expect(model.item('a').alerts).toEqual(['too long']);
    model.setValue('a', '');
    expect(model.validate().valid).toBe(false);
    expect(model.item('a').alerts).toEqual(['empty']);
  });
});

describe('what changes by selecting anew', () => {
  it('includes values normalized by binds which only now select a node', () => {
    const model = createModel(
      {
        instances: { default: { xml: xml('<d><on/><a> x </a></d>') } },
        binds: [{ ref: "a[../on = 'yes']", whitespace: 'trim' }],
      },
      { xmlDom },
    );
    const a = model.item('a');
    expect(a.value).toBe(' x ');
    const changes = model.setValue('on', 'yes');
    expect(changes.values).toContainEqual({ path: '$default/a[1]', old: ' x ', new: 'x' });
  });
});

describe('readonly data', () => {
  it('cannot be written to, whether calculated, declared or inherited', () => {
    const model = createModel(
      {
        instances: { default: { xml: xml('<d><a>1</a><c/><g><n>x</n></g></d>') } },
        binds: [
          { ref: 'c', calculate: '../a' },
          { ref: 'g', readonly: '../a = 1' },
        ],
      },
      { xmlDom },
    );
    expect(model.setValue('c', 'typed').errors).toHaveLength(1);
    expect(model.setValue('g/n', 'typed').errors).toHaveLength(1);
    expect(model.item('c').value).toBe('1');
    expect(model.item('g/n').value).toBe('x');

    model.setValue('a', 2);
    expect(model.setValue('g/n', 'typed').errors).toEqual([]);
    expect(model.item('g/n').value).toBe('typed');
  });
});

describe('a selection which does not settle', () => {
  it('is reported', () => {
    const model = createModel(
      {
        instances: { default: { xml: xml('<d><a>1</a></d>') } },
        binds: [
          { ref: "a[. = '1']", calculate: "'0'" },
          { ref: "a[. = '0']", calculate: "'1'" },
        ],
      },
      { xmlDom },
    );
    expect(model.initialChanges.errors.map(e => e.message)).toContainEqual(
      expect.stringContaining('did not settle'),
    );
  });
});

describe('inserting and deleting nodes', () => {
  const list = () =>
    createModel(
      {
        instances: {
          default: {
            xml: xml('<d><i><v>1</v></i><i><v>5</v></i><n/><sum/></d>'),
          },
        },
        binds: [
          { ref: 'i/v', required: 'true()' },
          { ref: 'sum', calculate: 'sum(../i/v[. castable as xs:double])' },
        ],
      },
      { xmlDom },
    );
  const data = model =>
    slimdom.serializeToWellFormedString(model.getInstance('default').getInstanceData());

  it('inserts a copy of the last node, emptied, and gives it the facets of its binds', () => {
    const model = list();
    const changes = model.insert({ ref: 'i' });
    expect(data(model)).toBe('<d><i><v>1</v></i><i><v>5</v></i><i><v/></i><n/><sum>6</sum></d>');
    expect(model.item('i[3]/v').required).toBe(true);
    expect(model.validate().valid).toBe(false);
    expect(changes.structure).toEqual([{ type: 'add', path: '$default/i[3]/v[1]', value: '' }]);
    expect(changes.errors).toEqual([]);
  });

  it('inserts before a node and reports what moved', () => {
    const model = list();
    const changes = model.insert({ ref: 'i', at: 1, position: 'before' });
    expect(data(model)).toBe('<d><i><v/></i><i><v>1</v></i><i><v>5</v></i><n/><sum>6</sum></d>');
    expect(changes.structure).toEqual([
      { type: 'move', from: '$default/i[1]/v[1]', path: '$default/i[2]/v[1]' },
      { type: 'move', from: '$default/i[2]/v[1]', path: '$default/i[3]/v[1]' },
      { type: 'add', path: '$default/i[1]/v[1]', value: '' },
    ]);
  });

  it.each([
    [{ position: 'first' }, ['', '1', '5']],
    [{ position: 'first', at: 2 }, ['', '1', '5']],
    [{ position: 'last' }, ['1', '5', '']],
    [{ position: 'last', at: 1 }, ['1', '5', '']],
  ])('inserts at an end of what ref selects with %o', (where, expected) => {
    const model = list();
    model.insert({ ref: 'i', ...where });
    expect(model.select('i/v').map(v => v.textContent)).toEqual(expected);
  });

  it('deletes nodes and recalculates', () => {
    const model = list();
    const changes = model.delete('i[2]');
    expect(data(model)).toBe('<d><i><v>1</v></i><n/><sum>1</sum></d>');
    expect(changes.values).toEqual([{ path: '$default/sum[1]', old: '6', new: '1' }]);
    expect(changes.structure).toEqual([{ type: 'remove', path: '$default/i[2]/v[1]' }]);
  });

  it('does not delete the root nor readonly nodes', () => {
    const model = list();
    expect(model.delete('/d').errors).toEqual([]);
    expect(data(model)).toContain('<sum>6</sum>');
    const changes = model.delete('sum');
    expect(changes.errors[0].message).toMatch(/readonly/);
    expect(data(model)).toContain('<sum>6</sum>');
  });

  it('inserts into and deletes from JSON arrays', () => {
    const model = createModel(
      {
        instances: { default: { json: { rows: [{ a: 'x' }, { a: 'y' }] }, type: 'json' } },
        binds: [{ ref: '?rows?*?a', required: 'true()' }],
      },
      { xmlDom },
    );
    expect(model.validate().valid).toBe(true);
    const changes = model.insert({ ref: '?rows', origin: { a: '' } });
    expect(changes.errors).toEqual([]);
    expect(model.validate().valid).toBe(false);
    model.delete('?rows?3');
    expect(model.validate().valid).toBe(true);
  });

  it('keeps the model items of the members left after a delete, without any bind', () => {
    const model = createModel(
      { instances: { default: { json: { rows: [{ a: 'x' }, { a: 'y' }] }, type: 'json' } } },
      { xmlDom },
    );
    const second = model.item('?rows?2?a');
    expect(model.getModelItem(second.path)).toBe(second);
    model.delete('?rows?1');
    expect(model.item('?rows?1?a')).toBe(second);
    expect(second.value).toBe('y');
    expect(model.getModelItem(second.path)).toBe(second);
    expect(second.path).toMatch(/rows.*1/);
  });
});

describe('validity and relevance', () => {
  const form = () =>
    createModel(
      {
        instances: {
          default: { xml: xml('<d><on>no</on><g><a/><b>x</b></g><c/></d>') },
        },
        binds: [
          { ref: 'g', relevant: "../on = 'yes'" },
          { ref: 'g/a', required: 'true()' },
          { ref: 'g/b', constraint: '. = "ok"', alert: 'not ok' },
          { ref: 'c', required: 'true()', relevant: "../on = 'yes'" },
        ],
      },
      { xmlDom },
    );

  it('ignores what is not relevant, also what inherits it', () => {
    const model = form();
    const result = model.validate();
    expect(result.valid).toBe(true);
    expect(result.invalid).toEqual([]);
  });

  it('counts it as soon as it is relevant', () => {
    const model = form();
    model.setValue('on', 'yes');
    const result = model.validate();
    expect(result.valid).toBe(false);
    expect(result.invalid.map(i => [i.path, i.reason])).toEqual([
      ['$default/g[1]/a[1]', 'required'],
      ['$default/g[1]/b[1]', 'constraint'],
      ['$default/c[1]', 'required'],
    ]);
    model.setValue('on', 'no');
    expect(model.validate().valid).toBe(true);
  });
});

describe('facets whose reads depend on values', () => {
  let calls = 0;
  registerCustomXPathFunction(
    { namespaceURI: 'urn:fore-test', localName: 'counted' },
    ['item()*'],
    'item()*',
    (_context, items) => {
      calls += 1;
      return items;
    },
  );
  const counted = expr => `Q{urn:fore-test}counted(${expr})`;
  const model = (data, binds) =>
    createModel({ instances: { default: { xml: xml(data) } }, binds }, { xmlDom });

  it.each([
    ['calculate', counted('if (../a > 0) then number(../a) else number(../b)'), 1],
    ['relevant', counted('../a > 0 and ../b > 0'), 1],
    // validation asks for `required` once more
    ['required', counted('../a > 0 or ../b > 0'), 2],
    ['readonly', counted('../a[. > 5]'), 1],
  ])('evaluates %s without reading it a second time', (facet, expr, times) => {
    const m = model('<d><a>1</a><b>2</b><c/></d>', [{ ref: 'c', [facet]: expr }]);
    calls = 0;
    m.setValue('a', '3');
    expect(calls).toBe(times);
  });

  it('follow what they read from one computation to the next', () => {
    const m = model('<d><a>1</a><b>2</b><c/></d>', [
      { ref: 'c', calculate: 'if (../a > 0) then number(../a) else number(../b)' },
    ]);
    m.setValue('a', '0');
    expect(m.item('c').value).toBe('2');
    m.setValue('b', '7');
    expect(m.item('c').value).toBe('7');
  });

  it('follow the descendants of an element a calculation selects', () => {
    const m = model('<d><mode>x</mode><one><v>1</v></one><two><v>5</v></two><c/></d>', [
      { ref: 'c', calculate: "if (../mode = 'x') then ../one else ../two" },
    ]);
    m.setValue('one/v', '2');
    m.setValue('one/v', '3');
    expect(m.item('c').value).toBe('3');
    m.setValue('mode', 'y');
    m.setValue('two/v', '6');
    m.setValue('two/v', '8');
    expect(m.item('c').value).toBe('8');
  });
});
