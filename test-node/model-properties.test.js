// The properties of doc/model-semantics.md, checked over generated binds and sequences of writes.
import fc from 'fast-check';
import * as slimdom from 'slimdom';

import { createModel } from '../src/model/create-model.js';
import { runs, seed } from './model-runs.js';
import { apply, mirror, snapshot } from './model-snapshot.js';

const xmlDom = { createDocument: () => slimdom.parseXmlDocument('<xml/>') };
const DATA =
  '<d><a>1</a><b>2</b><c/><t1/><t2/><t3/><g u=""><x>1</x><y/></g>' +
  '<list><i><v>1</v></i><i><v>5</v></i><i><v/></i></list></d>';

/** what a client writes to: nodes with simple content nothing calculates */
const WRITABLE = [
  '/d/a',
  '/d/b',
  '/d/c',
  '/d/g/x',
  '/d/g/y',
  '/d/g/@u',
  '/d/list/i[1]/v',
  '/d/list/i[2]/v',
  '/d/list/i[3]/v',
];
const CALCULATED = ['/d/t1', '/d/t2', '/d/t3'];
const VALUES = ['', '0', '1', '2', '5', '-1', 'yes', 'a', ' 2 '];

const value = fc.constantFrom(...VALUES);

/** expressions yielding a value, reading `X` and `Y` */
const VALUE_TEMPLATES = [
  'X + Y',
  'number(X) + 1',
  'concat(X, "-", Y)',
  "if (X > 0) then Y else 'none'",
  "if (X = 'yes') then Y else X",
  'count(/d/list/i[v = X])',
  'string-join(/d/list/i[v != X]/v, ",")',
  'sum(/d/list/i/v[. castable as xs:double]/number(.)) + count(X)',
  'string(/d/g)',
  '(X, Y)[. != ""][1]',
  // fails before `Y` is read if `X` is no integer
  'concat(xs:integer(X), Y)',
  // read the children of a node, without anything depending on values: nodes coming and going
  // change them
  'count(/d/list/i) + X',
  'string-join(/d/list/i/v, ",")',
  'sum(/d/list/i/v) + count(/d/list/i/v)',
];

/** expressions yielding a boolean, reading `X` and `Y` */
const BOOLEAN_TEMPLATES = [
  'X > 0',
  "X = 'yes' or Y > 1",
  "X = '' and Y != ''",
  'number(X) + Y > 2',
  'X + Y > 2',
  'exists(/d/list/i[v = X])',
  'string-length(Y) > X',
  'X < Y',
  'every $v in /d/list/i/v satisfies $v != X',
  '/d/g = Y',
  '. != X',
  'xs:integer(X) = string-length(Y)',
  'sum((xs:integer(X), xs:integer(Y))) > 2',
  'count(/d/list/i) > X',
  'count(/d/list/i/v) > 3',
  'string-length(string-join(/d/list/i/v, "")) > X',
];

const expression = (templates, readable) =>
  fc
    .tuple(
      fc.constantFrom(...templates),
      fc.constantFrom(...readable),
      fc.constantFrom(...readable),
    )
    .map(([template, x, y]) => template.replace(/\b[XY]\b/g, name => (name === 'X' ? x : y)));

// a calculation may only read calculations before it: no cycles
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
const boolean = expression(BOOLEAN_TEMPLATES, READABLE);

const facets = fc.record(
  {
    relevant: boolean,
    readonly: boolean,
    required: boolean,
    constraint: boolean,
    alert: fc.constantFrom('first', 'second'),
    whitespace: fc.constantFrom('trim', 'remove'),
  },
  { requiredKeys: [] },
);

const facetBind = (...refs) =>
  fc.tuple(fc.constantFrom(...refs), facets).map(([ref, f]) => ({ ref, ...f }));

/** a bind on a group with binds on what is in it */
const groupBind = fc
  .tuple(facets, facetBind('x', 'y', '@u'))
  .map(([outer, inner]) => ({ ref: '/d/g', ...outer, binds: [inner] }));

/** binds whose nodes depend on values */
const predicateBind = fc
  .tuple(
    fc.constantFrom(
      '/d/list/i[v > /d/a]',
      '/d/list/i[v = /d/t1]',
      '/d/list/i/v[. != ""]',
      '/d/g[x = /d/b]/y',
      '/d/a[. > 0]',
      '/d/g[@u = "yes"]/x',
    ),
    facets,
  )
  .map(([ref, f]) => ({ ref, ...f }));

const binds = fc
  .tuple(
    calculations,
    fc.array(
      fc.oneof(
        { weight: 5, arbitrary: facetBind(...READABLE, '/d/g', '/d/list/i', '/d/list/i/v') },
        { weight: 1, arbitrary: groupBind },
        { weight: 1, arbitrary: predicateBind },
      ),
      { maxLength: 6 },
    ),
  )
  .map(([calculated, others]) => [...calculated.filter(Boolean), ...others]);

