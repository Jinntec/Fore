# fore-tree.json — how it is made and maintained

`src/fore-tree.json` is the machine-readable grammar of Fore's `fx-*` vocabulary: which elements exist, which
attributes they take, what may contain what. It ships with the npm package. Consumers:

- `demo/fore-codemirror/src/fore-html-mode.js` — completion and linting in the CodeMirror editor (and the playground)
- the fore-skills repo, when it regenerates its element reference

The file has two kinds of content, made in two different ways:

| Section | Made by | Validated against |
|---|---|---|
| `macros`, `attrGroups`, `htmlGlobalAttrs`, `tree`, `exceptions` | **by hand** | Fore source + demos |
| `docs` | **generated** by `npm run docs:tree` | nothing — tooltip text only |

## 1. The hand-curated grammar

### `tree` — one entry per element

```json
"fx-setvalue": {
  "inherits": ["foreElement", "action"],
  "attrs": { "ref": null, "value": null },
  "children": ["ACTION-ELEMENTS", "fx-var"],
  "requiredAttrs": { "all": ["ref"], "severity": "error" },
  "note": "throws \"fx-setvalue must specify a 'ref' attribute\" - src/actions/fx-setvalue.js:40."
}
```

| Key | Meaning |
|---|---|
| `attrs` | `{ name: null \| [enum values] }`. Only the element's own attributes. |
| `inherits` | Names of `attrGroups` whose attributes the element also takes. |
| `children` | Literal tag names and/or macro names. Containment is positional: a tag is legal exactly where it is listed (directly or via a macro) under its nearest *tracked* ancestor (an `fx-*` tag or an fx-repeat `<template>`); plain HTML wrappers in between are skipped. Anything not listed is invalid — there is no deny list. |
| `requiredChildren` | Children that must be present somewhere in the subtree (e.g. `fx-repeat` → `template`). |
| `requiredAttrs` | `{ all: [...], anyOf: [...], severity }`. `"error"` if the element's code throws / logs an error / dispatches `error` without it; `"warning"` if it silently does nothing useful. Only add it where the element is really broken without the attribute. |
| `unique` | Children allowed at most once, because the parent only looks up the first (`querySelector`). |
| `authorable: false` | Real tag, but generated at runtime or base-class-only (`fx-repeatitem`, `fx-repeat-attributes`, `fx-abstract-control`); writing it literally is an error. |
| `note` | Free text: the evidence for the rule, ideally with `file:line`. |

The full attribute set of an element = its `attrs` + the attrs of each group in `inherits` + `htmlGlobalAttrs`
(exact `names` and `prefixes` such as `data-`, `aria-`).

### Other sections

- **`macros`** — named child lists: `ACTION-ELEMENTS`, `UI-ELEMENTS`, and `HTML-ELEMENTS` (wildcard, documentation only).
- **`attrGroups`** — attributes shared by many elements, declared once: `foreElement` (ForeElementMixin: `ref`, `context`,
  `value`) and `action` (AbstractAction: `event`, `if`, `while`, `iterate`, `delay`, `target`, `phase`, `propagate`,
  `default-action`).
- **`exceptions`** — rules position cannot express. Currently only `fx-repeat-ref`, which needs the literal ancestor
  path `template > fx-repeat` because `<template>` is also used outside Fore.
- **`_comment`** — rationale and history. Keep it in sync when a rule changes for a non-obvious reason.

### Where the facts come from

Every rule must be backed by the source, not by the docs:

- **Attributes** — the class's `observedAttributes`, `getAttribute`/`hasAttribute` reads, and the mixins it uses.
  Use the HTML attribute name (kebab-case), not the JS property name.
- **Enums** — only where the code really compares against a fixed set of values.
- **Children** — what the element queries or processes (`querySelector`, child iteration, slots), widened by real usage
  in `demo/`.
- **Required** — what throws or no-ops without it (see severity above).

### Adding or changing an element

1. Add/edit its entry in `tree` — `inherits`, `attrs`, `children`, any `required*`/`unique`, and a `note` with the evidence.
2. If it is an action or UI element, add it to `ACTION-ELEMENTS` / `UI-ELEMENTS` so it is allowed wherever those are.
3. If it may only appear inside specific elements, add it to those elements' `children` instead.
4. Run `npm run docs:tree` (see below) and check the coverage line.
5. Rebuild the editor bundle: `cd demo/fore-codemirror && npm run build`.
6. Check that the demos that use the element still lint clean in the playground.

## 2. The generated `docs` block

```
npm run docs:tree                                  # reads ../fore-skills/reference.md
node scripts/build-tree-docs.mjs path/to/reference.md
```

`scripts/build-tree-docs.mjs` parses the fore-skills element reference (`## \`<fx-…>\`` sections, their first paragraph,
and their `### Attributes` tables, plus the `### Shared … attributes` tables) and writes:

```json
"docs": {
  "shared": { "ref": "…" },
  "tags": { "fx-submission": { "description": "…", "attrs": { "url": "…" } } }
}
```

`scripts/tree-docs-extra.json` holds hand-written entries for what the reference does not document yet; they win over
the generated text. Prefer fixing the reference — the extras are a stopgap.

The script only replaces `docs`; it never touches the grammar. It prints how many grammar attributes have a
description, so missing docs show up.

Never edit `docs` by hand — the next run overwrites it.
