# DOM-independent model with changesets

## Context
Goal: a model that runs on its own, with a simpler API and easier testing, and as the first part of Fore whose correctness can be asserted. This takes up the earlier idea as you summarised it (I could not find a record of that discussion on disk): make the model independent of the DOM and let it report changesets.

"DOM-independent" here means independent of the page: custom elements, widgets, events and `document`. XML instance data still needs an XML DOM, which is injected (native in the browser, a library such as slimdom in Node).

## API sketch
```js
const model = createModel(definition, { xmlDom, functions, clock });

const changes = model.setValue('$default/order/qty', 3);
// { values:   [{ path, old, new }],
//   states:   [{ path, relevant, readonly, required, valid }],
//   structure:[{ type: 'insert' | 'delete' | 'replace', path }],
//   errors:   [] }
```
- Every operation returns one changeset and has no other effect on the client.
- The UI applies changesets; the model never calls into it.
- Tests become: definition and data in, operation, expected changeset out. No page, no waiting for events.
- Changesets can be logged, replayed, sent to a server and used for undo.

## What has to change
| Today | Target |
|---|---|
| `ModelItem.notify`, `fore.addToBatchedNotifications` | entries in the changeset |
| `fx-bind`/`fx-model` elements are definition and engine | elements parse into a plain definition |
| `FxBind.createModelItem(ref, node, boundElement)`, `FxModel.lazyCreateModelItem`, `src/ui/repeat-base.js` | one model call, such as `model.item(path)` |
| `revalidate` reads `fx-control` widgets | the UI passes native validity in |
| `updateModel()` calls `async recalculate()` without `await` | synchronous cycle; events dispatched by the adapter |
| `src/xpath-evaluation.js` finds instances through the page | instance and function lookup injected |

Starting points that are already close: `src/dep_graph.js`, `src/modelitem.js`, `src/DependencyNotifyingDomFacade.js`.

## Stages (Fore keeps working after each step)
**1. Changesets inside today's code**
1. Record model state and event order for existing tests and demos as a baseline.
2. Collect all model-to-UI notifications into a changeset and let the refresh consume it. This is testable before anything moves.

**2. Cut the DOM dependency**

3. Plain definition and a single ModelItem API.
4. Move the core to `src/model/`, lint against UI imports, run its tests in Node.

**3. Assert correctness**

5. Write down the semantics; `fast-check` over operation sequences; applying incremental changesets must give the same state as a full recalculation.

**4. Full runtime (later, same API)**

6. Actions and submissions run against the model; HTTP and storage injected; UI effects (message, confirm, load, focus) requested from the host.
7. Server uses, such as second-level validation.

## Open design points
- Actions placed in controls and repeats take context from the UI; the client has to pass context node and repeat index.
- How lazily referenced nodes (bound in UI without `fx-bind`) appear in changesets.
- XML first, JSON lenses later, with the same changeset format.

## Execution: run this plan as a goal
You asked for autonomous execution, with commits and pushes as needed. This applies to this work only.

**Allowed without asking:** create `model-changesets` from `dev`, edit files, run builds and tests, commit, push that branch to `origin`.

**Not done without asking:** merging or pushing to `dev` or `master`, opening a pull request, force-pushing, releasing or publishing packages.

**Commits:** small, one per working step, without Claude attribution (your global instructions).

## Order of work
1. Create the branch; commit this plan as `doc/model-changesets-plan.md`; push.
2. Spike in `spike/model/` (Node, existing graph and ModelItem code, changeset for a value change). Record blockers and revise the plan.
3. Stages 1, 2 and 3, then stage 4 (actions, submissions, server use).
4. After each step: update the plan file with status, run `npm test`, commit, push. Run `npx cypress run` at the end of each stage.

## Working rules
- Fix underlying flaws before building on them.
- A step is committed only when its tests pass. Failures that already exist on `dev` are recorded first and reported as such.
- Open design points: I decide, and record the decision and its reason in the plan file.
- I stop and report only if a decision would break behaviour for existing Fore pages, or the spike shows the approach does not hold.

## Goal is reached when
- The model in `src/model/` imports nothing from the UI and its tests run in Node.
- Every model operation returns a changeset, and the browser UI is driven by it.
- Property tests show that applying changesets equals a full recalculation.
- Actions and submissions run headless with injected adapters; a Node example validates received data.
- `npm test` and `npx cypress run` pass, and the branch is pushed.

