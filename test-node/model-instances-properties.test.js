// The properties of doc/model-semantics.md for models of several instances, and for data in
// namespaces: the same two properties as in model-properties.test.js, with facets reading across
// instances, nodes inserted and deleted in both, and element names in a default namespace, a
// prefixed one, and an instance with a default namespace of its own.
import fc from 'fast-check';
import * as slimdom from 'slimdom';

import { createModel } from '../src/model/create-model.js';
import { runs, seed } from './model-runs.js';
import { apply, mirror, snapshot } from './model-snapshot.js';

const xmlDom = { createDocument: () => slimdom.parseXmlDocument('<xml/>') };
const IDS = ['default', 'other'];

/**
 * The same model in two worlds. The definitions are written with plain names, a world rewrites
 * names where it puts them in a namespace.
 */
const WORLDS = {
  plain: {
    a: '<d><a>1</a><b>2</b><t1/><t2/><list><i><v>1</v></i><i><v>5</v></i></list></d>',
    o: '<o><m>1</m><n>2</n><u1/><u2/><k><e>1</e><e>5</e></k></o>',
    options: {},
    otherInstance: {},
    name: s => s,
  },
  namespaced: {
    // unprefixed names are in urn:a, `b` is in urn:x
    a:
      '<d xmlns="urn:a" xmlns:x="urn:x"><a>1</a><x:b>2</x:b><t1/><t2/>' +
      '<list><i><v>1</v></i><i><v>5</v></i></list></d>',
    // the other instance is in urn:o, prefixed: an expression naming it resolves unprefixed names
    // by the default namespace of that instance, so names of two namespaces need a prefix
    o:
      '<o xmlns:o="urn:o"><o:m>1</o:m><o:n>2</o:n><o:u1/><o:u2/>' +
      '<o:k><o:e>1</o:e><o:e>5</o:e></o:k></o>',
    options: {
      defaultNamespace: 'urn:a',
      namespaces: { x: 'urn:x', o: 'urn:o' },
    },
    otherInstance: {},
    name: s =>
      s
        .replace(/\/d\/b\b/g, '/d/x:b')
        .replace(
          /instance\('other'\)((?:\/[a-z][a-z0-9]*(?:\[[^\]]*\])?)+)/g,
          (_all, path) => `instance('other')${path.replace(/\/([a-z][a-z0-9]*)/g, '/o:$1')}`,
        ),
  },
};

/** applies a function to every string of a definition */
const mapStrings = (value, fn) => {
  if (typeof value === 'string') return fn(value);
  if (Array.isArray(value)) return value.map(member => mapStrings(member, fn));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, member]) => [key, mapStrings(member, fn)]),
    );
  }
  return value;
};

const OTHER = "instance('other')";
/** what a client writes to, in both instances */
const WRITABLE = ['/d/a', '/d/b', '/d/list/i[1]/v', `${OTHER}/m`, `${OTHER}/n`];
/** calculated in a chain: a calculation reads writable nodes and the ones before it */
const CALCULATED = ['/d/t1', `${OTHER}/u1`, '/d/t2', `${OTHER}/u2`];
const VALUES = ['', '0', '1', '2', '5', '-1', 'yes'];
const value = fc.constantFrom(...VALUES);

const VALUE_TEMPLATES = [
  'X + Y',
  'concat(X, "-", Y)',
  "if (X > 0) then Y else 'none'",
  `count(/d/list/i) + X`,
  `count(${OTHER}/k/e) + X`,
  `string-join(${OTHER}/k/e, ",")`,
  'string-join(/d/list/i/v, ",")',
  `sum(${OTHER}/k/e) + count(/d/list/i/v)`,
];
const BOOLEAN_TEMPLATES = [
  'X > 0',
  'X < Y',
  "X = 'yes' or Y > 1",
  `count(${OTHER}/k/e) > X`,
  `count(/d/list/i) > 2`,
  `string-length(string-join(${OTHER}/k/e, "")) > X`,
];

const expression = (templates, readable) =>
  fc
    .tuple(
      fc.constantFrom(...templates),
      fc.constantFrom(...readable),
      fc.constantFrom(...readable),
    )
    .map(([template, x, y]) => template.replace(/\b[XY]\b/g, name => (name === 'X' ? x : y)));

const calculations = fc.tuple(
  ...CALCULATED.map((ref, index) =>
    fc.option(
      expression(VALUE_TEMPLATES, [...WRITABLE, ...CALCULATED.slice(0, index)]).map(calculate => ({
        ref,
        calculate,
      })),
      { nil: null, freq: 4 },
    ),
  ),
);

