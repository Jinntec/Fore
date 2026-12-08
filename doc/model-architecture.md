# The model of Fore: what changed compared to `dev`

Branch `model-changesets`, 28 commits on top of `dev` (which has not moved since). This describes the
architecture before and after, what the new one buys, what it costs, and what is left. The rules the
model follows are in [model-semantics.md](model-semantics.md), the working log in
[model-changesets-plan.md](model-changesets-plan.md), user-visible changes in `CHANGELOG.md`
(section *Unreleased*).

## In one paragraph

On `dev` the model is custom elements: `fx-model`, `fx-bind` and the model items are tied to the
page, and every change reaches the UI by the model calling into it. On this branch the model is a
module (`src/model/`) that knows nothing of the page. It computes, and it returns what happened as a
**changeset**. `fx-model` and `fx-bind` became thin elements around that module, `fx-fore` refreshes
from the changesets, and the same module runs in Node without a browser: with actions, submissions
and injected network and storage.

## Before and after

```
dev                                          model-changesets

 fx-fore (page)                               fx-fore (page)
   |  refresh                                   |  takes changeset      refresh-done {changes}
   |                                            v
 fx-model ---notify()---> controls            fx-model  ---- thin element ---+
 fx-bind                  (observers)         fx-bind                        |
   |                                                                         v
 ModelItem  (knows fore, observers,           src/model/  (no page, no DOM globals)
   |         boundControls, bind elements)      model-state   items, rebuild, recalculate, revalidate
 xpath-evaluation  (finds instances,            changeset     what happened since the last look
   |         repeats, functions via the page)   model-item     value + facets of one node
 repeats and bind elements each create          bind-graph    dependencies of facets
 their own model items                          xpath         XPath on an explicit evaluation context
                                                actions       setvalue, insert, delete, send ...
                                                submission    serialize, send, replace (adapters)
                                                create-model  the model without a page
```

| Aspect | `dev` | `model-changesets` |
|---|---|---|
| Where the model lives | `fx-model`, `fx-bind`, `modelitem.js`, `xpath-evaluation.js` (page-bound) | `src/model/`, shared by `fx-model` and `createModel()` |
| Model → UI | the model calls `notify()`, `addToBatchedNotifications()` on the page | the model calls nobody; the page takes a changeset |
| Who creates model items | bind elements, repeats, controls, actions, each its own way | only the model (`createModelItem`); the page asks it |
| Item ↔ node | matched by path/position on rebuild | the item follows its node, also when the node moved |
| XPath context | found through the page (`fx-fore`, DOM lookups) | an explicit evaluation context handed in |
| Rebuild of structure | after insert/delete the next full update | one deferred rebuild at the end of the action |
| Runs without a browser | no | yes (`createModel`, tested in Node) |
| Actions, submissions | elements only | also plain definitions: `run()`, `runAsync()`, `submit()` |
| Tests of model behaviour | through a page in Chrome | in Node, plus property tests |

Size: `fx-model.js` 1458 → 811 lines, `fx-bind.js` 687 → 402, `xpath-evaluation.js` shrinks to a page
adapter (854 lines); `modelitem.js` is a two-line re-export. The logic moved to `src/model/` (about
4900 lines, of which `xpath.js` is 1700 and `model-state.js` 1100). `src/model/` imports nothing from
the page; `test-node/boundary.test.js` pins that.

## The pieces

**Shared computing (`model-state.js`).** A mixin, `withModelState`, holds what `fx-model` did:
model items and their indexes, rebuild, recalculate, revalidate, structure changes, deletion.
`fx-model` (an element) and `createModel()` (plain) both use it, so there is one implementation of
the semantics rather than a page version and a test double.

**Changeset (`changeset.js`).** The model records which items it touched or removed. The client takes
them as one object:

```js
{ items, removed,                              // the model items behind the entries below
  values:    [{ path, old, new }],             // items whose value differs
  states:    [{ path, relevant, readonly, required, valid }],  // effective states, incl. inherited
  structure: [{ type: 'remove' | 'move' | 'add', path, from?, value? }],
  errors, effects }                            // headless operations only
```

A client applies `structure` in the order remove, move (all at once), add; `values` and `states`
use the new paths. `fx-fore` is the one client on a page: at the start of a refresh it takes the
changeset, queues the observers of what changed, and passes the changeset on in `refresh-done`.

**Items follow their nodes.** On `dev` a rebuild matched old and new items by position, so after
rows were inserted or removed a control could end up with the item of another node, and `initial`
could overwrite the wrong value. Now a rebuild reuses the item of the same node (or lens, for JSON),
and paths are renumbered at once after structure changes.