## Verification
The spike's changeset matches what the browser computes for the same form. Later stages: `npm test` and `npx cypress run` stay green and match the baseline.

## Status

| Step | State |
|---|---|
| Branch and plan | done |
| Spike | done, approach holds |
| Stage 1.1 baseline | done (`test/model-baseline.test.js`, forms inline in the test; demos not covered) |
| Stage 1.2 changesets in today's code | done (`src/model/changeset.js`); `npm test` 1144 passed, Cypress 178 passed and 1 skipped |
| Stage 2: graph construction in `src/model/` | done; `npm test` 1149 passed, `npm run test:model` 12 passed, Cypress 178 passed and 1 skipped |
| Stage 2: explicit XPath evaluation context | done (`src/model/xpath.js`); `npm test` 1149 passed, `npm run test:model` 25 passed, Cypress 178 passed and 1 skipped |
| Stage 2: model items, compute, model without a page | done (`src/model/model-state.js`, `create-model.js`); `npm test` 1151 passed, `npm run test:model` 38 passed, Cypress 178 passed and 1 skipped |
| Ignored constraints | done; `npm test` 1155 passed, `npm run test:model` 41 passed, Cypress 178 passed and 1 skipped |
| Stage 3: semantics and property tests | done (`doc/model-semantics.md`); `npm test` 1162 passed, `npm run test:model` 46 passed, Cypress 178 passed and 1 skipped; 20000 random cases per property passed |
| Actions leave readonly data alone | done (your decision), demos adjusted; `npm test` 1170 passed, `npm run test:model` 47 passed, Cypress 178 passed and 1 skipped |
| Binds select anew whenever values change what they select | done (your decision); `npm test` 1173 passed, `npm run test:model` 48 passed, Cypress 178 passed and 1 skipped |
| Items follow their nodes on rebuild | done |
| Rest of stage 2: one way to create model items | done; `npm test` 1178 passed, `npm run test:model` 48 passed, Cypress 178 passed and 1 skipped |
| Rest of stage 2: page driven by the changeset | done; `npm test` 1178 passed, `npm run test:model` 48 passed, Cypress 178 passed and 1 skipped; 3000 random cases per property passed |
| Stage 4a: insert and delete in the model | done (`insert()`, `delete()`, shared `deleteNodes()`, `move` in `structure`); `npm test` 1178 passed, `npm run test:model` 58 passed; properties extended with inserts and deletes for XML and JSON |
| Stage 4b: action runner (`src/model/actions.js`, `model.run()`) | done; `npm test` 1179 passed, `npm run test:model` 69 passed; properties extended with blocks of actions |
| Stage 4b: submissions with injected adapters (`src/model/submission.js`), Node validation example (`examples/node-validation`), `src/model/index.js` | done; `npm test` 1179 passed, `npm run test:model` 86 passed; properties extended with instances replaced by answers |
| Not in this goal | `fx-var`, `event()`, undo, custom function libraries in the model; packaging `src/model` as an entry of the npm package; nonrelevant nodes are validated (page and model alike) |

Baseline of `dev` (2026-12-04): `npm test` 122 files passed, 1 skipped; 1135 tests passed, 26 skipped.

## Spike result (`spike/model/`)
A form with `constraint`, `required`, `calculate` and `relevant` runs in Node with `dep_graph.js`,
`ModelItem`, `DependencyNotifyingDomFacade` and the XPath layer, and returns a changeset for a value
change. The same form in real Fore (Chrome) computes the same states.

```bash
(cd spike/model && npm ci)
npx vitest run -c spike/model/vitest.config.js          # Node
npx vitest run -c spike/model/vitest.browser.config.js  # real Fore in Chrome
```

### Blockers found
1. ~~`xpath-evaluation.js` needs `DOMParser` at import time, `Node` and `XMLSerializer` when
   evaluating~~ (resolved).
2. ~~The XPath layer evaluates XPath on the "form element", so a caller has to provide a DOM
   node~~ (resolved: `createEvaluationContext()`).
3. ~~Model items and computing live in the elements~~ (resolved): both `fx-model` and
   `createModel()` build on `src/model/model-state.js`. `fx-bind` and `fx-instance` remain the
   page's way to define binds and load data.
4. Extension-less relative imports and `fontoxpath` named imports work under Vite, not in plain Node.

