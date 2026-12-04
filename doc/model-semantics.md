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
| `validate(scope)` | validate, `valid` is `true` if every constraint holds and nothing required is empty |
| `item(ref)` | the item of a node, set up if no bind selects the node |

- Readonly data cannot be written to, as in XForms: only `calculate` writes to it. The attempt is
  listed in `errors`. This holds for calculated nodes, declared `readonly` and what inherits it.
- What binds select may depend on values (`item[price > 10]`). Whenever a written or calculated
  value changes what a bind selects, the model selects anew. If that does not settle after 10
  rounds, `errors` says so (`fx-model` logs a warning).

## Properties
Checked with generated binds and sequences of writes (`test-node/model-properties.test.js` for XML,
`model-json-properties.test.js` for JSON):

1. **Incremental equals full.** After any sequence of writes, data, values, states, the alerts of
   invalid items and the result of `validate()` are those of a model newly set up on the current
   data.
2. **Changesets are complete.** Applying the changesets, in order, to what a client read after set up
   gives the values and states of the model.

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
- `structure`: `add`, with the value, for an item which appeared because binds select anew (its
  states are the defaults until listed), `remove` for an item whose node left its instance. A node no bind selects any more
  keeps its item, without facets.
- `errors`: `{expr, message}`.

An item a client asks for with `item()` has the states read from it then; changes are reported from
those on.

## Not covered by the properties
- Inserting and deleting nodes: no operation of the model yet (stage 4).
- `initial`: it is written once, so a newly set up model may differ.
- Expressions which depend on more than the instances (`now()`, random numbers, host functions).
- Definitions with cycles, which are rejected.
- Several instances, namespaces and `type`: not generated.
- JSON: an expression reading the content of a whole object or array (eg. comparing it) is not
  followed when a member changes. Plain paths like `../name` work on their own, not inside a larger
  expression.

## Where `fx-model` differs
These are pinned in `test/model-recalculation.test.js`; changing them changes what existing forms
show.

- Actions have no effect on readonly data and log a warning (`test/actions-readonly.test.js`). A
  script writing to a model item or to the instance document is not stopped. Inside a block of
  actions, `readonly` is the one of the last recalculation.
- A calculated node stays readonly even if a bind says `readonly="false()"`, which XForms allows.
- The page has insert, delete, `fx-var` and undo, which these properties say nothing about.
