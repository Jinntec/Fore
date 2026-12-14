# Fore issues found by Tiny City

Defects, surprising behaviour and performance issues in Fore found while building Tiny City,
recorded separately from the game (maintainer decision, Phase 1). **Fore core was not changed.**
Each entry says how the demo works around it.

Checkout: `dev` at `4e600787` (Fore 5.3.0). Every finding was also checked against the unmerged
**`model-changesets`** branch at `a64cc40f` (see [Relation to model-changesets](#relation-to-model-changesets)).

**Branch `tiny-city` now merges `model-changesets` into `dev`** (merge `b352576b` plus the follow-up commit). On it, the #5 (×3) and #13 reproductions pass and are kept as plain regression tests, marked "fixed by model-changesets". The analysis below still describes `dev` `4e600787`, where they fail.

Executable reproductions are in [`test/tiny-city-fore-issues.test.js`](../../test/tiny-city-fore-issues.test.js):

- **Defects** are written as `it.fails`. Each states the expected behaviour and currently fails, so the suite reports it as an "expected fail". Once the defect is fixed it starts to fail: turn it into a plain `it` then. On `model-changesets` the three #5 tests and the #13 test do exactly that.
- **Current behaviour** that may be revisited is pinned with a plain `it`.
- Each `it.fails` was also run as a plain `it` to confirm it fails on its intended assertion, not on setup. That check was done on `dev` and on `model-changesets`.

| # | Issue | Kind | Severity for authors | Repro | On `model-changesets` | Demo workaround (on `dev`) |
|---|---|---|---|---|---|---|
| 1 | XPath `fx-function` with a numeric return type returns nothing | defect | medium | `it.fails` | **still present** | no `fx-function` for game rules |
| 2 | Nodes read inside an `fx-function` body are not dependency-tracked | defect | high (silent staleness) | `it.fails` | **still present** (custom function libraries are outside that goal) | no `fx-function` for game rules |
| 3 | `current()` is not implemented | defect | low | `it.fails` | **still present** | `let $t := . return …` |
| 4 | Inline `type="html"` instance vs. XML instance in a predicate matches nothing | defect | **high (silent)** | `it.fails` + passing contrast | **still present** | all instances are XML files |
| 5 | Dependencies are collected only at rebuild: a, b, c below | **correctness defect** (maintainer, Phase 2) | **high (silent staleness)** | 3 × `it.fails` on `dev`; regression tests on `tiny-city` | **fixed** (all three variants) | expressions read every input unconditionally |
| 6 | Undo snapshots every instance, UI state included | behaviour | medium (Phase 6) | pinned `it` | unchanged (undo is outside that goal) | resolved: `undo-instances` on `<fx-model>` |
| 7 | `fx-setvalue/@value` context differs inside and outside repeats | behaviour | medium | pinned `it` | unchanged | absolute `instance()` paths |
| 8 | Rebuild cost grows superlinearly with map size | performance | medium | timings below | rebuild ~1.7–4× faster; **recalculation ~2–2.5× slower** | 12×12 target, aggregate binds |
| 9 | Clicking a repeat item runs a full refresh | performance | low | source | unchanged (`fx-repeatitem.js:92`) | — |
| 10 | `fx-trigger` logs `console.log('target', …)` on every mousedown | defect (noise) | low | source | still present (`fx-trigger.js:36`) | — |
| 11 | The `observer` attribute on actions is declared but never read | defect | low | source | still present | not used |
| 12 | Templated `<img src="{…}">` would fetch the unevaluated URL | authoring hazard | low | **unverified** | not checked | graphics mapped in CSS |
| 13 | A calculate joining two chains whose inputs change in one action keeps a stale value | **correctness defect** (Phase 2) | **high (silent, wrong totals)** | `it.fails` on `dev`; regression test on `tiny-city` | **fixed** | tests change one kind of input per action; the game never changes two in one action |
| 14 | `fx-upload`'s file input has no accessible name (the `label` is a sibling `<span>`, not associated) | defect (accessibility) | medium (axe `label`, WCAG 2 A) | source + axe | not checked | the control is excluded from the axe assertion; the visible label stays |
| 15 | An element with a `target` attribute is wrapped by Cypress: `getAttribute('target')` answers `undefined`, so `<fx-submission replace="download" target="…">` fails under Cypress only | tooling hazard | low | Cypress run | not checked | download verified in plain Chromium; Cypress asserts the import side only |
| 16 | `target="{…}"` on `<fx-send>` is read as an id selector at load and breaks the page (`querySelectorAll('[id=\'…{…}…\']')`) | defect | medium | seen once | not checked | a literal `target` on the submission |

---

## 1. XPath `fx-function` with a numeric return type returns nothing

```html
<fx-function signature="local:answer() as xs:integer" type="text/xpath">42</fx-function>
<p>{local:answer()}</p>   <!-- renders "" -->
```

**Error logged:** `Cannot convert JavaScript value '42' to the XPath type xs:integer since it is not valid.`

**Observed:**

- Fails for `xs:integer`, `xs:double` and `xs:decimal`, in calculates and in template expressions.
- `as xs:string`, `as item()*` and an omitted return type all work.

**Likely cause:** the function body is evaluated by Fore's `evaluateXPath` (`src/functions/registerFunction.js:139-156`). Its result reaches fontoxpath's return-type conversion as a string, not as a number.

**Existing coverage:** `test/function.test.js` covers numeric returns only for `text/javascript` functions.

**Workaround:** omit the return type, or use `item()*`.

## 2. Nodes read inside an `fx-function` body are not dependency-tracked

**Observed:** a calculate that calls `local:cost('house')` keeps its old value when the function reads `instance('catalog')/…` and that catalogue value changes. Passing the catalogue element in as an argument does not help when the body reads its attributes.

**Cause:** the body is evaluated without the caller's `DependencyNotifyingDomFacade` (`src/functions/registerFunction.js:139-156`), so its reads never reach the dependency graph.

**Template expressions appear unaffected** only because a custom-prefixed function call makes the whole expression volatile: it is re-evaluated on every refresh (`src/template-dependency-tracker.js:8-9`).

**Workaround (maintainer decision):** no custom functions for reactive game rules; inline XPath 3.1 and chained calculated nodes instead.

## 3. `current()` is not implemented

**Error:** `XPST0017: Function Q{http://www.w3.org/2002/xforms}current with arity of 0 not registered.`

**Cause:** the implementation is a stub returning `null` (`src/xpath-evaluation.js:2241-2242`), and it is registered only with arity 1 (`:2266-2271`).

**Workaround:** `let $t := . return …`, or `for $t in … return …`.

## 4. Inline `type="html"` instance vs. XML instance in a predicate matches nothing

```html
<fx-instance id="city" src="data/new-city.xml"></fx-instance>             <!-- XML, no namespace -->
<fx-instance id="ui" type="html"><ui><x>3</x></ui></fx-instance>           <!-- parsed as XHTML -->
<p>{count(instance('city')/map/tile[@x = instance('ui')/x])}</p>           <!-- 0, expected 12 -->
```

**Observed:** the predicate silently matches nothing.

- There is no error or warning.
- `string(instance('ui')/x)` on its own works, and so does `@x = instance('ui')/x` evaluated with a tile as context, for example inside a repeat over tiles. So the failure only shows in some places.
- In the first Phase 1 build this made the inspector (`fx-group` with a predicate ref) stay empty and the selected-tile highlight never appear.

**Likely cause:** the inline HTML instance is parsed into the XHTML namespace (serializes as `<ui xmlns="http://www.w3.org/1999/xhtml">`). Unprefixed name tests are resolved for one namespace per evaluation, so they cannot match nodes from both kinds of instance in one expression. The precise resolver path was not traced.

**Workaround:** every instance is an XML file (`data/ui.xml` instead of an inline instance). The contrast test proves that this works. The demo page explains this in a comment.

**Suggestion:** at least a warning (authoring check or console) when one model mixes `type="html"` instances with XML instances.

## 5. Dependencies are collected only at rebuild — correctness defect

**Classification:** a correctness defect, not a performance limitation (maintainer decision, Phase 2). A calculated value can silently disagree with its inputs until something happens to cause a rebuild.

**Status: fixed on `model-changesets`.** All three reproductions below pass there, and that branch's plan lists the defect as found and fixed: *"Dependencies were collected once: after an expression took another branch (`if`, `and`, `or`, predicates), a computed facet kept a stale value until the next rebuild"* and *"Collecting the references of an expression reported errors for values not calculated yet"*. It is covered there by `test/model-calculate-dependencies.test.js`. **Still present on `dev`.**

**Cause on `dev`:** the dependency graph is built at rebuild from the nodes each expression touches at that moment (`src/fx-bind.js:231-344`). Recalculate re-evaluates expressions, but does not record nodes they start to read later (`src/fx-model.js:975-1053`). A rebuild happens only at init, and after `fx-update`, `fx-reset`, undo/redo, structural changes and ref-predicate changes.

Three ways to hit it; each is an `it.fails` in the test file:

**a. A node selected by data that changed.**

```html
<!-- tile-first: at rebuild every tile is grass, so only grass/@maintenance is read -->
<fx-bind ref="maintenance" calculate="sum(for $t in instance('city')/map/tile
    return number(instance('catalog')/building[@type = $t/@type]/@maintenance))"></fx-bind>
```

Place a house, then change `building[@type='house']/@maintenance` in the catalogue: the sum keeps the old value.

**b. A node read only in a branch not taken at rebuild.**

```html
<fx-bind ref="coverage" calculate="if (number(../demand) gt 0)
    then min((1, number(../supply) div number(../demand))) else 1"></fx-bind>
```

At load the demand is 0 and supply is never read. Set the demand to 2 and coverage becomes 0, which is correct. Then set the supply to 1: coverage stays 0 instead of 0.5. In Tiny City this is "build a house, then the solar farm".

**c. An evaluation that fails while the dependencies are collected.**

```html
<fx-bind ref="a" calculate="2 + 3"></fx-bind>
<fx-bind ref="b" calculate="xs:integer(../a) + xs:integer(../c)"></fx-bind>
```

While the graph is built, `a` is still empty, so the cast fails before `c` is read. Changing `c` afterwards does not recompute `b`.

**What Tiny City does on `dev`:** every expression reads all of its inputs on a path that is always evaluated, whatever the data.

- **Aggregates are catalogue-first:** every catalogue entry and every tile type is read regardless of what is built.

  ```xpath
  sum(for $b in instance('catalog')/building
      return count(instance('city')/map/tile[@type = $b/@type]) * number(($b/@maintenance, 0)[1]))
  ```

  This is also cheaper: 8 × 144 comparisons instead of 144 lookups into the catalogue.
- **Guards are arithmetic, not `if` branches,** where an input would otherwise be skipped. Phase 2 has the details.
- **Inputs read during collection are valid numbers from the start:** `data/statistics.xml` ships with the values of an empty city.

These workarounds are harmless on `model-changesets`. Once it is merged, the arithmetic guards could go back to the plainer `if` form, but that would be a readability change only.

**Remaining gap on `model-changesets`:** dependencies are collected again only for expressions that look value-dependent (`readsDependOnValues` in `src/model/bind-graph.js`, per its plan file). An evaluation that stops with an error before reading everything is not covered by that heuristic. Variant c passes on the branch, but the plan names this as the case for its property tests to watch.

## 6. Undo snapshots every instance, UI state included

**Resolved** with `<fx-model undo undo-instances="…">`, which lists the instances undo covers. Tiny City uses it. The text below describes the state before.

**Observed:** `UndoManager._snapshot` clones all instances of the model (`src/UndoManager.js:243-256`), so selecting a tool is its own undo step. Build → select tool → Undo reverts the tool selection, not the build.

**Maintainer direction:** UI state should be excluded from the history, preferably with an instance-level opt-out (for example `<fx-instance id="ui" … no-undo>`). This is not authorized yet. Tiny City does not enable undo before Phase 6.

## 7. `fx-setvalue/@value` context differs inside and outside repeats

**Observed:**

- Outside a repeat, `@value` is evaluated with the setvalue's **target node** as context (XForms 1.1 semantics): `value=". - $cost"`.
- Inside a repeat item it is evaluated with the **repeat item** as context.

**Cause:** `getInScopeContext` returns the repeat item's node (`src/getInScopeContext.js:119-129`) before reaching `_getInitialContext`, whose `getClosest('[ref]', …)` matches the setvalue's own `ref`.

**Why it matters:** the same `value` expression means different things depending on where the action is placed.

**Demo practice:** write values with absolute `instance('…')` paths or variables, and use `.`/`@x` only deliberately.

## 8. Rebuild cost grows superlinearly with map size

Phase 0 measurement on `dev`: headless Chrome, single unwarmed runs, a model with cross-instance aggregate binds over all tiles.

| Map | Rebuild (per-tile binds) | Rebuild (single aggregate bind) |
|---|---|---|
| 12×12 | 48 ms | 38 ms |
| 20×20 | 240 ms | — |
| 32×32 | 1355 ms | 891 ms |

**Cause:** dependency-tracked evaluation of every bind, with one graph edge per touched node. The aggregate and spatial expressions touch every tile.

**Contributing linear scans on `dev`:**

- `getInstanceIdForNode` (`src/fx-model.js:1451`), run for every touched node;
- `resolveModelItem` (`src/fx-bind.js:286-298`);
- `refPredicateNeedsRebuild` (`src/fx-model.js:937-939`).

**When it matters:** a rebuild happens at init and on every `fx-update`. Next Day (Phase 4) needs one `fx-update`. Ordinary placements only recalculate.

### Compared with `model-changesets` (`a64cc40f`)

Same probe (the Phase 0 model: 144 per-tile amenity binds plus aggregates), headless Chrome, same machine. 12×12 was run twice per branch and the results matched within a few ms; 32×32 is a single run.

| Measurement | `dev` 12×12 | `model-changesets` 12×12 | `dev` 32×32 | `model-changesets` 32×32 |
|---|---|---|---|---|
| Rebuild (`fx-update`) | 49 ms | 29 ms | 1260 ms | 320 ms |
| Recalculate in that cycle | 25 ms | 52 ms | 198 ms | 496 ms |
| Next Day action (rebuild + recalculate + refresh) | 87 ms | 74 ms | 1359 ms | 379 ms |
| Build a house (recalculate + refresh) | 68 ms | 130 ms | — | — |
| Build a road | 34 ms | 106 ms | — | — |
| Build a factory | 35 ms | 80 ms | 213 ms | 501 ms |

**Reading:**

- On `model-changesets` the rebuild is much cheaper (about 1.7× at 12×12 and 4× at 32×32), so the Phase 4 Next Day gets faster.
- **Ordinary placements get 2–3× slower,** because recalculation now does more work. That is presumably the price of re-collecting dependencies for value-dependent expressions (#5).
- For Tiny City at 12×12 everything stays under about 130 ms. The placement slowdown is still **worth a look before that branch is merged**: placements are the most frequent action in this kind of application.
- The Tiny City aggregate design (13 model items instead of 157) should reduce both numbers; this will be measured again in Phase 10.

**To reproduce:** model the 32×32 map (`data/new-city.xml` with 32 × 32 tiles) with the aggregate binds of `test/tiny-city.test.js`, then read `model.debugInfo.lastCycle` after an `<fx-update/>`. Per maintainer decision, larger maps are benchmarks only (Phase 10).

## 9. Clicking a repeat item runs a full refresh

`fx-repeatitem` refreshes the whole form after `item-changed` on click and focus (`src/ui/fx-repeatitem.js:29-31, 74-93`). Every tile click therefore costs an extra full refresh on top of the action's own update. Phase 0 measured about 120 ms per tile click at 12×12, against 20–70 ms for comparable actions triggered outside the repeat. These are single runs, so they are indicative only. Acceptable for v0.1.

## 10. `fx-trigger` logs on every mousedown

`src/ui/fx-trigger.js:35-38` contains `console.log('target', e.target.nodeName)`, a leftover debug statement. It is console noise on every tile click, but not an error.

## 11. The `observer` attribute on actions is declared but never read

It is declared as a property in `src/actions/abstract-action.js:83-86` and never used, so authors setting it get no effect and no warning.

## 12. Templated `<img src="{…}">` would fetch the unevaluated URL (unverified)

**Expected hazard:** an `<img>` in a repeat template exists in the document as soon as the template is cloned, with its literal `src="{…}"`. The browser would request that URL before Fore evaluates the expression. This was **not verified by execution**; Tiny City avoided the pattern.

**What the demo did in Phases 1–4:** tiles carried `data-type="{@type}"`, and `tiny-city.css` mapped types to graphics. An unevaluated attribute value simply matches no rule.

**Phase 5 update (verified for one case):** an SVG `<use href="assets/tiles.svg#{…}">` in a repeat template is safe, because the unevaluated and the evaluated `href` name the same file; only the fragment differs, and a fragment is never sent. The network log of the Phase 5 Cypress test shows no request other than the page's own files and `tiles.svg`, and no failed request. The hazard for `<img src="{…}">` itself remains **unverified by execution**. See PATTERNS.md.

---

## 13. A calculate joining two chains whose inputs change in one action keeps a stale value

**Kind:** correctness defect, found in Phase 2.

**On `dev`:** present. **On `model-changesets`:** fixed. The reproduction and every variant below give the right values there.

```html
<fx-bind ref="a" calculate="../x + 1"></fx-bind>
<fx-bind ref="b" calculate="../a + 1"></fx-bind>
<fx-bind ref="c" calculate="../y + 1"></fx-bind>
<fx-bind ref="j" calculate="../b + ../c"></fx-bind>
<!-- one action: setvalue x = 5, setvalue y = 6 -->
```

**Observed:** `b` = 7 and `c` = 7 are both right, but `j` = 8 where it should be 14. It was computed with the old `c`. A later full rebuild and recalculation (`fx-update`) repairs it; until then the value is wrong.

**Reproduced variants on `dev`** (all wrong):

- a longer chain on either side;
- the bind elements in reverse document order;
- a fourth node reading the join;
- the demo's own shape: `population → workforce → employment` joined with `tile → road-jobs → effective-jobs`, where `employment` stayed `0` instead of `10`.

**Likely cause on `dev`:** `recalculate()` (`src/fx-model.js:990-1033`) builds a subgraph from the dependants of each changed node, but adds only the edges *from a dependant to the changed node*, not the edges *between* dependants. With one changed node the order still comes out right. With two, `overallOrder()` of that subgraph can compute a join before one of its inputs.

**Why it matters:** a total that combines several inputs, such as balance or employment, is silently wrong whenever one action changes two independent inputs of it. It is the same class of bug as #5, so it ranks **high**.

**Where Tiny City could hit it:**

- A single changed node that feeds several chains is fine. The statistics test that changes only the population passes.
- The Phase 4 day transition changes population and treasury together. No statistic reads the treasury today.
- A later rule that reads both values, such as a warning, would be affected.

**What Tiny City does on `dev`:**

- Phase 2 actions change one input at a time: a tile, or a catalogue value.
- The statistics tests change one kind of input per action, and the test file says why.
- Phase 4 ends the day transition with `<fx-update/>` anyway (snapshot semantics, see PROGRESS.md). That full rebuild and recalculation is computed in the correct order.

## 14. `fx-upload`'s file input has no accessible name

`fx-upload` renders `<span class="upload-label" part="label"></span><slot></slot><input type="file">` in its shadow root. The `label` attribute fills the span, but nothing associates it with the input, so axe reports `label` (WCAG 2 A) for the input and a screen reader announces an unnamed file field. `aria-labelledby` cannot reach across the shadow boundary from the page.

**Suggested fix:** render a real `<label>` around or for the input, or copy the `label` attribute to `aria-label` on the input.

**What Tiny City does:** the visible label ("Choose a save file") stays; the Cypress axe checks exclude `fx-upload.import-file` and say why. The panel's other controls are checked.

## 15. Cypress hides the `target` attribute of an element

Under Cypress, an element that carries a `target` attribute gets own `getAttribute`, `setAttribute` and `removeAttribute` wrappers that answer `undefined` for it. `<fx-submission replace="download" target="file.xml">` reads its download name with `getAttribute('target')`, so the export fails with `export-file needs to specify "target" attribute` in Cypress and works in a normal browser (checked in Chromium: the download is `tiny-city-save.xml`). The Cypress suite therefore asserts the import side and the unit tests assert the saved document.

## 16. A templated `target` on `<fx-send>` breaks the page

`<fx-send target="name-{instance('city')/day}.xml">` raised `Failed to execute 'querySelectorAll' … '[id='name-{instance('city')/day}.xml']' is not a valid selector` while the page loaded, and no tile rendered. `target` on any element seems to be treated as an id reference before its template is evaluated. Seen once; not isolated further. The download name is a literal on the submission instead, so the file is `tiny-city-save.xml`, not `tiny-city-day-N.xml`.

## Relation to model-changesets

`model-changesets` (unmerged, `a64cc40f`, 67 commits ahead of `dev`) makes the model DOM-independent and report changesets (`doc/model-changesets-plan.md` on that branch). It already fixes part of what Tiny City ran into. How it was checked: the branch was exported with `git archive` into a scratch directory, without a checkout, and `test/tiny-city.test.js` plus `test/tiny-city-fore-issues.test.js` were run there against the demo's data files.

| Tiny City finding | On `model-changesets` |
|---|---|
| #5 dependencies collected only at rebuild (variants a, b, c) | **fixed**: the three `it.fails` tests fail as "expected to fail" because the defect is gone |
| #13 a join of two chains changed in one action | **fixed**, also in all variants listed in #13 |
| `updateModel()` calls the async `recalculate()` without awaiting it (Phase 0) | addressed by the plan (synchronous cycle). Not separately tested here; `fx-update` behaved the same on both |
| Calculate → calculate chain order unclear (Phase 0, `fx-model.js:1016`) | the branch's property tests compare incremental changesets with a full recalculation (20 000 random cases per property, per its plan) |
| Rebuild cost (#8) | rebuild faster, recalculation slower (table in #8) |
| #1 numeric `fx-function` returns, #2 `fx-function` dependency tracking | still present (both reproductions fail on the branch); custom function libraries are listed as outside that goal |
| #3 `current()` | still present |
| #4 inline HTML instance vs. XML instance in predicates | still present: the reproduction fails on the branch too (`0` instead of `12`). The cause was not traced in the branch's rewritten XPath layer |
| #6 undo snapshots every instance | unchanged; undo is outside that goal |
| #7 `@value` context inside and outside repeats | unchanged (pinned test passes on both) |
| #9, #10, #11 | unchanged in source |
| Tiny City capability tests (`test/tiny-city.test.js`, 10 tests) | all pass on both |

**Consequences for Tiny City:**

- The demo is built and tested on `dev`, so the #5 workarounds stay.
- They cost nothing on the branch.
- After a merge, the three #5 tests and the #13 test (`it.fails`) turn into plain tests.
- `test/tiny-city-statistics.test.js` passes there unchanged (15 tests).
- #1–#4 remain candidates for separate issues.

## Possible future enhancements (not defects)

Recorded by maintainer decision (Phase 3 review); not implemented.

- **Structured reactive XPath values.**
  - Calculated values are strings in instance nodes. Tiny City had to encode the tiles with road access as a `' x,y '` key string (`stats/road-access`), and it rebuilds the per-source effect arrays inside the one calculate that uses them.
  - Calculated maps or arrays (XPath 3.1), held by the model and readable by other calculates with dependency tracking, would make such derived indexes first-class.
- **Local UI updates from shared derived values** (Phase 5 use case, Phase 5 review).
  - Connected roads need the road tiles around each tile. A per-tile map scan made every action 230 ms slower (about 300 to 530 ms). One shared derived key list (`stats/road-tiles`) brought it to about 385 ms.
  - Adding or removing a road should affect the graphics of **at most five tiles** (itself and its four neighbours). The shared index changes as one value, so every expression that reads it is invalidated, not five.
  - The open question for Fore is how to get local updates when many expressions depend on one shared derived value. Candidates: structured reactive values (a calculated map or array whose entries are tracked separately), finer-grained dependency tracking, binding-level profiling, template-expression invalidation analysis, and measuring XPath evaluation separately from dependency tracking and DOM updates.
  - Target to investigate in Phase 10: ordinary building placement below 100 ms. Not a current acceptance criterion; no Fore core change is proposed in this phase.
- **Performance leads from the Phase 10 benchmark** (`bench/results.json`; details in PROGRESS.md).
  - XPath evaluation with dependency tracking is 85–91 % of a placement; layout and style are about 0 ms.
  - Selecting a tile recalculates nothing but costs 187, 426 and 1011 ms on 12×12, 20×20 and 32×32 maps: every tile reads the shared selection, though two change.
  - `DependencyNotifyingDomFacade.getAllAttributes` is the hottest Fore function (41–279 ms own time per placement). Whether fetching only the named attribute helps is not verified.
  - Recalculation costs 2–2.7 times a plain evaluation of all calculate expressions.
  - **Tried in the Phase 10 follow-up** (the first one is now implemented on `template-local-variables`; the others are in `bench/followup/*.patch`): treating `let`/`for`/quantifier variables as local lets template tracking skip expressions that use them (placement −25 %, tile selection −60 to −70 %); returning only the named attribute from `getAllAttributes` (−11 %); `debug: false` in `evaluateXPath` (about −3 %). Together, in developed cities, −37 to −76 % on map actions and tile selection.
  - `model-changesets` against `dev`: placing and demolishing are 30–83 % slower (PROGRESS.md).
- **Refresh instrumentation in Fore DevTools** (Phase 9): time and evaluation count per template expression, a breakdown of UI refresh by control and repeat (cycles that recalculate nothing still spend 150 ms or more there), and the dependency path that caused a node to be recalculated.
- **Binding-level performance profiling in Fore DevTools.**
  - Phase 3 had to find a 2.8 s recalculation by re-evaluating every bind expression outside Fore, with fontoxpath directly. The two culprits were per-tile road scans inside predicates.
  - A per-bind time and evaluation count in the debugger (`debugInfo.lastCycle` has only totals) would show this directly.

## Observed in the model-changesets test suite (not Tiny City)

- **`test/model-recalculation.test.js:251` is timing-dependent.** It asserts `rebuildMs > 0`, which failed once in a full `npm test` run on `tiny-city` (2026-12-11, "expected +0 to be above +0"). It passed in 3 isolated runs and in the next full run. A fast rebuild can measure 0 ms at the timer's resolution.

## Corrected Phase 0 assumption (not an issue)

Phase 0 expected two tab stops per tile, because every `fx-repeatitem` has `tabindex="0"`. **Verified in Chrome (Playwright and Cypress):** the repeat item's shadow root uses `delegatesFocus`, so the item itself is not a sequential focus stop. Tab goes straight to the button inside, giving one stop per tile. Other browsers were not tested.