### Defects found and fixed on this branch (all exist on `dev`)
- Collecting the references of an expression reported errors for values not calculated yet.
- Dependencies were collected once: after an expression took another branch (`if`, `and`, `or`,
  predicates), a computed facet kept a stale value until the next rebuild.
- A `calculate` selecting a node wrote `[object HTMLElement]`.

Covered by `test/model-calculate-dependencies.test.js`. `npm test` 1149 passed, Cypress 178 passed
and 1 skipped.

Remaining gap: dependencies are collected again only for expressions that look value-dependent
(`readsDependOnValues` in `src/model/bind-graph.js`). An evaluation that stops with an error before reading everything is
not covered. The property tests of stage 3 have to look for this.

A `required` bind on a JSON instance ended in a TypeError in `revalidate()`, and the form never
became ready (fixed, `test/model-json-required.test.js`).

### Fixed after your decision: forms may reject data they accepted before (noted in `CHANGELOG.md`)
- `constraint` on a JSON instance was never validated.
- A `constraint` written on an inner `fx-bind` without `ref` was not validated by `fx-model`, and
  such a bind overwrote `required` of the outer one. All constraints now have to be true, one
  `required` is enough (`test/model-declared-constraints.test.js`).
- Found while fixing this: expressions on JSON values `0`, `''` and `false` failed with "context is
  absent" (`test-node/json-falsy-context.test.js`).

Still open: `relevant` and `readonly` of such an inner bind only count if the outer bind declares
none. Combining them would change what forms show.

### Found by the property tests and fixed (stage 3)
On the page and without it (`test/model-recalculation.test.js`):
- A facet reading its own empty node, or one whose expression failed when dependencies were
  collected, was not computed again.
- JSON: `.`, plain paths (`../name`), lookups by position and in predicates were not followed.
- Several constraints on one node could end in a `Cyclic` error (an edge from a node to its
  constraint, which nothing used).
- Alerts of a node with several binds stayed narrowed after its constraints held.

Without a page only (`test-node/`):
- Changesets did not list inherited `relevant`/`readonly`, new items, or values written by
  `initial` and `whitespace`.
- Items kept facets of binds which no longer selected them.
- What binds select did not follow selected or calculated values, nor JSON instances.
- Calculated nodes could be written to; writing over element content left items behind.

### Page differences from a full recalculation, fixed after your decision
- A `ref` depending on values selected anew only if a value read but not selected was written. Now
  `fx-model` and `createModel()` share the reselection: each bind whose `ref` depends on values is
  asked on every recalculation whether it still selects the same nodes, and the model is rebuilt if
  not (at most 10 rounds). This evaluates those `ref`s once more per recalculation; it replaces
  watching the nodes they read, which could not see calculated values or JSON data.
- Found with it: a control kept `required` after its bind stopped selecting the node.

### Seen in the baseline, fixed with the single way to create model items
- A row added by `fx-insert` had no `required` state from its bind until a rebuild.
- After insert and delete, model item paths were not renumbered (`item[3]_1`).
- Underneath: a rebuild matched model items by path, not by node, and repeats created items with a
  bind found by comparing `ref` texts.

## Decisions
- The page is driven by changesets: `fx-model` no longer hands single changes to the form. `fx-fore`
  takes them when it refreshes, and again while working off what it collected. `ChangeRecorder` has
  no subscribers any more. A model has one consumer of its changes.
- Model items follow their nodes: a rebuild reuses them by node, by path only if the node is gone.
- Only the model creates model items. After nodes were inserted or removed, `structureChanged()`
  renumbers the paths at once and the next recalculation rebuilds, so once per block of actions (the
  deferred update of XForms), without creating missing nodes. Measured on a repeat with 1000 rows:
  insert about as before (~240ms), delete ~330ms instead of ~235ms. This needed counting sibling
  positions once per parent while a rebuild computes paths.
- Changes of model items are recorded by `ChangeRecorder`; `refresh()` takes the collected
  changeset and passes it in `refresh-done`.
- `values` lists values written through `ModelItem.value`. Structural changes by actions (insert,
  replace) are not in the changeset yet; only removals are. That comes with the single model API.
- `states` is relative to what was last reported. Inherited `relevant` and `readonly` are not
  expanded to descendants.
- `src/model/` takes plain bind definitions and a context (paths, instance ids, references). An
  `fx-bind` element satisfies the definition itself.
