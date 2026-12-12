# Tiny City — reusable Fore authoring patterns

Techniques found while building Tiny City that apply to any Fore page. They are kept apart from the
application's own decisions (TINY-CITY.md), the progress report (PROGRESS.md) and the Fore defects
(FORE-ISSUES.md). Each entry says what it is, when to use it, and what was measured or verified.

## 1. External SVG sprites with `<use>`, named by data

**Use when** a repeat or template must draw one of many small graphics chosen by data (tiles, icons,
status marks).

```html
<!-- assets/tiles.svg: one <symbol> per graphic -->
<svg xmlns="http://www.w3.org/2000/svg">
  <symbol id="house" viewBox="0 0 64 64">…</symbol>
  <symbol id="road-10" viewBox="0 0 64 64">…</symbol>
</svg>

<!-- in a repeat template -->
<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
  <use href="assets/tiles.svg#{instance('catalog')/building[@type = current-type]/@sprite}"></use>
</svg>
```

- **The data names the graphic** (`sprite="house"` in the catalogue). No CSS rule per type, one file to cache,
  crisp at any size, no scaling seams.
- **Why not a CSS background sheet:** neighbouring cells bleed into a tile at fractional sizes, and every
  graphic needs a computed position. **Why not `<img src="{…}">`:** see the next point.
- **Premature resource requests (FORE-ISSUES #12).** An element in a template exists, with its literal
  attribute, before Fore evaluates the expression. For `<img src="{…}">` the browser may request the
  unevaluated URL. For `<use href="file.svg#{…}">` the unevaluated and the evaluated values name the **same
  file** and differ only in the fragment, which is never sent, so no wrong request happens. Verified in
  Chromium by the Phase 5 Cypress test: no request other than the page's own files and `tiles.svg`, no failed
  request, nothing to another origin. This is **verified for this case only**; the `<img>` hazard itself is
  still unverified by execution.
- Same-origin only. Firefox and Safari are release acceptance criteria (TINY-CITY.md).
- Generate the sprite file from a script when the art is code-drawn (`tools/sprites/build-sprites.mjs`); the
  page never loads the script.

## 2. A neighbour mask in a template, from one shared key list

**Use when** a cell's appearance depends on its neighbours (connected roads, walls, water edges).

- Compute **one** derived key list in the model, for example `' 3,3 4,3 4,4 '` (`stats/road-tiles`), and let
  each cell test its four neighbours with `contains($list, concat(' ', x, ',', y - 1, ' '))`. Add `1`, `2`,
  `4`, `8` for north, east, south, west and name the graphic `sprite-<mask>` (16 variants).
- **Do not scan the map per cell.** Every cell then depends on every cell and every action re-evaluates all of
  them: +230 ms per action in a 12 × 12 map (300 to 530 ms). The shared list: about 385 ms.
- Known limit: the shared list changes as one value, so every expression that reads it is invalidated although
  at most five cells change. Recorded as a Fore use case (FORE-ISSUES.md, *Possible future enhancements*).

## 3. Hoist sequences out of predicates

A predicate that contains a sequence expression (`some $r in …/tile[…] satisfies …`) re-evaluates it once per
candidate. Hoist it into a `let` or into a shared derived node: 11× faster for the hoisted `let`, faster again
for the shared node (PROGRESS.md, Phase 3).

## 4. Read every input on an always-evaluated path

Dependencies are collected at rebuild. An `if` branch that skips a read leaves that read untracked
(FORE-ISSUES #5b). Bind every input in a `let` first, then decide with arithmetic or `if` on the values.

## 5. A native modal `<dialog>` with `fx-show` and `fx-hide`

A confirmation needs no JavaScript: a trigger with `<fx-show dialog="id">`, a `<dialog id="id">` inside the
`fx-fore`, and `<fx-hide dialog="id">` in its buttons. The browser provides the focus trap, Esc, the backdrop
and `:modal`. Put the destructive action in a trigger of its own, after the explicit confirmation.

## 6. Native skip links

`<a href="#map-title">` plus a heading with `tabindex="-1"` skips a large widget (144 tab stops) without
JavaScript. Keep the DOM order equal to the reading and tab order and move panels with CSS grid areas.

## 7. State that must not be announced

Statistics recalculate constantly; announcing them would flood a screen reader. Only action outcomes go into
one `role="status"` region. Items that should interrupt (a confirmed dead end) use `role="alert"` on an element
that is shown and hidden with `display`.

## 8. Untrusted input: stage, judge by derivation, then copy

An incoming document (file, browser storage) never replaces authoritative state directly. It is put into a
transient staging instance; `fx-bind` calculates on that instance name the first broken rule (`error`) and
a `valid` flag; the UI shows a preview or the reason; and one guarded action (`if="… = 1"`) copies the
parts with `fx-replace`. Rejection therefore costs nothing: no state was touched, and the same rules run in
unit tests by writing a document into the staging node. `fx-upload` appends the parsed XML under the node
it is bound to; for browser storage use `<fx-submission method="get" instance="import" into="file"
replace="instance">`, which appends the stored root there. Read every input of the rule chain in a `let`
first (§4), and use nested `if` rather than `and` before a cast.
Keep editing, judging and applying as separate user actions: inside one action chain the derived
judgement is not yet recalculated. The same stage serves an editor (a `draft` copy of the rules).

## 9. A view as one derived string, and bars without elements

A switchable map view is one `fx-bind` that returns `' x,y:value|level '` entries for the active view and
`''` otherwise; each tile looks its own key up (as in §2), shows the value as text and sets the level as an
attribute. The computation runs once; the lookups still cost one template evaluation per tile and
expression, so keep the number of per-tile expressions small.

A small bar chart needs no element per bar: derive the points of a CSS `clip-path: polygon(…)` from the
data and set it on one `div` (an invalid, not yet evaluated value is silently ignored, unlike an SVG `d`
attribute). Nothing becomes focusable; give the numbers as text next to it.