const READABLE = [...WRITABLE, ...CALCULATED];
const facets = fc.record(
  {
    relevant: expression(BOOLEAN_TEMPLATES, READABLE),
    readonly: expression(BOOLEAN_TEMPLATES, READABLE),
    required: expression(BOOLEAN_TEMPLATES, READABLE),
    constraint: expression(BOOLEAN_TEMPLATES, READABLE),
    alert: fc.constantFrom('first', 'second'),
  },
  { requiredKeys: [] },
);

const binds = fc
  .tuple(
    calculations,
    fc.array(
      fc
        .tuple(
          fc.constantFrom(...READABLE, '/d/list/i', '/d/list/i/v', `${OTHER}/k`, `${OTHER}/k/e`),
          facets,
        )
        .map(([ref, f]) => ({ ref, ...f })),
      { maxLength: 6 },
    ),
  )
  .map(([calculated, others]) => [...calculated.filter(Boolean), ...others]);

const operation = fc.oneof(
  { weight: 3, arbitrary: fc.record({ ref: fc.constantFrom(...WRITABLE), value }) },
  {
    weight: 2,
    arbitrary: fc.constantFrom(
      { insert: '/d/list/i', context: '/d/list' },
      { insert: `${OTHER}/k/e`, context: `${OTHER}/k` },
    ),
  },
  {
    weight: 2,
    arbitrary: fc.record({
      remove: fc.constantFrom(
        '/d/list/i[1]',
        '/d/list/i[last()]',
        `${OTHER}/k/e[1]`,
        `${OTHER}/k/e[last()]`,
      ),
    }),
  },
);
const sequence = fc.array(operation, { minLength: 1, maxLength: 10 });

const isContainer = path => /\/(d|g|list|i|o|k)\[\d+\]$/.test(path);

describe.each(Object.keys(WORLDS))('properties of the model, %s world', worldName => {
  const world = WORLDS[worldName];
  const rename = definition => mapStrings(definition, world.name);

  const modelOf = (definitions, data = world) =>
    createModel(
      {
        instances: {
          default: { xml: slimdom.parseXmlDocument(data.a) },
          other: { xml: slimdom.parseXmlDocument(data.o), ...world.otherInstance },
        },
        binds: rename(definitions),
      },
      { xmlDom, ...world.options },
    );

  const dataOf = model =>
    Object.fromEntries(
      IDS.map(id => [
        id,
        slimdom.serializeToWellFormedString(model.getInstance(id).getInstanceData()),
      ]),
    );
  const freshOf = (definitions, model) => {
    const data = dataOf(model);
    return modelOf(definitions, { a: data.default, o: data.other });
  };
  const snap = model => snapshot(model, isContainer, IDS);

  const run = (model, step) => {
    if ('insert' in step) {
      return model.insert({
        ref: world.name(step.insert),
        position: 'after',
        context: world.name(step.context),
      });
    }
    if ('remove' in step) return model.delete(world.name(step.remove));
    const ref = world.name(step.ref);
    return model.item(ref) ? model.setValue(ref, step.value) : null;
  };

  it('finds the nodes of both instances under the names of its namespaces', () => {
    const model = modelOf([{ ref: '/d/t1', calculate: `/d/b + ${OTHER}/m` }]);
    expect(model.item(world.name('/d/b')).value).toBe('2');
    expect(model.item(world.name(`${OTHER}/n`)).value).toBe('2');
    expect(model.item('/d/t1').value).toBe('3');
    // a calculation across the instances follows writes to the other one
    model.setValue(world.name(`${OTHER}/m`), '5');
    expect(model.item('/d/t1').value).toBe('7');
  });

  it('computes incrementally what it computes from scratch', () => {
    fc.assert(
      fc.property(binds, sequence, (definitions, steps) => {
        const model = modelOf(definitions);
        snap(model);
        steps.forEach(step => {
          run(model, step);
          const fresh = freshOf(definitions, model);
          expect(dataOf(fresh)).toEqual(dataOf(model));
          expect(snap(model)).toEqual(snap(fresh));
          expect(model.validate().valid).toEqual(fresh.validate().valid);
        });
      }),
      { numRuns: runs, seed },
    );
  });

  it('reports in its changesets everything that changed', () => {
    fc.assert(
      fc.property(binds, sequence, (definitions, steps) => {
        const model = modelOf(definitions);
        const copy = mirror(model, isContainer, IDS);
        steps.forEach(step => {
          const changes = run(model, step);
          if (changes) apply(copy, changes, isContainer);
          // nodes nobody has asked for yet are read from the model
          const now = mirror(model, isContainer, IDS);
          Object.keys(now).forEach(path => {
            if (!(path in copy)) copy[path] = now[path];
          });
          expect(copy).toEqual(now);
        });
      }),
      { numRuns: runs, seed },
    );
  });
});
