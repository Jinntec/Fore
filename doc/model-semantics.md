# What the model computes

This describes the model without a page (`createModel()`, `src/model/`). `fx-model` shares its
computing; where it differs is listed at the end.

## State
- **Instances:** XML documents or JSON values. They are the only data.
- **Binds:** each selects nodes with `ref` and declares facets for them. An inner bind selects
  relative to the nodes of the outer one; one without `ref` declares facets of the outer one.
- **Model items:** one per node a bind selects, or a client asked for. It has a value (the node's)
  and the states `relevant`, `readonly`, `required` and `valid`.

## Facets
| Facet | Meaning | Several binds on one node |
|---|---|---|
| `calculate` | the value is the result of the expression; the node is `readonly` | the first |
| `initial` | written once, when the node's item is set up | the first |
| `relevant` | default `true`; `false` also if the parent is not relevant | all have to be true |
| `readonly` | default `false`; `true` also if the parent is readonly | one is enough |
| `required` | default `false`; a required empty value is invalid | one is enough |
| `constraint` | default `true`; the item's `valid` state | all have to be true |
| `whitespace` | rewrites the value before anything is computed from it | the first |

An expression which fails counts as `false`, a failing `calculate` yields an empty value. Failures
are listed in `errors`.

## Operations
| Operation | What it does |
|---|---|
| set up | select, initialise, calculate, validate |
| `setValue(ref, value)` | write, then recalculate what depends on the node, then validate |
| `validate(scope)` | validate, `valid` is `true` if every constraint holds and nothing required is empty. Nodes which are not relevant do not count, as in XForms |
| `insert({ref, origin, at, position, context, keepValues})` | insert a copy of `origin` (or of the last node `ref` selects, emptied unless `keepValues`) before or after a node, or into `context` if `ref` selects nothing; JSON: into an array, `origin` is a value. New nodes get the facets of the binds selecting them |
| `delete(ref)` | remove the nodes `ref` selects, not the root of an instance. Readonly ones stay and are listed in `errors` |
| `run(actions, {context, detail})` | run a block of actions, then update once, see below |
| `item(ref)` | the item of a node, set up if no bind selects the node |

- Readonly data cannot be written to, as in XForms: only `calculate` writes to it. The attempt is
  listed in `errors`. This holds for calculated nodes, declared `readonly` and what inherits it.
- What binds select may depend on values (`item[price > 10]`). Whenever a written or calculated
  value changes what a bind selects, the model selects anew. If that does not settle after 10
  rounds, `errors` says so (`fx-model` logs a warning).

## Actions
`run()` takes plain definitions, see `src/model/actions.js`: `setvalue`, `toggleboolean`,
`setattribute`, `insert`, `delete`, `action` (a block), and `message` and `load`. Every action may
have `context`, `if`, `while` and `iterate`, and expressions are evaluated at the action's context.

- **One update cycle at the end.** Each action sees the data the ones before it left, but `readonly`
  and calculated values are those of the last update, as on a page. Nodes inserted by a block get their
  binds' facets at its end.
- **Failures are listed in `errors`, the actions after the failing one still run.** Writing to
  readonly data is such a failure, a ref which selects nothing is none: nothing happens. A `while`
  which does not end in 10000 rounds is stopped.
- **`effects`** lists what a page would show or do outside the model, in order: `message`
  (`{level, text}`) and `load` (`{url}`). The model does none of it.
- `detail` gives the expressions variables, as the detail of the event which triggers the actions.

## Submissions
`createModel({..., submissions: {id: {...}}}, {http, storage, xmlDom})`, see
`src/model/submission.js`. `send` waits for an answer, so it needs `runAsync(actions)` (or
`submit(id)`); `run()` lists it in `errors`. Network and storage are handed in as functions, the
model has no `fetch` of its own.

- The data sent is the data as the actions before left it, and what is sent is validated first: only
  that data (not for `get`). If it is invalid, nothing is sent and the submission fails with
  `status` 0.
- Nonrelevant nodes are left out (`nonrelevant`: `remove`, `keep`, `empty`). Empty attributes too.
- `replace: 'instance'` swaps an instance for the answer, or a node of it (`targetref`, `into`).
  The items of the old data are removed, binds select anew and the changeset says so. `none` is the
  default; `redirect` is an effect (`load`); everything else needs a page and fails.
- A failed submission (validation, status outside 200-399, adapter error) is listed in `errors`
  and runs its `error` actions with `status` and `message` as variables; `done` runs after an answer.
- Like the actions of a block, `done` and `error` run before the single update at the end.

`model.validate()` also returns `invalid`: the items whose constraint fails or which are required and
empty, with their alerts. `examples/node-validation` is a server checking received data with it.

## Properties
Checked with generated binds and sequences of writes (`test-node/model-properties.test.js` for XML,
`model-json-properties.test.js` for JSON):

1. **Incremental equals full.** After any sequence of writes, inserts, deletes and blocks of actions, data, values, states, the alerts of
   invalid items and the result of `validate()` are those of a model newly set up on the current
   data.
2. **Changesets are complete.** Applying the changesets, in order, to what a client read after set up
   gives the values and states of the model. Nodes a client never asked for are read from the model.

The build runs 300 cases per property with a fixed seed. To search further:

```bash
FC_RUNS=20000 FC_SEED=random npm run test:model
```

This is testing, not proof: it speaks for what the generators produce.

## Changesets
The model calls nobody: its client takes the changes. On a page that is `fx-fore`, which refreshes
from them and passes them on in `refresh-done`.

- `items`, `removed`: the model items behind the entries below.
- `values`: `{path, old, new}` for items whose value differs.
- `states`: `{path, relevant, readonly, required, valid}` for items whose states differ from the ones
  last reported, including those which inherit from an ancestor. These are the effective states.
- `structure`: what happened to items, applied in this order: `remove`, for an item whose node left
  its instance (with the path it had); `move` (`from`, `path`) for an item whose path changed because
  nodes were inserted or deleted before it, all moves at once as one may take the place of another;
  `add`, with the value, for an item which appeared (its states are the defaults until listed). `values`
  and `states` use the new paths. A node no bind selects any more keeps its item, without facets.
  Moves and removals are reported for items the client knows: those it asked for, and those listed
  before. An item the model made for an operation, which the client had not asked for, is listed in
  `add` if the changeset mentions it (a value written, states changed).
- `errors`: `{expr, message}`.

An item a client asks for with `item()` has the states read from it then; changes are reported from
those on.

## Several instances and namespaces
`test-node/model-instances-properties.test.js` checks the two properties for a model of two instances,
with facets reading across them and nodes inserted and deleted in both, in two worlds: plain, and
with namespaces (a default namespace, a prefixed element, an instance of another namespace).

- An expression resolves unprefixed names with the default namespace of the one instance it names
  with `instance()`, otherwise with the `defaultNamespace` of the model. Names from two namespaces in
  one expression therefore need prefixes (`namespaces` option).

## After nodes came or went
`insert` and `delete` rebuild what the binds select, then compute again only: the facets of items which
are new or got other binds, facets which read the list of children of a node nodes were added to or
removed from (the dependency graph notes these reads, `structureReaders()`), and facets whose reads
depend on values (`[`, `if`, `and`, ...), and facets which can change without a node they read
changing (`index()`, `depends()`, `event()`, `now()`, `random()`, variables, functions with a prefix
of their own). Others keep their states. Everything is computed if the callers do not say where
nodes came or went, with `whitespace`, with binds selecting by values, on JSON, and if a model
variable changed.

`initial` is not applied to a node a client wrote to before the update which gives the node its bind.

## Changes of structure in a changeset
`structure` lists model items (`add`, `remove`, `move`). Nodes without a model item (no bind selects
them, nobody asked for them) are not in it, so a changeset also carries `restructured`: true if nodes
were inserted, removed or moved. The page uses it to find the repeats whose rows no longer match their
nodeset.

## Not covered by the properties
- `initial`: it is written once, so a newly set up model may differ.
- Expressions which depend on more than the instances (`now()`, random numbers, host functions).
- Definitions with cycles, which are rejected.
- `type`: not generated. Several instances and namespaces are, see below.
- JSON: an expression reading the content of a whole object or array (eg. comparing it) is not
  followed when a member changes. Plain paths like `../name` work on their own, not inside a larger
  expression.

## Where `fx-model` differs
These are pinned in `test/model-recalculation.test.js`; changing them changes what existing forms
show.

- Actions have no effect on readonly data and log a warning (`test/actions-readonly.test.js`). A
  script writing to a model item or to the instance document is not stopped. Inside a block of
  actions, `readonly` is the one of the last recalculation.
- A calculated node stays readonly even if a bind says `readonly="false()"`. XForms 2.0 allows the override; Fore takes XForms 2.0 as its reference, although the specification is not final.
- The page has `fx-var` and undo, which these properties say nothing about. `fx-delete` uses the
  model's deletion; `fx-insert` still places nodes itself (repeat index, templates, create-nodes) and
  only tells the model that the structure changed.
