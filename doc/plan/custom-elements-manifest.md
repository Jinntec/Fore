# Plan: Custom Elements Manifest for Fore

Status: proposed (2026-12-10)

## Goal

Publish a [Custom Elements Manifest](https://github.com/webcomponents/custom-elements-manifest) (`custom-elements.json`)
for all `fx-*` elements, so standard tooling picks up Fore's vocabulary:

- VS Code custom HTML data and JetBrains web-types → completion and hover docs for `fx-*` in plain HTML files
- api-viewer / Storybook and similar tools
- discovery through the `"customElements"` field in `package.json`

## Constraints

1. **CEM cannot hold the grammar.** It describes attributes, properties, events, slots and CSS parts per element, but has
   no containment model. `children`, macros, `requiredChildren`, `requiredAttrs`, `unique`, `authorable` and
   `exceptions` from `src/fore-tree.json` have no place in it. The CodeMirror linter depends on exactly those.
2. **Analyzing the source would give poor results today.** Only ~10 of ~69 elements have `@attr` JSDoc. The current
   wca output (`npm run docs` → `fore-elements.json`) shows the failure mode: JS property names (`valueAttr`, `ifExpr`,
   `defaultAction`) instead of the real attributes (`value`, `if`, `default-action`). `@custom-elements-manifest/analyzer`
   would do the same.

So `src/fore-tree.json` stays the source of truth (see `src/fore-tree.md`); CEM is generated from it.

## Phase 1 — generate CEM from fore-tree.json

1. `scripts/build-cem.mjs`, run via `npm run docs:cem`, writes `custom-elements.json`:
   - one `module` / declaration per `tree` entry, skipping `authorable: false` and plain HTML (`template`)
   - `attributes` = own `attrs` + those of every `inherits` group; enum values become union types (`'xml' | 'json'`)
   - descriptions from `docs.tags[tag]` / `docs.shared`
   - module `path` from the source file that calls `customElements.define` for the tag
   - grammar carried along as extension fields (e.g. `x-fore-children`, `x-fore-required-attrs`) that other tools ignore
2. Add `"customElements": "custom-elements.json"` to `package.json` and include the file in the published `files`.
3. Validate the output against the CEM JSON schema in the script or a unit test.
4. Generate editor data from it (`custom-element-vs-code-integration`, `custom-element-jet-brains-integration`) and
   check completion in a demo page.

## Phase 2 — replace the wca output

1. Point `demo/api.html` at `custom-elements.json` instead of `fore-elements.json` (adapt its bindings to the CEM shape).
2. Remove the wca `docs` script, `fore-elements.json` and the `web-component-analyzer` dev dependency.
3. Check whether `element-def.json` is still used (only a TODO in `acid_dom.js` refers to it); remove it if not.

## Phase 3 (optional, long-term) — docs next to the code

Invert the flow: add `@attr`, `@fires`, `@slot` JSDoc to every element, generate CEM with
`@custom-elements-manifest/analyzer`, and derive the attribute part and `docs` of fore-tree.json from it. Only the
containment grammar stays hand-written. Cleaner, but a lot of annotation work; Phase 1 does not block it.

## Open questions

- Should events (`@fires`) be added to fore-tree.json in Phase 1 so CEM can list them, or wait for Phase 3?
- Where should `custom-elements.json` live — repo root (convention) or `dist/`?