**One way to create items.** `FxBind.createModelItem()` is gone. The model creates items; binds,
repeats and controls ask for them (`model.getModelItem(node)`, `FxModel.lazyCreateModelItem()`).
The "dewey" path rewrite for repeat rows (`item[3]_1`) is gone: paths are real paths.

**Explicit evaluation context (`xpath.js`, `evaluation-context.js`).** Expressions are evaluated
against instances, variables, namespaces, repeat indexes and an error sink that are handed in. On a
page `xpath-evaluation.js` builds that context from the DOM. Headless, the caller builds it.

**Headless model (`create-model.js`).** Instances and bind definitions in, changesets out:
`setValue`, `insert`, `delete`, `validate`, `item`, `run`, `runAsync`, `submit`. Actions
(`actions.js`) are plain objects with `if`, `while`, `iterate` and `context`, run as one block with
one update cycle at the end, like on a page. What a page would do outside the model (`message`,
`load`) comes back as `effects`. Submissions (`submission.js`) get the network, storage and the XML
DOM as injected functions: `http({url, method, headers, body})`, `storage`, `xmlDom`.

```js
import { createModel } from '@jinntec/fore/model';   // dist/fore-model.js, runs in Node

const model = createModel(
  {
    instances: { default: { xml: parseXml('<order><qty>2</qty><price>5</price><total/></order>') } },
    binds: [{ ref: 'total', calculate: '../qty * ../price' },
            { ref: 'qty', constraint: '. > 0', alert: 'too few' }],
    submissions: { save: { resource: '/orders', method: 'post', done: [/* actions */] } },
  },
  { xmlDom, http },
);

model.setValue('qty', 6);        // { values: [qty 2→6, total 10→30], states: [], structure: [], errors: [] }
model.validate();                // { valid, invalid: [{ path, reason, alerts }], ... }
await model.runAsync([{ type: 'setvalue', ref: 'qty', text: '9' }, { type: 'send', submission: 'save' }]);
```

`examples/node-validation/` is a server that checks received data this way.

## Advantages

1. **Testable without a page.** A model test is: definition and data in, operation, expected
   changeset out. No fixture, no waiting for events, no Chrome. 88 model tests run in about a second
   in Node (`npm run test:model`).
2. **Evidence of correctness, not only examples.** Property tests (fast-check) generate binds,
   data and sequences of writes, inserts, deletes, action blocks and instance replacements, for XML
   and JSON, and check two properties: after any sequence, the incrementally maintained model equals
   a model newly set up on the current data; and applying the changesets, in order, to what a client
   first read yields the model's values and states. This is testing, not proof: it speaks for what the
   generators produce (limits are listed in `model-semantics.md`).
3. **It found real bugs, in the page as well.** Among them: items matched to the wrong node after
   structure changes; facets computed before the calculated value they read after several writes;
   facets left stale when an expression reads its own empty node, failed once, or reads `.` in JSON;
   `0`, `''`, `false` JSON values failing as "context is absent"; constraints on JSON instances and on
   inner binds without `ref` silently ignored; required on JSON ending in a `TypeError`; spurious
   `Cyclic` errors with several constraints; binds with value-dependent `ref` not selecting anew.
   All are fixed, with page tests where the page was affected.
4. **One implementation.** Page and headless model share their computing, so a server's second-level
   validation runs the rules the form runs, and a change to the semantics changes both.
5. **A simpler contract for clients.** The UI no longer needs hooks the model calls; it reads one
   object. The same changeset drives the refresh, the debugger (new **Changes** tab, and the
   **Performance** tab now records every update cycle, not only `updateModel()`), logging, or a
   server response.
6. **More XForms-conformant.** Actions leave readonly data alone; validation ignores nodes that are
   not relevant; `select` follows values; new nodes get their facets at the end of the action. The
   behaviour is written down (`model-semantics.md`) and pinned in tests.
7. **Faster where it matters most** (below).

## Performance against `dev`

A repeat of 1,000 rows with `required`, `constraint` and `calculate` binds, headless Chrome, medians
of 5 runs in ms, the same benchmark file on both branches:

| 1000 rows | dev | branch |
|---|---|---|
| Load (until `ready`) | 839 | 347 |
| Change one value | 167 | 185 |
| Insert a row | 167 | 150 |
| Delete a row | 259 | 240 |
| Full `updateModel()` plus refresh | 1012 | 296 |

Loading and full updates are faster because rebuilds no longer waste work (items follow nodes;
sibling positions are cached while binds select and while dependencies are collected again).