const writes = fc.array(fc.record({ ref: fc.constantFrom(...WRITABLE), value }), {
  minLength: 1,
  maxLength: 12,
});

const modelOf = (definitions, data) =>
  createModel(
    { instances: { default: { xml: slimdom.parseXmlDocument(data) } }, binds: definitions },
    { xmlDom },
  );

const dataOf = model =>
  slimdom.serializeToWellFormedString(model.getInstance('default').getInstanceData());

describe('properties of the model', () => {
  it('computes incrementally what it computes from scratch', () => {
    fc.assert(
      fc.property(binds, writes, (definitions, operations) => {
        const model = modelOf(definitions, DATA);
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
        const model = modelOf(definitions, DATA);
        const copy = mirror(model);
        operations.forEach(operation => {
          apply(copy, model.setValue(operation.ref, operation.value));
          expect(copy).toEqual(mirror(model));
        });
      }),
      { numRuns: runs, seed },
    );
  });

  describe('with nodes inserted and deleted', () => {
    const isContainer = path => /\/(d|g|list|i)\[\d+\]$/.test(path);
    const operation = fc.oneof(
      { weight: 3, arbitrary: fc.record({ ref: fc.constantFrom(...WRITABLE), value }) },
      {
        weight: 2,
        arbitrary: fc.record({
          insert: fc.constantFrom('/d/list/i'),
          at: fc.option(fc.integer({ min: 1, max: 4 }), { nil: undefined }),
          position: fc.constantFrom('before', 'after'),
          keepValues: fc.boolean(),
        }),
      },
      {
        weight: 2,
        arbitrary: fc.record({
          remove: fc.constantFrom(
            '/d/list/i[1]',
            '/d/list/i[2]',
            '/d/list/i[last()]',
            '/d/list/i[v = "1"]',
            '/d/list/i',
          ),
        }),
      },
    );
    const sequence = fc.array(operation, { minLength: 1, maxLength: 10 });

    /** runs an operation, unless it writes to a node which is not there */
    const run = (model, step) => {
      if ('insert' in step) {
        return model.insert({
          ref: step.insert,
          at: step.at,
          position: step.position,
          keepValues: step.keepValues,
          context: '/d/list',
        });
      }
      if ('remove' in step) return model.delete(step.remove);
      return model.item(step.ref) ? model.setValue(step.ref, step.value) : null;
    };

    it('computes incrementally what it computes from scratch', () => {
      fc.assert(
        fc.property(binds, sequence, (definitions, steps) => {
          const model = modelOf(definitions, DATA);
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

    // Without whitespace and binds selecting by values, only what reads the children of the changed
    // node, or is new, is computed again after nodes came or went: the rest keeps its states.
    const plainBinds = binds
      .map(definitions =>
        definitions.map(({ whitespace: _w, binds: inner, ...definition }) => ({
          ...definition,
          ...(inner && { binds: inner.map(({ whitespace: _i, ...rest }) => rest) }),
        })),
      )
      .filter(definitions => definitions.every(({ ref }) => !/\[/.test(ref)));

    it('computes incrementally what it computes from scratch, without whitespace or predicates', () => {
      fc.assert(
        fc.property(plainBinds, sequence, (definitions, steps) => {
          const model = modelOf(definitions, DATA);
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
          const model = modelOf(definitions, DATA);
          const copy = mirror(model, isContainer);
          steps.forEach(step => {
            const changes = run(model, step);
            if (changes) apply(copy, changes, isContainer);
            // nodes nobody has asked for yet are read from the model
            const now = mirror(model, isContainer);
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

  describe('with blocks of actions', () => {
    const isContainer = path => /\/(d|g|list|i)\[\d+\]$/.test(path);
    const refs = fc.constantFrom(...WRITABLE, '/d/list/i', '/d/list/i[1]', '/d/list/i/v', '/d/g');
    const guard = fc.option(fc.constantFrom('true()', 'false()', '/d/a > 0', '/d/b = 2'), {
      nil: undefined,
    });
    const simple = fc.oneof(
      fc.record({ type: fc.constant('setvalue'), ref: refs, text: value, if: guard }),
      fc.record({
        type: fc.constant('setvalue'),
        ref: refs,
        value: fc.constantFrom('/d/a + 1', "concat(/d/b, 'x')", 'count(/d/list/i)'),
        iterate: fc.option(fc.constantFrom('/d/list/i', '/d/g/x'), { nil: undefined }),
        if: guard,
      }),
      fc.record({ type: fc.constant('toggleboolean'), ref: refs }),
      fc.record({
        type: fc.constant('setattribute'),
        ref: fc.constantFrom('/d/g', '/d/list/i[1]', '/d/list'),
        name: fc.constantFrom('u', 'k'),
        value: fc.constantFrom("'1'", "'yes'", '/d/a'),
      }),
      fc.record({
        type: fc.constant('insert'),
        ref: fc.constantFrom('/d/list/i'),
        at: fc.option(fc.integer({ min: 1, max: 4 }), { nil: undefined }),
        position: fc.constantFrom('before', 'after'),
        context: fc.constant('/d/list'),
        if: guard,
      }),
      fc.record({
        type: fc.constant('delete'),
        ref: fc.constantFrom('/d/list/i[1]', '/d/list/i[last()]', '/d/list/i[v = "1"]', '/d/g/y'),
        if: guard,
      }),
      fc.record({ type: fc.constant('message'), text: fc.constant('hi') }),
    );
    const block = fc.oneof(
      simple,
      fc.record({ type: fc.constant('action'), actions: fc.array(simple, { maxLength: 4 }) }),
    );
    const blocks = fc.array(fc.array(block, { minLength: 1, maxLength: 5 }), {
      minLength: 1,
      maxLength: 5,
    });

    it('computes incrementally what it computes from scratch', () => {
      fc.assert(
        fc.property(binds, blocks, (definitions, runsOfActions) => {
          const model = modelOf(definitions, DATA);
          snapshot(model);
          runsOfActions.forEach(actions => {
            model.run(actions);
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
        fc.property(binds, blocks, (definitions, runsOfActions) => {
          const model = modelOf(definitions, DATA);
          const copy = mirror(model, isContainer);
          runsOfActions.forEach(actions => {
            apply(copy, model.run(actions), isContainer);
            const now = mirror(model, isContainer);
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

  describe('with the instance replaced by an answer', () => {
    const isContainer = path => /\/(d|g|list|i)\[\d+\]$/.test(path);
    const ANSWERS = [
      DATA,
      '<d><a>5</a><b>yes</b><c>z</c><t1/><t2/><t3/><g u="yes"><x>3</x><y>q</y></g><list/></d>',
      '<d><a/><b/><c/><t1/><t2/><t3/><g><x/></g><list><i><v>7</v></i></list></d>',
      '<d><a>1</a><list><i><v>1</v></i><i><v>1</v></i><i><v>1</v></i><i><v>2</v></i></list></d>',
    ];
    const step = fc.oneof(
      { weight: 2, arbitrary: fc.record({ ref: fc.constantFrom(...WRITABLE), value }) },
      { weight: 1, arbitrary: fc.record({ answer: fc.constantFrom(...ANSWERS) }) },
    );
    const steps = fc.array(step, { minLength: 1, maxLength: 6 });

    /** a model whose submission `get` answers with what the step says */
    const modelWithSubmission = (definitions, current) => {
      const model = createModel(
        {
          instances: { default: { xml: slimdom.parseXmlDocument(DATA) } },
          binds: definitions,
          submissions: { get: { resource: '/d', replace: 'instance' } },
        },
        {
          xmlDom: { ...xmlDom, parseXml: text => slimdom.parseXmlDocument(text) },
          http: async () => ({
            status: 200,
            headers: { 'content-type': 'application/xml' },
            body: current.answer,
          }),
        },
      );
      return model;
    };
    const run = async (model, current, operation) => {
      if ('answer' in operation) {
        current.answer = operation.answer;
        return model.submit('get');
      }
      return model.item(operation.ref) ? model.setValue(operation.ref, operation.value) : null;
    };

    it('computes incrementally what it computes from scratch', async () => {
      await fc.assert(
        fc.asyncProperty(binds, steps, async (definitions, operations) => {
          const current = {};
          const model = modelWithSubmission(definitions, current);
          snapshot(model);
          for (const operation of operations) {
            // eslint-disable-next-line no-await-in-loop
            await run(model, current, operation);
            const fresh = modelOf(definitions, dataOf(model));
            expect(dataOf(fresh)).toEqual(dataOf(model));
            expect(snapshot(model)).toEqual(snapshot(fresh));
            expect(model.validate().valid).toEqual(fresh.validate().valid);
          }
        }),
        { numRuns: runs, seed },
      );
    });

    it('reports in its changesets everything that changed', async () => {
      await fc.assert(
        fc.asyncProperty(binds, steps, async (definitions, operations) => {
          const current = {};
          const model = modelWithSubmission(definitions, current);
          const copy = mirror(model, isContainer);
          for (const operation of operations) {
            // eslint-disable-next-line no-await-in-loop
            const changes = await run(model, current, operation);
            if (changes) apply(copy, changes, isContainer);
            const now = mirror(model, isContainer);
            Object.keys(now).forEach(path => {
              if (!(path in copy)) copy[path] = now[path];
            });
            expect(copy).toEqual(now);
          }
        }),
        { numRuns: runs, seed },
      );
    });
  });
});