- `dep_graph.js` and `DependencyNotifyingDomFacade.js` stay where they are, so deep imports of the
  package keep working. `test-node/boundary.test.js` lists what `src/model/` may import.
- Model tests run in Node with `npm run test:model` (also in CI); `slimdom` is a new dev dependency.
- `fx-model` and the model without a page share their behaviour through a mixin
  (`withModelState`), so `fx-model` keeps its properties and methods.
- Computing and validating are synchronous; `fx-model.recalculate()` stays `async` only for its
  event.
- Revalidation takes what the widgets say about their values as an argument.
- `createModel()` writes values (`setValue`) and validates; inserting and deleting come with
  headless actions (stage 4). It has no `fx-var`, undo or custom function libraries yet.
- XPath is split: `src/model/xpath.js` evaluates against an evaluation context
  (`src/model/evaluation-context.js`); `src/xpath-evaluation.js` is the page adapter that turns an
  element into one, and keeps its exports, so callers are unchanged.
- Without a page, `event()`, `log()`, `logtree()`, `element()` and `fore-attr()` do not exist; they
  report an error. `event()` returns with headless actions (stage 4).
- Property tests run on the model without a page with a fixed seed (`fast-check`, new dev
  dependency); `FC_RUNS` and `FC_SEED=random` search further.
- Readonly data is only written by `calculate`: actions on the page and `setValue()` without it
  refuse (XForms 1.1, 6.1.2 and 10.2). Scripts writing to model items or documents are not stopped.
- Without a page, binds select anew until what they select holds (at most 10 rounds).
- Changesets list effective states, also of items which inherit them: a client does not need the
  instance tree to apply them. `structure` has `add` besides `remove`.
- Without a page, relative expressions belong to the context's `instanceId`; the page's lookup of
  namespaces through ancestor `ref`s has no counterpart.

### Decisions: insert and delete in the model
- `deleteNodes()` lives in the shared model state and `fx-delete` uses it, so there is one deletion.
  `fx-insert` keeps its own placement (repeat index, templates, create-nodes are page concerns); the
  model's `insert()` has the placement semantics of `ref`, `at`, `position`, `origin`, `context`.
  Merging them is part of 4b, when the actions run headless.
- Changesets got `move` entries: inserts and deletes renumber the paths of items, and a client keyed
  by path cannot follow otherwise. Reported for existing items only; a client reads the others.
- The random search found that after a JSON delete `parent.set()` replaces all sibling lenses and the
  items stayed on the stale ones when no bind re-selected them: items now follow their lens.

### Decisions: action runner
- Definitions are plain objects, not elements: `setvalue`, `toggleboolean`, `setattribute`, `insert`,
  `delete`, `action`, `message`, `load`, with `context`, `if`, `while`, `iterate`. The page's actions
  (events, repeat context, templates) stay as they are; they will be able to build definitions later.
- What a page does outside the model (message, load) is an entry of `effects` in the changeset, not a
  callback: the model still calls nobody.
- A block updates once at the end, like a page. `insert`'s `context` is the action's in-scope
  context, as in XForms: where it inserts if `ref` selects nothing.
- The property test found a bug in `fx-model` too: after several writes at once the subgraph was
  not ordered by dependencies between what depends on different items. Fixed in the shared compute,
  with a page test.
- Writing to a container replaces its children, then the model selects anew; it marks that the whole
  model has to be computed, which later writes of the same block no longer cancel.

### Decisions: submissions
- The runner is made of generators: one implementation serves `run()` (synchronous, `send` fails) and
  `runAsync()` (waits). The properties stay synchronous where they can.
- Adapters are options of `createModel()`: `http({url, method, headers, body})` answers
  `{status, headers, body}`; `storage`; `xmlDom.parseXml/serialize`. `httpFromFetch()` wraps `fetch`.
  The model does not know `fetch`, `localStorage`, `DOMParser` or `XMLSerializer` (it falls back to the
  last two only if they exist as globals).
- `replace` has `instance`, `none` and `redirect` (an effect). `all`, `target`, `download` change a
  page and fail with a message. Default `none`, where the page's default is `all`.
- Replacing an instance removes all its items and lets the binds select anew, instead of matching old
  items to new nodes: new data has no nodes in common with the old.
- Observation, not changed here: `validate` takes nonrelevant nodes into account, as the page does,
  though XForms leaves them out. The example avoids it.