Insert and delete were first about twice as slow (372 and 450 ms), because every structure change
rebuilt all binds and computed everything again. Now, after nodes came or went, the model computes
only the facets of new items and those which read the children of the changed node (the graph notes
which facets list the children of which node), and keeps the states of the other items. A change is
therefore as cheap as the number of facets it can affect, not as the size of the form. Binds with
`whitespace`, a `ref` selecting by values, JSON instances and callers which do not say where nodes
came or went still compute everything. The rebuild of the binds itself is still done for all of them, but what facets read (the
expensive part of it) is taken from the rebuild before for all expressions which do not depend on values,
unless they listed the children of a changed node (`cachedReferences()`). The properties of `model-semantics.md` check this path
(`without whitespace or predicates` generates binds reading the children of the changed nodes).

Facets which can change without a node they read changing are computed after every insert and delete:
those using `index()`, `depends()`, `event()`, `now()`, `random()` or a function with a prefix of its
own. With all 1000 rows calculating through `index()` or such a function, an insert takes about
170 to 180 instead of 115 to 120 ms, a delete about 270 instead of 210 ms.

## What existing pages notice

Listed in `CHANGELOG.md`; the ones that can change what a form shows or accepts:

- Actions have no effect on readonly data (declared, calculated or inherited) and log a warning.
- Validation ignores nodes that are not relevant: forms may accept data they rejected before.
- Two kinds of `constraint` that were ignored now count (JSON instances; inner binds without `ref`):
  forms may reject data they accepted before.
- `fx-submission validate="true"` validates only the data submitted.
- Binds with value-dependent `ref` select anew when values change, so states that were stale are
  now current.
- New rows from `fx-insert`, `fx-append`, `fx-insertchild`, `fx-setattribute` show `required`,
  `readonly` and calculated values at the end of the action; `rebuild-done` is dispatched after such
  actions if the model has binds.
- Removed: static `FxBind.createModelItem()`, the `item[3]_1` style paths, `ModelItem.notify()`
  reaching the page directly (the page takes changesets).
- Outside code that called `model.takeChanges()` would starve the page: `fx-fore` is its only
  intended consumer.

- Actions without effect on readonly data include `fx-insert` without `ref` and `context` on
  `create-nodes` forms, and attributes of the submitted root which are not relevant are not sent.

## Before merging and releasing

- **Try real pages.** Build the branch (`npm run build`) and run applications against `dist/fore.js`.
  Tests and demos do not cover everything pages do. Look first at pages which insert or delete rows,
  which declare `readonly` and write with actions, which have constraints on JSON instances or on
  inner binds without `ref`, and at large forms.
- **Check the behaviour changes** above and in `CHANGELOG.md` (*Unreleased*): several change what an
  existing form shows or accepts.
- **Choose the version accordingly.** A public method is removed (`FxBind.createModelItem()`) and
  forms may behave differently, so a major release (6.0.0, from 5.2.0) is suggested rather than a
  minor one.
- **Merge into `dev` after review** of the pull request by a second person.

## What is not done

- `fx-insert` still places nodes itself (repeat index, templates, create-nodes); the model's
  `insert()` has its own placement. Page actions do not build the plain definitions yet.
- Not in the model: `fx-var`, `event()`, undo, custom function libraries.
- Not covered by the properties: `initial`, expressions depending on more than the instances
  (`now()`, host functions), cycles (rejected), a few JSON
  expression shapes (see `model-semantics.md`).
- Repeats add and remove rows from the `insert` and `deleted` events, which page authors may also
  listen to, and since the model reports `restructured` in its changesets, also when nodes came or
  went without those events (a submission, a script, `model.deleteNodes()`). The events handlers
  still do the work for the actions (index handling, windows); only repeats whose nodeset differs
  from their rows are refreshed on `restructured`.
- The selection of all binds is evaluated again after insert and delete (see performance).
- A calculated node stays readonly even with `readonly="false()"`, which XForms 2.0 (Fore's
  reference, though not final) allows to override.
- Validation by `fore-server` is a later step; the Node example shows what it will call.
- Demos of the model without markup: `demo/headless-model.html`, and in Node `demo/headless-model-node.html`.

## Verifying it yourself

```bash
npm test                    # browser tests, 1214
npm run test:model          # model in Node, incl. property tests
FC_RUNS=20000 FC_SEED=random npm run test:model     # search further
npx cypress run             # with `npx vite --port 8090` running
node examples/node-validation/server.js
```

Where to read: `src/model/` (start with `changeset.js` and `create-model.js`),
`test-node/` (model tests, `model-properties.test.js`), `src/fx-fore.js` (`_takeModelChanges`),
`tools/debug/fx-debugger.js` (Changes tab).
