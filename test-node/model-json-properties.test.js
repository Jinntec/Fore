// The properties of doc/model-semantics.md on JSON instances, see model-properties.test.js.
import fc from 'fast-check';

import { createModel } from '../src/model/create-model.js';
import { runs, seed } from './model-runs.js';
import { apply, mirror, snapshot } from './model-snapshot.js';

const data = () => ({
  a: 1,
  b: 2,
  c: '',
  t1: '',
  t2: '',
  g: { x: 1, y: '' },
  list: [{ v: 1 }, { v: 5 }],
});

const absolute = path => `instance('default')${path}`;
const WRITABLE = ['?a', '?b', '?c', '?g?x', '?g?y', '?list?1?v', '?list?2?v'].map(absolute);
const CALCULATED = ['?t1', '?t2'].map(absolute);
const VALUES = [0, 1, 2, 5, -1, '', 'yes', false, true];

const VALUE_TEMPLATES = [
  'X',
  'X + Y',
  'concat(X, "-", Y)',
  "if (X > 0) then Y else 'none'",
  "if (X = 'yes') then Y else X",
  "count(instance('default')?list?*[?v = 1]) + string-length(string(X))",
  "string-join(instance('default')?list?*?v ! string(.), ',')",
  'concat(xs:integer(X), Y)',
];

const BOOLEAN_TEMPLATES = [
  'X > 0',
  "X = 'yes' or Y > 1",
  'X + Y > 2',
  'string-length(string(X)) > Y',
  'X = Y',
  '. = X',
  'string(.) != string(X)',
  '.',
];

const expression = (templates, readable) =>
  fc
    .tuple(
      fc.constantFrom(...templates),
      fc.constantFrom(...readable),
      fc.constantFrom(...readable),
    )
    .map(([template, x, y]) => template.replace(/\b[XY]\b/g, name => (name === 'X' ? x : y)));

// the plain paths of JSON instances are only supported on their own
const pathExpression = fc.constantFrom('../a', '../b', '../g/x', '../list/*[2]/v');

const calculations = fc.tuple(
  ...CALCULATED.map((ref, index) =>
    fc.option(
      fc
        .oneof(
          expression(VALUE_TEMPLATES, [...WRITABLE, ...CALCULATED.slice(0, index)]),
          pathExpression,
        )
        .map(calculate => ({ ref: ref.slice(ref.indexOf('?')), calculate })),
      { nil: null, freq: 4 },
    ),
  ),
);

const boolean = expression(BOOLEAN_TEMPLATES, [...WRITABLE, ...CALCULATED]);
const facets = fc.record(
  { relevant: boolean, readonly: boolean, required: boolean, constraint: boolean },
  { requiredKeys: [] },
);
const facetBind = fc
  .tuple(
    fc.constantFrom('?a', '?b', '?c', '?t1', '?t2', '?g', '?g?x', '?list?*', '?list?*?v'),
    facets,
  )
  .map(([ref, f]) => ({ ref, ...f }));
const predicateBind = fc
  .tuple(fc.constantFrom("?list?*[?v > instance('default')?a]", '?list?*[?v = 1]'), facets)
  .map(([ref, f]) => ({ ref, ...f }));

const binds = fc
  .tuple(
    calculations,
    fc.array(
      fc.oneof({ weight: 6, arbitrary: facetBind }, { weight: 1, arbitrary: predicateBind }),
      {
        maxLength: 5,
      },
    ),
  )
  .map(([calculated, others]) => [...calculated.filter(Boolean), ...others]);

const writes = fc.array(
  fc.record({ ref: fc.constantFrom(...WRITABLE), value: fc.constantFrom(...VALUES) }),
  { minLength: 1, maxLength: 10 },
);

const modelOf = (definitions, json) =>
  createModel({ instances: { default: { json } }, binds: definitions });

const dataOf = model => structuredClone(model.getInstance('default').getInstanceData());

describe('properties of the model on JSON instances', () => {
  it('computes incrementally what it computes from scratch', () => {
    fc.assert(
      fc.property(binds, writes, (definitions, operations) => {
        const model = modelOf(definitions, data());
        snapshot(model);
        operations.forEach(operation => {
          model.setValue(operation.ref, operation.value);
          const fresh = modelOf(definitions, dataOf(model));
          expect(dataOf(fresh)).toEqual(dataOf(model));
          expect(snapshot(model)).toEqual(snapshot(fresh));
          expect(model.validate().valid).toEqual(fresh.validate().valid);
        });
      }),
      { numRuns: runs, seed },
    );
  });

  it('reports in its changesets everything that changed', () => {
    fc.assert(
      fc.property(binds, writes, (definitions, operations) => {
        const model = modelOf(definitions, data());
        const copy = mirror(model);
        operations.forEach(operation => {
          apply(copy, model.setValue(operation.ref, operation.value));
          expect(copy).toEqual(mirror(model));
        });
      }),
      { numRuns: runs, seed },
    );
  });

  describe('with members inserted and deleted', () => {
    const list = absolute('?list');
    const operation = fc.oneof(
      {
        weight: 3,
        arbitrary: fc.record({
          ref: fc.constantFrom(...WRITABLE),
          value: fc.constantFrom(...VALUES),
        }),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          insert: fc.constantFrom(list, `${list}?*`, `${list}?1`),
          at: fc.option(fc.integer({ min: 1, max: 4 }), { nil: undefined }),
          position: fc.constantFrom('before', 'after'),
          origin: fc.option(fc.constantFrom({ v: 3 }, { v: '' }, {}), { nil: undefined }),
        }),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          remove: fc.constantFrom(`${list}?1`, `${list}?2`, `${list}?*[?v = 1]`, `${list}?*`),
        }),
      },
    );
    const sequence = fc.array(operation, { minLength: 1, maxLength: 10 });

    const run = (model, step) => {
      if ('insert' in step) {
        const { insert, ...rest } = step;
        return model.insert({ ref: insert, ...rest });
      }
      if ('remove' in step) return model.delete(step.remove);
      return model.item(step.ref) ? model.setValue(step.ref, step.value) : null;
    };

    it('computes incrementally what it computes from scratch', () => {
      fc.assert(
        fc.property(binds, sequence, (definitions, steps) => {
          const model = modelOf(definitions, data());
          snapshot(model);
          steps.forEach(step => {
            run(model, step);
            const fresh = modelOf(definitions, dataOf(model));
            expect(dataOf(fresh)).toEqual(dataOf(model));
            expect(snapshot(model)).toEqual(snapshot(fresh));
            expect(model.validate().valid).toEqual(fresh.validate().valid);
          });
        }),
        { numRuns: runs, seed },
      );
    });

    it('reports in its changesets everything that changed', () => {
      fc.assert(
        fc.property(binds, sequence, (definitions, steps) => {
          const model = modelOf(definitions, data());
          const copy = mirror(model);
          steps.forEach(step => {
            const changes = run(model, step);
            if (changes) apply(copy, changes);
            const now = mirror(model);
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
});
