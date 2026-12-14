# Tiny City — progress report

| Phase | Status |
|---|---|
| 10 — performance | committed; follow-up experiments awaiting review |
| 9 — developer mode | approved, committed |
| 8 — creative mode and scenarios | approved, committed |
| 7 — map views and history chart | approved, committed |
| 6 — saving and loading (undo not integrated) | approved, committed |
| 5.5 — contextual guidance | approved, committed |
| 5 — visual polish and release candidate | approved (provisionally), committed |
| 4.5 — playability and balancing | approved; the three catalogue changes are applied and re-verified |
| 4 — time and economy | approved |
| 3 — neighbourhoods and happiness | approved |
| 2 — reactive statistics | approved |
| 1 — interactive map | approved |
| 0 — capability audit | approved |

**Base:** branch `tiny-city` = `dev` `4e600787` + Tiny City + **merge of `model-changesets` `a64cc40f`** (see [Merge of model-changesets](#merge-of-model-changesets) under Phase 2). Phase 3 was committed as `a4ec1f3e`. Phase 4 was committed as `0299ae99`, the Phase 4.5 study as `e373cf44` (pushed); the approved Phase 4.5 changes as `0fffd744`. **Phase 5 is uncommitted.**

**Accepted decisions** for all phases are recorded in [TINY-CITY.md, Accepted decisions](TINY-CITY.md#accepted-decisions).

Open items carried forward:

- The questions at the end of Phase 4.
- Undo stays disabled until instance-level undo exclusion is resolved (FORE-ISSUES #6).
- Fore defects are tracked in [FORE-ISSUES.md](FORE-ISSUES.md), with file-ready texts in [issues/](issues/README.md). Enhancement ideas (structured reactive values, binding-level profiling) are recorded there too.

## Phase 10 follow-up — Fore changes tried, and `dev` against `model-changesets`

**Status:** change 1 is implemented on `template-local-variables`; changes 2 and 3 were only tried in throwaway copies. Uncommitted. Patches and numbers: `bench/followup/`.

### Change 1 implemented (branch `template-local-variables`)

Template expressions and `fx-output` values whose variables are all bound inside the expression are now skipped while what they read is unchanged. The check walks XPath's syntax tree with its scoping (`src/xpath-local-variables.js`); anything it does not know counts as an outside variable. Tests in `test/template-dependencies.test.js`.

Against the Phase 10 baseline, developed cities (`bench/followup/change-1-local-variables.json`):

| Median ms | 12×12 | 20×20 | 32×32 |
|---|---|---|---|
| Place a house | 570 → 428 | 1596 → 1200 | 4858 → 3911 |
| Demolish | 490 → 342 | 1310 → 911 | 3679 → 2724 |
| Select a tile | 187 → 69 | 426 → 125 | 1011 → 256 |
| Next day | 559 → 439 | 1315 → 993 | 3556 → 2712 |

Verification: `npm test` 1500 passed, 4 expected fail; `npm run test:model` 109 passed; the whole Cypress suite 283 passed, 2 skipped. `npm run lint` was not run as a whole.

Limit: a template block cannot contain braces (existing behaviour of `{…}` splitting), so maps and inline functions cannot be written there.

### Three Fore changes, together (developed cities, median ms)

| | 12×12 | 20×20 | 32×32 |
|---|---|---|---|
| Place a house | 570 → 339 | 1606 → 943 | 4987 → 3130 |
| Demolish | 490 → 276 | 1317 → 717 | 3816 → 2177 |
| Select a tile | 189 → 67 | 435 → 122 | 1039 → 254 |
| Next day | 568 → 392 | 1331 → 858 | 3661 → 2392 |

One at a time (park placement, 12×12 and 20×20):

1. **Track expressions that bind their own variables** (`track-local-variables.patch`): −25 % at both sizes; tile selection 189 → 75 and 435 → 133 ms. `TemplateDependencyTracker` treats any `$` as outside input, so an expression with its own `let` is re-evaluated on every refresh.
2. **Hand the XPath engine only the attribute it asks for** (`attribute-by-name.patch`): −11 to −12 %. The experiment is incomplete: prefixed attributes need handling.
3. **Switch off `fontoxpath`'s `debug` mode** (`xpath-debug-off.patch`), left on in `evaluateXPath`: about −3 %, within noise. Error messages may lose detail.

With all three applied plus change 4 below: `npm test` 1474 passed, 4 expected fail, 0 failed; `npm run test:model` 109 passed.

**Tried and dropped:** 4. count tiles per type once in the demo's statistics: −5 % at 12×12, +4 % at 20×20. Phase 10 proposed it; it does not help.

**`//` in expressions:** the demo has two, `$cand//@*` in the rule validators, over the candidate catalogue only; they do not run during play.

### `dev` (4e600787) against this branch

The same demo, both measured the same day with `demo/demo.js` reduced to the Fore import.

| Developed 12×12 / 32×32, ms | `dev` | `model-changesets` | with the three changes |
|---|---|---|---|
| Place a house | 376 / 2726 | 570 / 4987 | 339 / 3130 |
| Demolish | 373 / 2702 | 490 / 3816 | 276 / 2177 |
| Select a tile | 187 / 1028 | 189 / 1039 | 67 / 254 |
| Next day | 555 / 4445 | 568 / 3661 | 392 / 2392 |

- `model-changesets` makes placing and demolishing 30–83 % slower across all sizes. `Next day` is about equal at 12×12 and up to 19 % faster at 32×32 (`dev` spends 650 ms there building path keys). Page load is up to 0.24 s slower.
- In the placement profile the difference is more time in the XPath engine (339 → 452 ms at 12×12) and in Fore (41 → 91 ms); `getAllAttributes` of the dependency-tracking facade appears there only on `model-changesets`. The cause is not established.
- **The comparison is not like for like.** On `dev`, 66 of the 149 Tiny City tests fail (all 9 files affected). One short play sequence gave identical values on both. The failures were not analysed.

### Web workers — for a later investigation

Maintainer's idea: move the **model** work off the main thread. `model-changesets` should make this possible: the model can run without a page (`createEvaluationContext`, `vite.build-model.config.js`) and it reports what changed, so a worker could own the data and send changesets to the UI.

To investigate: what a worker needs (an XML DOM such as `slimdom`, and the cost of XPath on it compared with the native DOM), how actions and the update cycle work across the asynchronous boundary, and what stays on the main thread. Template expressions read instance data during the UI refresh, so they need either the data mirrored there or their results computed in the worker. Not tried or measured.

## Phase 10 — performance

**Status:** committed. A baseline and proposals only: **no optimisation was applied**, and neither the demo nor Fore changed.

### Method

`scripts/tiny-city-bench.mjs` (test tooling, not part of the demo) drives the real page in Chrome with generated cities: 12×12, 20×20 and 32×32, each empty and developed (a road every third row, about half the tiles built: 72, 190 and 496 buildings). It reads the timings Fore already records, takes a CPU profile, evaluates single expressions with Fore's XPath functions, and serves page variants without some per-tile expressions. 3 warm-up runs, then the median of 10 (page load: of 5). Apple M2, 24 GB, macOS 27.2, headless Chrome 158, 1280×900, Vite dev server (unbundled source). Raw numbers: `bench/results.json`; how to run: `bench/README.md`.

### Baseline (developed cities, median ms)

| | 12×12 | 20×20 | 32×32 |
|---|---|---|---|
| Page ready | 1400 | 2900 | 7570 |
| of which model construction | 670 | 1420 | 4100 |
| Place a park | 536 | 1491 | 4636 |
| Place a house | 570 | 1596 | 4858 |
| Place a road | 564 | 1516 | 4237 |
| Demolish | 490 | 1310 | 3679 |
| Select a tile (nothing recalculated) | 187 | 426 | 1011 |
| Next day | 559 | 1315 | 3556 |

Empty cities place a park in 443, 1123 and 2799 ms: about 3 ms per tile. A developed 32×32 city is worse than proportional, mainly through `city-amenity` (12, 62 and 358 ms for one evaluation). Every action ran one refresh. For map actions the recorded refresh duration contains the recalculation, so the two must not be added.

### Where the time goes

| Share of busy time, placement | 12×12 | 20×20 | 32×32 |
|---|---|---|---|
| XPath engine (fontoxpath), own time | 75 % | 79 % | 83 % |
| Fore, own time | 16 % | 15 % | 11 % |
| Browser (DOM, other native) | 8 % | 5 % | 4 % |
| Everything inside XPath calls, incl. dependency tracking | 85 % | 89 % | 91 % |

Layout and style recalculation are about 0 ms. **Rendering is not the cost; evaluating XPath is.**

- **Binds.** All 56 calculates, each evaluated once without dependency tracking: 127, 355 and 1148 ms. A park placement recalculates 43 of them in 272, 849 and 3091 ms.
- **Selecting a tile** recalculates nothing, yet every tile re-evaluates, because all read the shared selection (`ui/x`, `ui/y`). Two tiles change.
- **Per-tile expressions**, measured by removing them:

| Saved by removing (ms, park placement) | 12×12 | 20×20 | 32×32 |
|---|---|---|---|
| the three overlay expressions | 45 | 133 | 362 |
| the accessible name | 92 | 262 | 636 |
| all per-tile expressions | 130 | 353 | 918 |

### The 100 ms target

Not reached. Without any per-tile expression a 12×12 placement still takes about 400 ms, 267 of them recalculation; only tile selection falls below 100 ms (92). Removing template work is therefore not enough, and I have no evidence that page authoring alone can reach the target. In practice 12×12 is usable, 20×20 is sluggish (over 1 s) and 32×32 is not playable (3–5 s).

### Proposals (none applied)

**In the demo (no Fore change).** The effect of each is *not measured* unless a number is given.

1. Skip the overlay work per tile in the normal view. Upper bound: the overlay row above.
2. Count tiles per type once and let the statistics read the counts. *Tried in the follow-up: no gain.*
3. Restructure `city-amenity` (only matters above 12×12).
4. Simplify the accessible-name expression **without** dropping information a screen-reader user needs. Upper bound: the accessible-name row above.

**In Fore (your decision; FORE-ISSUES.md, possible enhancements).**

1. Update only the affected items when a shared value changes. This is the largest lever for tile selection and for the template share.
2. Cheaper dependency tracking. `DependencyNotifyingDomFacade.getAllAttributes` is the hottest Fore function (41, 113 and 279 ms per placement). A lead, not a verified fix: fetch only the named attribute when the engine asks for one.
3. Look at why recalculation costs 2 to 2.7 times the plain evaluation of all expressions.
4. The DevTools instrumentation listed in Phase 9.

**Recommendation:** keep the demo at 12×12, try demo proposals 1 and 2 as a small measured step, and treat Fore proposal 1 as separate core work.

### Not done

- No map above 32×32 (optional in the plan).
- The production bundle was not measured.
- No new comparison of `dev` with `model-changesets`; this branch contains the latter.

### Verification

| Check | Result |
|---|---|
| `npm test` | 1474 passed, 4 expected fail, 26 skipped, 0 failed |
| `test/tiny-city*.test.js` | 145 passed, 4 expected fail |
| `npm run test:model` | 109 passed |
| `tiny-city.cy.ts` | 75 passing |
| Replay | not run: no change to the demo |
| ESLint and Prettier on the script | clean, with the rules for sequential measurement loops disabled in the file |

## Phase 9 — developer mode

**Status:** approved and committed. No application JavaScript, no Fore core changes.

### What was built

Fore already ships the tools and switches them on by URL: `?debug` attaches `fx-debugger`, `?lens` loads `fx-lens`. So developer mode is **three plain links** in a closed *For developers* block in the footer (debugger, data lens, play without tools), with a warning that the reload starts a new city. Nothing of the tools is downloaded in normal play (only the two small loader modules Fore's `index.js` always imports), which a test asserts.

### What the tools show for Tiny City

| Need | Where |
|---|---|
| Live instances | *Data lens*: all 12, updating while playing; *Instances* tab |
| Dependencies | *Graphs* tab: nodes, edges, calculation order (753 nodes and 4862 edges at start); *Bindings*: all 56 with their expressions |
| Events | *Events* tab: actions, update-cycle and data events, filterable |
| What an action changed | *Changes* tab: values and states per refresh, with old and new value |
| Performance | *Performance* tab: rebuild, recalculate, revalidate, refresh and recalculated-node count for the last cycles |

Observed once with the debugger attached (its own overhead included): the first, full cycle took 1162 ms; a partial cycle that recalculated 83 nodes took 802 ms (259 ms recalculate, 543 ms UI refresh); cycles that recalculated **no** node still spent 154–177 ms in UI refresh. That last figure is a lead for Phase 10.

### Cost

| Page | Placement (mean of 6, DOM clicks) |
|---|---|
| normal | 459 and 460 ms |
| `?lens` | 466 ms |
| `?debug` | 537 ms (about +80 ms) |

### Missing instrumentation (documented, not built)

- **Time per bind.** The debugger has totals per phase; finding the two 1-second binds in Phase 3 meant re-evaluating each expression outside Fore.
- **Time and count per template expression.** Phase 7's cost came from three expressions on 144 tiles; no tool showed which expressions a refresh evaluated or what they cost.
- **A breakdown of UI refresh** (which controls and repeats), in particular for cycles with nothing recalculated.
- **Why a node was recalculated:** the graph lists edges, but not the path from the changed node for one cycle.

These are recorded in FORE-ISSUES.md under possible enhancements.

### Verification

| Check | Result |
|---|---|
| `tiny-city.cy.ts` | 75 passing (4 new: no tool in normal play; the footer links; debugger attached with its tabs, instances and timings; data lens with the instances, following the game) |
| `npm test` | 1474 passed, 4 expected fail, 26 skipped, 0 failed |
| `npm run test:model` | 109 passed |
| Replay | not run: no change to model, actions or binds in this phase |

### Limits

- The tools attach by reloading, so they cannot be opened on a city in progress: save first, then load on the tool page.
- The links rely on the page importing Fore's `index.js` (it loads the source through `demo/demo.js`). A published copy built from a bundle without the debug loaders would ignore the parameters.
- The debugger panel covers most of the map until its header is double-clicked.

### Screenshots

`review/phase-9/`: `01-debugger-graphs`, `02-debugger-performance`, `03-debugger-changes`, `04-data-lens`, `05-footer-links`.

## Phase 8 — creative mode and scenarios

**Status:** approved and committed. No application JavaScript, no Fore core changes, no new mechanics.

### What was built

- **Creative mode** (a closed *Creative mode* card). *Edit the rules* copies the catalogue into the transient `draft` instance; 12 fields per building (the ones it has) and 16 for the whole game, with bounds from the new `data/limits.xml`. The draft is judged by a derived `rules-error`; only *Apply the rules* copies a valid draft into `catalog`. Palette, statistics, guidance, goal and views follow. The treasury and the finished days are not recalculated.
- **Scenarios.** *Export as scenario* writes a save with `scenario="true"`: the present map, treasury and rules, at day 1 with no residents and no history. It is loaded through the Phase 6 path, so the same preview, validation and *Load this city* button apply. Reset returns to the scenario's start; *Back to the standard game* leaves it. The header shows "Scenario" or "Custom rules".
- **Saves carry changed rules.** A normal save includes the catalogue only when it differs from the shipped one; loading a save without rules restores the standard rules, so a load is deterministic.
- **Validation of rules** (drafts and imports): exactly the shipped sections and buildings, each once; no added elements, text or attributes; editable values are numbers within `limits.xml` (whole numbers except the workforce share); **every other value must equal the shipped one**, so a scenario cannot rename things, add markup, change a sprite reference or carry expressions. The first problem is named ("maintenance of building house must be a whole number from 0 to 100000.").
- **Catalogue text** no longer states numbers in building descriptions ("20 jobs" → "Jobs for your residents"), which would have been wrong under edited rules.

### Decisions for review

1. **No built-in scenarios.** A scenario is a file; shipping one would duplicate the catalogue. An example made by the app is a test fixture (`cypress/fixtures/tiny-city/scenario-cheap-houses.xml`).
2. **Buildings cannot be added, removed or renamed**, and `persistence` (format and bounds) is not editable.
3. **The goal is editable**, so a "victory" under custom rules is possible; the header badge says the rules are not the standard ones.
4. **The validation expression exists twice** (draft and import), identical except for the candidate: a shared `fx-function` would not be dependency-tracked (FORE-ISSUES #2).

### Verification

| Check | Result |
|---|---|
| `test/tiny-city-creative.test.js` (new) | 26 tests: draft lifecycle; park radius reaches houses; cost changes future purchases only; 11 rejected edits; repair; scenario export; load and deterministic reset (twice); rules kept with a save and dropped by a plain one; 6 rejected scenarios |
| `npm test` | 1474 passed, 4 expected fail, 26 skipped, 0 failed |
| `npm run test:model` | 109 passed |
| `tiny-city.cy.ts` | 71 passing (7 new Phase 8). The export itself is not asserted in Cypress (FORE-ISSUES #15); it was run in Chromium and its file is the fixture |
| Replay `--env balance=true` | 1 passing, 16 routes: simulation unchanged |

The Cypress spec now takes about 9 minutes.

### Performance

No change: park placement on a 24-building city, committed Phase 7 page against this one, alternating: 461–465 ms vs 467–470 ms. The new binds sit on staging instances and a single `custom-rules` comparison.

### Found on the way

- A `fx-control` on a `<select>` updates its node on blur by default; the building selector uses `update-event="change"`.
- Inside one action chain, derived values are not recalculated between steps: an "open, edit, apply" chain sees the old `valid`. In the interface these are three clicks; the tests run them as three actions (PATTERNS.md §8).

### Screenshots

`review/phase-8/`: `01-rule-editor`, `02-rejected-rule`, `03-scenario-loaded`, `04-mobile-390`.

## Phase 7 — map views and history chart

**Status:** approved and committed. No application JavaScript, no Fore core changes, no new mechanics.

### What was built

- **Views:** *Normal, Pollution, Neighbourhood, Road access, Utilities* above the map (`ui/overlay`, `aria-pressed`, a ✓ on the active one). Switching changes interface state only; Reset and Load return to Normal.
- **One derived string** (`stats/overlay-map`, `' x,y:value|level '` per tile with something to show) for the active view. The tile shows the value as text, is tinted by level, and adds it to its accessible name ("House, column 1, row 5, pollution 20"). Each view has a legend with sample values.
  - *Pollution:* factory effects summed within their radius, capped at `pollution-max`; bands 1–20, 21–40, over 40.
  - *Neighbourhood* (the specification's happiness overlay): each home's local score, parks minus factories, clamped like `city-amenity`. Happiness as a whole is city-wide, so this is the part that differs from tile to tile.
  - *Road access:* yes or no for every building that needs a road.
  - *Utilities:* supply is city-wide, so every consumer shows the **same** coverage percentage and plants are marked "S". The legend says so; nothing suggests per-building routing.
- **History chart:** residents and treasury for the last 30 days, under the recent days. Negative treasury is hatched, not only coloured. The bars are two CSS `clip-path` polygons derived from `history` (`chart-*-shape`), so there is no element per bar and nothing extra to focus. Text equivalents: a summary sentence and *Show the numbers*, one line per day.

### Decisions for review

1. **Views are one string, not per-tile nodes:** one bind for whichever view is on, `''` in the normal view.
2. **The view controls precede the map heading** in the document, so "Skip to map" still leads straight to the tiles. Tabbing from the tools now passes the five view buttons before the first tile.
3. **No element per bar.** A first version used `fx-repeat`; axe reported the focusable repeat items inside the `aria-hidden` chart.
4. The chart shows **residents and treasury**; income, maintenance and happiness are in the reports, not charted.

### Verification

| Check | Result |
|---|---|
| `test/tiny-city-overlays.test.js` (new) | 10 tests: empty normal view; pollution bands, sum and cap from the catalogue; amenity per home; road access; city-wide utility coverage and suppliers; views follow building and demolition; no persistent state changes; chart scales; bar heights agree with the reports, debt kept apart |
| `npm test` | 1448 passed, 4 expected fail, 26 skipped, 0 failed |
| `npm run test:model` | 109 passed |
| `tiny-city.cy.ts` | 64 passing (6 new Phase 7; the keyboard test now counts the five view buttons) |
| Replay `--env balance=true` | 1 passing, 16 routes: simulation unchanged |

### Performance: a regression to note

Park placement on a 24-building city, committed Phase 6 page against this one, same machine, alternating runs: **≈400 ms → ≈460 ms (+60 ms, about 15 %)** in the normal view. A temporary variant without the per-tile template expressions measured ≈417 ms, so most of the cost is **the three new expressions on each of the 144 tiles**, not the view computation; leaving early in the normal view or dropping one expression did not recover it. With a view open a placement costs a further ≈20–40 ms. Switching views takes ≈0.25 s.

This works against the Phase 10 target (below 100 ms). It is not optimised here; it is added to the Phase 10 list as the "local updates from shared derived values" case (FORE-ISSUES, possible enhancements).

### Screenshots

`review/phase-7/`: `01-pollution`, `02-neighbourhood`, `03-road-access`, `04-utilities`, `05-chart`, `06-mobile-390`.

## Phase 6 — saving and loading

**Status:** approved and committed. **Undo is not integrated** (maintainer decision, Phase 5 review): Fore still snapshots every instance, UI state included (FORE-ISSUES #6), and no application workaround was added. Fore core and the simulation are unchanged.

### What was built

- **Save:** *Save in this browser* (`localStorage`, key `tiny-city/save`) and *Export as file* (`tiny-city-save.xml`). Both send the `package` instance, which the `build-package` action fills with a copy of `city` and `history` (nothing derived or transient).
- **Load:** *Read from this browser* or *Choose a save file* put the document into the staging instance `import`. Four derived binds judge it (`present`, `error`, `valid`, `summary`). The panel shows "Ready to load: day 1, treasury €9,450, 0 residents, 2 buildings" or the reason it is refused; only *Load this city* (the `load-import` action, guarded by `valid = 1`) replaces `city` and `history`, resets the interface state and lets the statistics recalculate.
- **Validation** (all declarative, numbers from `catalog/persistence`): root and **format version**; exactly one city, map and history; required whole numbers; **bounds** (day, amounts, streak ≤ objective days); map size; **unique** in-range coordinates; **known** tile types; one complete, ordered report per finished day. The first broken rule is named in plain language. Text that is not XML is flagged as such; a file that is not well-formed never reaches staging and says so in the feedback line.
- **Safety:** an import is data. Markup or `{…}` in a tile type is rejected as an unknown type and never evaluated (tested with a `<script>` payload). A rejected import changes neither the city, the history nor the statistics (asserted).
- **Unchanged:** `stats` still holds the 42 statistics; the bind test now allows `stats` and the transient `import` only (46 binds), never `city` or `history`.

### Verification

| Check | Result |
|---|---|
| `test/tiny-city-persistence.test.js` (new) | 38 tests: save content; quiet empty staging; round trip (authoritative values, history, tiles and the recomputed statistics equal); play on after a load; **28 rejection cases**, each asserting the reason, an unchanged city and history; non-XML text; hostile content stays data; discard; browser storage save/read/load, "nothing saved yet", corrupt browser save |
| `npx vitest run test/tiny-city` | 109 passed, 4 expected fail |
| `npm test` | 1438 passed, 4 expected fail, 26 skipped, 0 failed |
| `npm run test:model` | 109 passed |
| `tiny-city.cy.ts` | 58 passing (10 new Phase 6: closed quiet panel; save, reset and load back; "nothing saved"; import of an exported file; 3 rejected files with reasons; malformed XML; play on after a load; keyboard + axe in a rejected state) |
| By hand, Chromium (Playwright) | export downloads `tiny-city-save.xml`; that file imports and loads; save/read/load in the browser; no console errors; no horizontal overflow at 390 px |

### Performance

Placement is unchanged (≈396–452 ms; Phase 5.5: 381–402 ms), because the four new binds sit on the `import` instance and recalculate only when it changes. The new actions, measured once in Chromium: *Save in this browser* ≈ 0.6 s including opening the panel, *Read and judge* ≈ 1.0 s, *Load this city* ≈ 1.8 s. Loading replaces two instances structurally, so it runs the full rebuild (FORE-ISSUES #8); that is acceptable for an explicit, rare action, and a candidate for the Phase 10 optimisation pass.

### Findings for Fore (FORE-ISSUES.md)

- **#14** `fx-upload`'s file input has no accessible name (axe `label`). The visible label is not associated with the input. The axe assertion excludes that one control and says why.
- **#15** Cypress hides a `target` attribute (own `getAttribute` wrappers answering `undefined`), so `<fx-submission replace="download" target="…">` cannot be exercised by Cypress. The download was checked in plain Chromium; Cypress asserts the import side.
- **#16** A templated `target="{…}"` on `<fx-send>` breaks the page at load. The download name is therefore the literal `tiny-city-save.xml`, not one with the day in it.

### Decisions for review

1. **One save document** with city and history rather than two stores, so a load is judged and applied as a whole.
2. **Review before replace:** nothing is loaded until the player presses *Load this city*; reading a file or the browser save changes nothing. There is no separate confirmation dialog, because the preview with its summary is the confirmation.
3. **No autosave.** Saving is explicit; nothing is written without a click.
4. **`persistence` in the catalogue** holds the format version and the bounds. The localStorage key is a literal in `index.html` (a submission URL cannot be catalogue-driven without JavaScript).
5. **Undo:** not started, as decided. The data it will need is the `city` and `history` pair this phase already treats as one unit.
6. **Catalogue changes between save and load:** a tile type removed from the catalogue is rejected as unknown; costs and rules always come from the current catalogue.

### Screenshots

`review/phase-6/`: `00-panel-closed-open`, `01-ready-to-load`, `02-rejected-duplicate-tile`, `03-mobile-390`.

## Phase 5.5 — contextual guidance

**Status:** complete, awaiting maintainer review. Nothing is committed. The simulation, the catalogue rules and Fore core are unchanged.

### What was built

A *Guidance* panel between the tools and the map replaces the old "Warnings" block of the statistics panel. It is entirely derived: 13 new nodes in the `stats` instance, 13 new `fx-bind` calculates (bind count 29 → 42) and template expressions in the panel. No application JavaScript, no new mechanics, one new catalogue element (`<guidance runway-days="5"/>`).

| Message | Shown when | Says |
|---|---|---|
| **Next step** (energy, water) | homes exist, nobody lives here yet, supply missing | what to build, with the cheapest catalogue price, and "You cannot afford it yet: the treasury holds €X" when it is below that price |
| **Warning** (road, energy, water, jobs, overcrowding) | a resident-facing problem exists | the problem and the corrective action, with labels and costs from the catalogue |
| **Danger – start-up money running out** (`start-risk`) | nobody lives here, essentials are still missing, and the daily loss would eat the start-up money within `runway-days` | the upkeep, what is still needed, how many days the money lasts |
| **Warning – negative treasury, recovering** (`debt-recovering`) | treasury < 0 and balance ≥ 0 | when it turns positive again; that building is paused, Next day and demolition are not |
| **Danger – negative treasury, still losing** (`debt-growing`) | treasury < 0 and balance < 0 | the target-population balance: "improves as residents move in" or "demolish what you do not need" |
| **Danger – lasting loss** (`loss-risk`) | treasury ≥ 0, a city exists, loses money even at its *target population*, runway ≤ `runway-days` | add homes and jobs, or demolish to cut upkeep |
| **Dead end** (`dead-end`, `role="alert"`) | nobody lives here **and** the treasury is below the cheapest possible start | "No move can fix this. Reset the city." |
| *No problems.* | nothing above is active | – |

The severity is the first word of each message ("Next step.", "Warning.", "Danger.", "Dead end."), so it never depends on colour alone.

### How a dead end is established (and why it has no false positives)

`essential-cost` is a **lower bound** of what it takes to get the first residents: the cheapest home when there is none; otherwise the cheapest road when no housing is road-connected, the cheapest energy source when energy is demanded but nothing supplies it, and the same for water, each priced from the catalogue. `dead-end` is `population = 0 ∧ essential-cost > 0 ∧ treasury < essential-cost`.

This is a proof, not a heuristic: with no residents nothing earns income (income is residents × rate + employees × rate), demolition refunds nothing, and every day only costs upkeep, so the treasury can only fall; and no set of purchases below the lower bound can make a house operate, so population can never become positive. Because the bound is a minimum over the catalogue, the message never fires while a start is still possible. Where this cannot be established (a negative treasury *with* residents, an unaffordable building elsewhere, a loss that new residents would pay for) the guidance says **financial danger**, never "dead end". A city that is merely losing money is told how long its money lasts and what to change.

`target-balance` evaluates the catalogue's own economy at the target population, so a loss that residents on their way will pay for (the typical first days) is not reported as `loss-risk`; and `runway` reserves the start-up money while nobody lives here.

### Verification

| Check | Result |
|---|---|
| `test/tiny-city-guidance.test.js` (new) | 10 tests: empty city quiet; prices read from the catalogue; essential cost and needs text by step; dead end (boundary at 2099/2100, with residents, negative treasury, no money for a home); start risk and its removal; recoverable vs growing debt and recovery; temporary vs lasting loss; issue counter; read-only recalculation and Next day in a dead end |
| `npx vitest run test/tiny-city` | 71 passed, 4 expected fail (the pre-existing documented ones) |
| `tiny-city.cy.ts` | 48 passing (8 new Phase 5.5 tests: quiet empty city, next steps not alarms, "cannot afford it yet", dead end + Reset, start risk, recoverable debt over 5 days, no danger on the 14-day winning route, layout at 1280/820/390 and axe in the quiet and dead-end states) |
| Replay `--env balance=true` (16 routes, day by day vs simulator) | 1 passing, 8 min: the guidance did not change the simulation |
| Console | no errors in any test (asserted) |

During the work an axe finding showed `role="alert"` on an `<li>` is invalid in a list; it now sits on a `<span>` inside the item (PATTERNS.md §7 updated).

### Performance

Measured in Chromium through Playwright (wall time of a click until the feedback or day changes, which includes the whole Fore cycle):

| Action | Phase 5 | Phase 5.5 |
|---|---|---|
| Park placement, sixth in a row | ≈385 ms | 381–402 ms |
| Next day on the winning route | ≈385 ms | 379–404 ms |

The cost of the guidance is within measurement noise (≤ 15 ms). Fore skips bindings whose inputs did not change, and the guidance reads only already-derived statistics plus the two scalars `treasury` and `population`.

### Screenshots

`review/phase-5.5/`: `01-next-steps-desktop`, `02-dead-end-desktop`, `03-start-risk-guidance`, `04-debt-growing-desktop`, `05-debt-recovering-guidance`, `06-mobile-390`.

### Decisions for review

1. `runway-days` is 5, matching the objective's 5-day streak. It is one catalogue attribute.
2. The messages recommend a *building label and price* taken from the catalogue. If a catalogue has no building for a need, the text degrades to an empty label rather than failing (the bind falls back to 0).
3. While nobody lives in the city, missing energy and water are **Next steps** (calm), not warnings; in a dead end they are hidden, because they would offer a way out that does not exist.
4. `warning-none` is replaced by `issues = 0`; the stat counts every active message, so the Phase 3/4 helper class names stay valid (`.guidance .warning-*` instead of `.statistics .warning-*`).

## Phase 5 — visual polish and release candidate

| | |
|---|---|
| Authorized phase | Phase 5 (Phase 4.5 approved) |
| Status | **Complete, stopped for maintainer review** |
| Application JavaScript / Fore core | **0 lines / unchanged** (`git diff HEAD -- src index.js resources` is empty; the page's only script is the shared `../demo.js` loader) |
| New simulation mechanics | none |
| Priorities | visual quality, usability, original SVG assets, responsive layout, accessibility, demo integration |

### What changed

| Area | Result |
|---|---|
| **Graphics** | One original, CC0 sprite file `assets/tiles.svg` (25 `<symbol>`s, 20 KB) replaces the eight placeholder files. The catalogue names each building's graphic (`sprite="house"`); the page draws it with `<svg><use href="assets/tiles.svg#name"></use></svg>`. **No CSS rule per building type remains.** The sprites are generated by `tools/sprites/build-sprites.mjs` (development only) from basic shapes. |
| **Connected roads** | A road tile shows one of 16 graphics chosen by its road neighbours (north 1, east 2, south 4, west 8): end pieces, straights, corners, T-junctions, crossing. They update when roads are built or demolished. The mask is computed in the tile template from a new derived key list `stats/road-tiles`; the graphic is `sprite-<mask>` for any building with `connects="true"`. |
| **Infrastructure on the map** | A building that needs a road and has none shows a red "!" badge, and its accessible name ends with ", no road access". |
| **Layout** | Three areas on desktop (tools, map, inspector; goal, report, statistics beneath), two columns up to 64 rem, one column up to 44 rem with the tools as a scrolling strip above the map. Tiles stay at least 24 px, so 12 columns fit 320 px. The map is capped by the window height so it never needs vertical scrolling to see all rows. |
| **Visual design** | Design tokens, dashboard-style header with day, treasury, population, happiness and balance (label above value), a primary *Next day* and a secondary *Reset city*, cards, a status bar that has no stray border before the first message, tool hover and cursor per tool (crosshair and a darkening hover for Demolish). |
| **Reset confirmation** | The native `confirm()` is replaced by a styled modal `<dialog>` opened and closed declaratively with `fx-show` and `fx-hide`; the browser supplies the focus trap, Esc and the backdrop. |
| **Help and source** | A *How to play* disclosure (numbers come from the catalogue) and a footer pointing to the page source and the repository folder. |
| **Demo navigation** | `doc/demos.html`, section *Fun*, with `class="updated"`. |

### Accessibility

- **Skip links** (native, no JavaScript): *Skip to the map* and *Skip past the map*, first in the tab order, visible while focused. Their targets are headings with `tabindex="-1"`; after the first, one Tab reaches tile 1. The DOM order follows the reading and tab order (tools, map, inspector, goal, report, statistics); the grid areas place them.
- **One focus ring everywhere** (3 px, 5.6 : 1 on the page); tiles use an inner ring with a white halo so it is visible on grass, roads and buildings. The selected tile has a doubled inner ring and `aria-current`; the selected tool has a border, a bold name and a tick, not colour alone.
- **Contrast** (WCAG 2.2 AA), measured with a small script: ink on page 11.6 : 1, muted text on cards 7.0 : 1, white on the accent button 6.2 : 1, accent text on cards 6.0 : 1 (the Phase 1 terracotta was 4.1 : 1 and failed; it is now darker).
- **Touch targets** 44 px or more for buttons and tools, tiles at least 24 px (WCAG 2.5.8).
- `prefers-reduced-motion` removes the transitions; `forced-colors` keeps the rings and borders.
- **axe-core** (`wcag2a`, `wcag2aa`) finds no violation on the idle page or on a city with a day played and a building without a road.
- Warnings are text with a symbol, never colour alone. Dark mode is not provided.

### Investigations

**SVG sprites** (compared in `tools/sprites/README.md`): one sheet as a CSS background lets neighbouring cells bleed into a tile at the fractional sizes the scaling map produces, and every graphic needs a computed position; per-type CSS rules (Phases 1–4) cannot be catalogue-driven and have no road variants. **External `<use href="assets/tiles.svg#name">` was chosen:** one file, crisp at any size, no bleed, and the name is a plain catalogue attribute. The unevaluated template (`#{…}`) requests the same file as the evaluated one, so it does not hit the early-fetch problem of `<img src="{…}">` (FORE-ISSUES #12, now verified for this case: the network log shows no request other than the page's own files and `tiles.svg`).

**Connected roads**: computing neighbours per tile with a map scan made every action ~230 ms slower (300 → 530 ms in a 12 × 12 city with 24 buildings), because every tile then depends on every tile. A shared derived key list (`road-tiles`, one scan, same technique as `road-access` in Phase 3) brings it back to **about 385 ms**, so Phase 5 costs ~85 ms per action. Next Day is unchanged at roughly 0.5 s with an idle machine. Further reduction belongs to Phase 10.

### Decisions and notes

1. **The tile's no-road marker uses the accessible name** (`[aria-label$='no road access']`) instead of a second computed attribute; one template expression fewer per tile (about 40 ms per action).
2. **`stats/road-tiles` is a new derived node** (29 binds). It is a string like `road-access` and is excluded from the numeric checks in the harness.
3. **The old placeholder SVGs are deleted**; `.gitignore` had `assets/` ignored and now allows `demo/tiny-city/assets/`.
4. The tools heading and the strip on narrow screens: the heading stays for screen readers only.
5. No overlays, charts, persistence or undo were started.

### Tests

| Command | Result |
|---|---|
| `npx vitest run test/tiny-city` | 61 passed, 4 expected fail (one new test for `road-tiles`) |
| `npm test` | 146 files passed (1 skipped); 1390 passed, 4 expected fail, 26 skipped, 0 failed |
| `npm run test:model` | 109 passed |
| `npx cypress run --spec cypress/e2e/tiny-city.cy.ts` | **40 passing** (27 earlier tests, adapted to the dialog and the road hint, plus 13 new Phase 5 tests: sprites and requests, connected roads, no-road marker, skip links, focus rings, selected states, modal dialog, five viewport widths, axe) |
| `npx cypress run --spec cypress/e2e/tiny-city-balance.cy.ts --env balance=true` | 1 passing, 7 min: all routes replay on the new UI, every daily report equals the simulation |

### Limits and not done

- Visual verification was done by screenshots at 320, 390, 820, 1280 and 1920 px in Chromium; Firefox and Safari were not run. External `<use>` is supported by all three for same-origin files.
- Colour-blindness simulation was not run; every state also has a shape or a word, but this was not tested with a tool.
- The grass is one tile repeated; variation would need a catalogue concept (variants), so it was left out.
- Contextual warnings (Phase 4.5 decision 5) are planned, not implemented.

### Screenshots

`review/phase-5/` holds five screenshots (empty city, developed city with connected roads, parks and a factory, city with infrastructure problems, and the 390 px mobile layout; see its README).

### Technical debt

| Item | Why it is debt | Plan |
|---|---|---|
| `.tile[aria-label$='no road access']::after` in `tiny-city.css` | The badge is driven by the **words** of the accessible name. Human-readable accessibility text must not decide visual state: a translated name would silently remove the badge. It was chosen to avoid a second per-tile expression (about 40 ms per action, see Decision 1). | Retained temporarily by maintainer decision. Replace with a language-independent state attribute once the per-tile cost is addressed (Phase 10), or when internationalization starts. |

### Performance measurements kept for Phase 10

Placing a park in a 12 × 12 city with 24 buildings, click until the feedback is shown, single runs on one machine (Chromium, dev server):

| Implementation | Per action |
|---|---|
| Phases 1–4 markup (CSS type mapping) | about 300 ms |
| Phase 5, naive connected roads (map scan per tile) | about 530 ms |
| Phase 5, shared derived road index `stats/road-tiles` (shipped) | about 385 ms |

**Investigation target for Phase 10:** ordinary building placement below 100 ms. It is a target to investigate, not an acceptance criterion. Adding or removing a road should change the graphics of at most five tiles, yet the shared index can invalidate every expression that reads it. The use case is recorded in FORE-ISSUES.md (*Possible future enhancements*).

### Questions for the maintainer

1. Is the visual direction (flat top-down sprites, warm paper palette, terracotta accent) the right look for the flagship, or should another style be explored?
2. Keep the footer link to `github.com/Jinntec/Fore/tree/dev/demo/tiny-city`, or point to the published docs?
3. Phase 6 (undo and persistence) is next in the plan; should the contextual warnings come first because they decide how soft locks are communicated?

---

## Phase 4.5 — playability and balancing

| | |
|---|---|
| Authorized phase | Phase 4.5 (investigation; Phase 4 approved) |
| Status | **Approved.** The study was committed as `e373cf44`; the approved catalogue changes were applied afterwards (section *Applied after approval*) |
| Production catalogue | objective happiness 80, factory cost 1500, shop jobs 20 (applied after approval) |
| Fore core / application JavaScript | none / 0 lines |
| New code | `demo/tiny-city/tools/balance/` (development only, never loaded by the page), `cypress/e2e/tiny-city-balance.cy.ts` (opt-in) |

### Decisions recorded from the Phase 4 review

The history instance (no `<last-day>`), the `templates` instance, the single `<fx-update/>` in Next Day (a necessary intermediate calculation boundary), the extra report attributes, the one-time success announcement and the 7 recent reports with complete history are approved. Next Day must eventually be one undo transaction (history insertion, population, treasury, day, streak, victory state); derived statistics and transient UI state must not take part; undo stays off until FORE-ISSUES #6 is resolved. The timing-dependent model test stays recorded. All of this is in TINY-CITY.md, Accepted decisions.

### Tool

The Phase 4 simulator is retained as `tools/balance/` (README there). It reads **every** number from `data/catalog.xml` (`catalog.mjs`), with in-memory overrides for what-if runs, and mirrors the application's formulas. It reproduces Phase 4's route B exactly (`node check.mjs`: victory day 17, same 17 reports). It plays recipes `{house, shop, factory, park, order}` on a fixed layout with a queue player (see README, "Limits of the study"). About 17,700 recipes per catalogue take 15–30 s.

### Findings on the baseline catalogue

1. **Houses alone win, and are among the safest routes.** 14 houses with road, solar farm and water tower: victory on day 14, minimum treasury €350, 105 inhabitants. Employment is not needed because the happiness floor with full utilities is 40 + 20 + 15 = **75, exactly the objective's 75**.
2. **Day 14 is the floor for every route.** 100 inhabitants at 10 per day take 10 days, and the 5-day streak ends on day 14. Nearly every family reaches it, so days do not discriminate; the minimum treasury does.
3. **Shops and factories never improve the result.** Minimum treasury of the best route per family (day 14 unless noted):

| Family | Best route | Min treasury | At victory | Pop / happiness |
|---|---|---|---|---|
| Residential + parks | 13 houses, 1 park | **€562** | €2,012 | 100 / 77 |
| Houses only | 14 houses | €350 | €1,815 | 105 / 75 |
| Mixed shop + park | 12 houses, 2 shops, 1 park | €179 | €1,561 | 103 / 86 |
| Mixed factory + park | 11 houses, 1 factory, 1 park | €142 | €2,425 | 103 / 94 |
| Commercial | 13 houses, 2 shops | €128 | €1,543 | 107 / 83 |
| Mixed shop + factory + park | 11 / 1 / 1 / 1 | €118 | €1,819 | 106 / 98 |
| Mixed shop + factory | 11 houses, 1 shop, 1 factory | €88 | €2,076 | 104 / 95 |
| Industrial | 12 houses, 1 factory (**day 15**) | €60 | €1,836 | 108 / 91 |

   Using a shop costs about €380 of safety against the best route, using a factory about €420. A shop yields 10 jobs × €4 − €8 = €32/day for €800 (payback 25 days), longer than the 14-day horizon. A factory yields €130/day for €2,000 (15 days). Only parks help (they save a house).
4. **Unnecessary types:** in the baseline neither shops nor factories appear in the best route. **Dominant strategy:** residential, with at most one park.
5. **Population oscillation** is rare. Of ~7,800 winning recipes without debt, 237 (3%) keep swinging (at least 4 direction reversals and a swing of at least 4) after day 25, mostly the three-type mixes. The thin-margin oscillation seen in route B (−1, −2 around 100) is the same effect: employment coverage falls as the population grows.
6. **Unrecoverable situations exist (`node traps.mjs`).** Nobody moves in without both a power and a water plant, so a city with no income cannot buy one. After **16 houses** (€8,400) built before the plants the player has €1,600 and cannot afford both plants (€2,100) even on day 1; after 14 houses it works only if noticed within ~7 days (maintenance eats the rest). Spending everything on factories and parks (3 factories, 5 parks, both plants) leaves €250: no house is affordable, the balance is −€122/day and demolition cannot make it positive (there are no residents to earn). The only exit is Reset. A city **with** residents recovers: 24 houses and both plants, starting at €0, dips to −€224 and is positive again on day 8. Waiting works whenever there are residents and the balance is positive.
   *My enumerated "stuck cities" (2,000+) were an artefact of my queue player waiting for an unaffordable item; they are not counted as evidence.*

### Lever study (81 catalogues, `grid.mjs`; objective happiness × shop jobs × factory cost × park cost)

| Lever | Value | Houses-only viable | Near-optimal recipes using shops / factories / parks |
|---|---|---|---|
| Objective happiness | 75 | 27 of 27 catalogues | 44 / 41 / 85 % |
| | 80 | **0 of 27** | 48 / 44 / 85 % |
| | 85 | 0 of 27 | 48 / 53 / 87 % |
| Shop jobs | 10 / 15 / 20 | 9 of 27 each | shops 37 / 47 / 55 % |
| Factory cost | 2000 / 1500 / 1000 | 9 of 27 each | factories 26 / 46 / 67 % |
| Park cost | 300 / 200 / 100 | 9 of 27 each | parks 78 / 87 / 91 % |

(Near-optimal: viable, at most one day behind the fastest viable recipe, never below €100.)

- **The objective's happiness is the only lever that removes houses-only**; shop jobs, factory cost and park cost never do, because the 75 floor meets the 75 objective.
- Factory cost and shop jobs decide how often factories and shops are part of good recipes. Park cost at €200 or less makes parks the safest family by far (minimum €612 against €382 for the next).

Minimum treasury of the best route per family for the candidates examined (`results/tables/`):

| Catalogue | Houses only | Parks | Industrial | Commercial | S+P | F+P | S+F | S+F+P |
|---|---|---|---|---|---|---|---|---|
| baseline | 350 | 562 | 60 (d15) | 128 | 179 | 142 | 88 | 118 |
| objective 80 | fails | 254 | 60 (d15) | 128 | 179 | 142 | 88 | 118 |
| + factory 1500 | fails | 254 | 382 | 128 | 179 | 254 | 100 | 100 |
| + park 200 | fails | 612 | 382 | 128 | 210 | 332 | 100 | 176 |
| + shop jobs 15 | fails | 254 | 382 | 94 | 314 | 254 | 170 | 174 |
| **+ shop jobs 20** | **fails** | **254** | **382** | **312** | **314** | **254** | **274** | **244** |
| shop 15, shop cost 700 | fails | 254 | 382 | 191 | 414 | 254 | 173 | 202 |

### Recommendation (approved and applied; see *Applied after approval* below)

In `data/catalog.xml`:

| Parameter | Now | Proposed |
|---|---|---|
| `objective/@happiness` | 75 | **80** |
| factory `cost` | 2000 | **1500** |
| shop `jobs` | 10 | **20** |

No building types, mechanics or other values change. Result (every route below wins on day 14, never in debt, still a winner on all of the next 10 days):

| Family | Route | Min treasury | At victory | Pop / happiness | Energy / water (demand/supply) |
|---|---|---|---|---|---|
| Industrial | 11 houses, **1 factory** | €382 | €3,193 | 101 / 92 | 37/50, 38/100 |
| Mixed shop + park | 12 houses, 1 shop, 1 park | €314 | €2,641 | 103 / 86 | 27/50, 38/100 |
| Commercial | 11 houses, **2 shops** | €312 | €3,289 | 101 / 92 | 28/50, 37/100 |
| Mixed shop + factory | 11 houses, 3 shops, 1 factory | €274 | €1,220 | 110 / 100 | 46/50, 44/100 |
| Residential + parks | 13 houses, **2 parks** | €254 | €1,720 | 104 / 80 | 26/50, 39/100 |
| Mixed factory + park | 10 houses, 2 factories, 3 parks | €254 | €1,556 | 100 / 100 | 50/50, 40/100 |
| Mixed shop + factory + park | 12 houses, 1 shop, 1 factory, 1 park | €244 | €1,743 | 118 / 99 | 42/50, 43/100 |
| Houses only | 14 houses | **cannot win** (happiness 75 < 80) | | | |

Why it works: with 20 jobs a shop earns 20 × €4 − €8 = €72/day for €800 (payback 11 days); a factory €130/day for €1,500 (11.5 days). Both now pay back inside the horizon. Parks are required (at least 2 for a house-only city), because happiness must exceed the 75 floor by jobs or amenity. Winning recipes cluster in different places: commercial is forgiving (107 viable of 816 recipes), parks and industrial are narrower (32 of 680, 12 of 272) but rewarding.

- **Dominance:** the spread of the best routes is €244–382 (ratio 0.64) instead of €60–562. Industrial is slightly ahead (it needs one factory and careful placement), but within about €70 of the next families.
- **Each type has a purpose:** the best route with shops is within €68 of the overall best, with parks €68, with factories it *is* the best. In the baseline the gaps were €383 (shops) and €420 (factories).
- **Pollution gives placement a role** (`node dense.mjs`, proposed catalogue): the 1-factory route with the factory next to the houses lowers happiness to 86 and the city stops at 94 inhabitants, no victory; placed away from houses it wins.
- **Stability:** reversals in the last 8 days are 0 for six routes and 2 for the three-type mix; long-run oscillation affects 1.2% of winning recipes (97 of ~8,000) against 3% in the baseline.
- **Not recommended:** park cost below €300 (makes parks dominant: €612 at €200); shop jobs 15 (commercial falls to €94); objective 85 (no additional benefit, narrower windows).
- **Alternatives if you prefer smaller steps:** objective 80 + factory 1500 already gives industrial a role and removes houses-only; commercial then stays weak (€128) until shop jobs rise.

### Verification in the real application

`cypress/e2e/tiny-city-balance.cy.ts` (opt-in: `--env balance=true`) replays 16 routes with real clicks (the fastest route of every family on the baseline and on the proposed catalogue, plus the houses-only control on the proposed one), serving each route's catalogue by an intercept (`data/catalog.xml` on disk is untouched) and comparing **every daily report** (day, income, expenses, migration, population, treasury, happiness, streak) with the simulation. **Result: 1 test, passing, 5 minutes**; all 16 routes match day by day, the proposed-catalogue wins are reported by the application on day 14, and the houses-only control shows no victory over 25 days and no goal banner.

### Not covered / limits

- The layout and the queue player are choices (README). Clustered layouts, re-planning players and demolition strategies are not searched; the routes show that each family can win, not that these are optimal.
- Recovery from the plant-less trap needs a maintainer decision: parameters cannot remove it (plant cost could narrow it). Options that are **new mechanics or UI, not applied**: a build hint when houses have no plants; partial effect when only one utility exists; a minimum income. Reset remains the exit.
- The model-recalculation timing flake is unchanged.

### Tests

| Command | Result |
|---|---|
| `node check.mjs` (tool vs Phase 4 route B) | victory day 17, reports equal Phase 4's |
| `npx cypress run --spec cypress/e2e/tiny-city-balance.cy.ts --env balance=true` | 1 passing (16 routes), 5 min |
| `npx vitest run test/tiny-city` | 60 passed, 4 expected fail |
| `npm test` | 1389 passed, 4 expected fail, 26 skipped, 0 failed |
| `npm run test:model` | 109 passed |
| `npx cypress run --spec cypress/e2e/tiny-city.cy.ts` | 27 passing |

### Maintainer decisions and what was applied

The maintainer approved Phase 4.5 with these decisions:

1. **All three catalogue changes are applied** in `data/catalog.xml`: objective happiness 75 → **80**, factory cost 2000 → **1500**, shop jobs 10 → **20** (shop description: "20 jobs").
2. **Specification, tests and reference routes updated and re-verified** (below).
3. **The balance simulator and the replay suite stay.** The replay suite remains opt-in.
4. **Regenerable raw results are not tracked** (`.gitignore`: `results/grid.json`, `results/rows.json`).
5. **No new economic mechanics against soft locks.** Instead, *declarative contextual warnings* are planned for missing infrastructure (houses without a power or water plant, buildings without a road), financial danger and reliably detectable unrecoverable situations. They are derived statistics in the existing warnings list, not rules. Reset remains the exit from a dead end.
6. All decisions are recorded in TINY-CITY.md (Accepted decisions) and here.
7. The completed Phase 4.5 is committed separately from Phase 5.

### Applied after approval

| Area | Change |
|---|---|
| `data/catalog.xml` | objective happiness 80; factory `cost` 1500; shop `jobs` 20 and its description |
| TINY-CITY.md | catalogue table, objective, intro and the approved decisions |
| Unit tests (4 files, 9 tests) | tests whose arithmetic depends on a 10-job shop now pin it with `catalog('shop', 'jobs', 10)` and keep their meaning; others use the new numbers (60 installed jobs for one of each type, factory refusal at €1,499, treasury €8,500 after one factory) |
| `tiny-city.cy.ts` (4 tests) | refusal test buys six factories (€1,000 left, a seventh is refused with "a factory costs €1500, the treasury holds €1000", a road is still accepted); the installed-jobs figure is 60; the negative-treasury test buys five factories; the **playability route is now the commercial route** (11 houses, 11 road tiles, solar, water, 2 shops, all on day 1): victory on **day 14**, treasury €3,033, happiness 92, reports compared with `node check.mjs` |
| Balance tool | `ORIGINAL` (the Phase 0–4 values) in `catalog.mjs`; `detail.mjs` writes `original` and `production` catalogues; `check.mjs` reproduces the production route, `--original` reproduces Phase 4's route B (victory day 17) |
| Reference routes | `routes/routes.json` regenerated: 13 routes on the original catalogue, 7 on the production catalogue and the houses-only control |

### Verification after the change

| Command | Result |
|---|---|
| `npx vitest run test/tiny-city` | 60 passed, 4 expected fail |
| `npx cypress run --spec cypress/e2e/tiny-city.cy.ts` | 27 passing |
| `npx cypress run --spec cypress/e2e/tiny-city-balance.cy.ts --env balance=true` | 1 passing, 5 min 12 s: every route replays with real clicks and every daily report equals the simulation |
| `npm test` | 146 files passed (1 skipped); 1389 passed, 4 expected fail, 26 skipped, 0 failed |
| `node check.mjs`, `node check.mjs --original` | victory day 14 (production), day 17 (original) |

---

## Phase 4 — time and economy

| | |
|---|---|
| Authorized phase | Phase 4 only (Phase 3 approved) |
| Status | **Complete, stopped for maintainer review** |
| Checkout | branch `tiny-city` at `a4ec1f3e` plus uncommitted Phase 4 changes; nothing committed or pushed |
| Fore core changes | none |
| Application JavaScript | **0 lines** |
| Explicit update actions | **one `<fx-update/>` in Next Day**: required and measured, see below |
| Undo | still disabled |

### Maintainer decisions applied (from the Phase 3 review)

- **`road-access`** is approved as a shared derived string index. Structured reactive values (maps and arrays) are recorded as a possible Fore enhancement in FORE-ISSUES.md.
- **The happiness constants** stay in the catalogue.
- **Residential buildings** are those with housing > 0. Disconnected ones count in the amenity mean.
- **Happiness** is pre-rounded to six decimals. This is documented in TINY-CITY.md, and the regression test is kept.
- **The Phase 2 decisions** are now recorded explicitly: in TINY-CITY.md (Accepted decisions and the rule text) and in the Phase 2 section below.
- **The Phase 3 performance measurements** are kept for Phase 10 (IMPLEMENTATION.md). There is no core optimisation.
- **Binding-level profiling** is recorded as a Fore DevTools idea (FORE-ISSUES.md, IMPLEMENTATION.md Phase 9).

### Data

| File | Change |
|---|---|
| `data/catalog.xml` | `<simulation migration-limit="10"/>`; `<objective population="100" happiness="75" balance="0" days="5"/>` |
| `data/new-city.xml` | `<objective-reached-day/>` added; `<last-day/>` removed, because the last entry of `history` is the completed day |
| `data/history.xml` | **new** authoritative instance `history`: `<report>` elements, oldest first |
| `data/templates.xml` | **new** read-only instance `templates`: the `<report>` template for `fx-insert` |
| `data/statistics.xml` | new derived nodes `target-population`, `projected-migration`, `unemployment`, `objective-met` |

A report carries:

- `day`;
- the pre-turn `income`, `expenses`, `balance`, `happiness`, `effective-housing` and `target`;
- `population-before`, `migration`, and the resulting `population` and `treasury`;
- the post-turn `objective-met` and `streak`.

All values are integers.

### Next Day (`<fx-action id="next-day">`, one outermost action, run by the *Next day* button through `fx-call`)

1. **Snapshot.** Twelve `fx-var`s cast to `xs:integer` before anything is written: day, treasury, population, income, expenses, happiness, effective housing, target, migration, plus the derived balance, new treasury and new population. Casting makes them atomic values, not node references.
2. **Commit once.**
   - `treasury := treasury + income − expenses`, `population := population + migration`, `day := day + 1`.
   - `fx-insert` appends a copy of the template to `history`, and 11 `fx-setvalue`s fill its attributes from the snapshot.
3. **`<fx-update/>`.**
4. **Judge the objective on post-turn values.**
   - `objective-met` is read after the update, and the streak is set to `streak + 1` or 0.
   - The report's `objective-met` and `streak` are set.
   - The feedback reports the day.
5. **First success.** If the streak reaches the objective's days and `objective-reached-day` is empty: record the day and announce the goal in the live region. Play continues; later days are reported normally.

**Migration**, in the derived node `projected-migration`, so that the panel shows what Next Day will do:

`max((min((target − population, limit)), −limit, −population))`

with `target = (effective-housing × happiness) idiv 100`, all in integers.

**Objective**, in the derived node `objective-met`: population ≥ goal, happiness ≥ goal and projected balance ≥ goal. The goal values come from the catalogue. Next Day reads the node only after `fx-update`, so the goal is judged on the post-turn values.

**Why the one `<fx-update/>` (requirement 20), verified on the merged model:**

| | `workforce` read in the same action after setting the population to 50 |
|---|---|
| no `fx-update` | **0**, the pre-turn value: stale |
| with `<fx-update/>` before the read | **30**: fresh |

The probe used the demo's own model.

- **Cost of the extra update:** one rebuild and recalculation, `updateModelCount` 2 instead of 1.
- **Measured Next Day, click until feedback:**
  - 0.32–0.41 s in the route city (11 houses, 6 shops, 100 inhabitants);
  - 0.34–0.41 s in the crowded city (56 houses, 300 inhabitants).

  That is about the cost of one construction (0.29–0.36 s). There are no other explicit updates.

### Interface

- **Header:** a *Next day* button. Treasury and balance show a sign ("−€8") and turn red when negative.
- **Goal panel (left column):**
  - the objective text, built from the catalogue;
  - inhabitants, happiness and daily balance against their goals, each marked "met" or "not yet";
  - days in a row, n / 5;
  - "Goal reached on day N. Keep building…" once reached.
- **Last completed day (under the map):**
  - the committed report: day, income, maintenance, balance, happiness, migration with its target, inhabitants and treasury;
  - *Recent days*, the last 7 reports.

  It is kept apart from *Projected next day* in the statistics panel, which now also shows the target population and the expected migration.
- **Warnings:** *Not enough jobs: N of M workers have no job.* It is never shown for an empty city.
- **Feedback** (live region): "Day N completed: income €…, maintenance €…, balance …. N residents moved in/out." or "Nobody moved."; on first success, "Goal reached on day N: 5 days in a row …".
- **Reset** also resets `history`. The confirmation text says that the history is lost too.

### Playability: a legal route from €10,000 to victory

**Method:**

- I wrote an independent JavaScript simulation of TINY-CITY.md's rules (a throwaway in the scratchpad, not part of the demo) and used it to search build orders. Builds come from a fixed queue: each day, before pressing Next day, the next items are built if the treasury can pay for them.
- The chosen route is **replayed with real clicks** in Cypress ("can be won from €10,000 with legal moves only"). All 17 daily reports of the app equal the simulator's numbers. Two independent implementations therefore agree.

**Route B:**

- **Day 1:**
  - solar farm (12, 12) and water tower (11, 12);
  - road on row 6, columns 1–11;
  - houses on row 5, columns 1–11;
  - shops at (1, 7) and (2, 7).

  €9,750 spent, €250 left.
- **Later:** one more shop on row 7 on days 10, 13, 15 and 17, at columns 3, 4, 5 and 6.

| Day | Income | Maintenance | Balance | Migration | Inhabitants | Treasury | Happiness (pre) | Happiness (post) | Streak |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 0 | 100 | −100 | +10 | 10 | 150 | 100 | 100 | 0 |
| 2 | 54 | 100 | −46 | +10 | 20 | 104 | 100 | 100 | 0 |
| 3 | 108 | 100 | 8 | +10 | 30 | 112 | 100 | 100 | 0 |
| 4 | 162 | 100 | 62 | +10 | 40 | 174 | 100 | 96 | 0 |
| 5 | 200 | 100 | 100 | +10 | 50 | 274 | 96 | 92 | 0 |
| 6 | 230 | 100 | 130 | +10 | 60 | 404 | 92 | 89 | 0 |
| 7 | 260 | 100 | 160 | +10 | 70 | 564 | 89 | 87 | 0 |
| 8 | 290 | 100 | 190 | +10 | 80 | 754 | 87 | 85 | 0 |
| 9 | 320 | 100 | 220 | +10 | 90 | 974 | 85 | 84 | 0 |
| 10 | 390 | 108 | 282 | +7 | 97 | 456 | 89 | 88 | 0 |
| 11 | 411 | 108 | 303 | −1 | 96 | 759 | 88 | 88 | 0 |
| 12 | 408 | 108 | 300 | 0 | 96 | 1,059 | 88 | 88 | 0 |
| 13 | 448 | 116 | 332 | +6 | 102 | 591 | 93 | 91 | 1 |
| 14 | 466 | 116 | 350 | −2 | 100 | 941 | 91 | 92 | 2 |
| 15 | 500 | 124 | 376 | +5 | 105 | 517 | 96 | 95 | 3 |
| 16 | 515 | 124 | 391 | −1 | 104 | 908 | 95 | 95 | 4 |
| 17 | 552 | 132 | 420 | +4 | 108 | 528 | 99 | 98 | **5: goal reached on day 17** |

The treasury in the table is after the day's builds and the day's balance.

**Balancing observations.** No rule was changed.

- **The objective is reachable in 17 days** with an ordinary layout. Other queues reached it on days 16–19. One of them (10 houses, 6 shops) dipped to −€150 on the way and still won on day 19.
- **Jobs are the binding constraint, not money.** A city of houses alone loses residents: without jobs employment coverage is 0, happiness 75, and the target is 75 % of the homes. From about 40 inhabitants on, every shop raises the target noticeably.
- **The margin around 100 inhabitants is thin.** The population oscillates by a few residents around its target (−1, −2 on days 11, 14 and 16), because happiness depends on employment coverage, which falls as the population grows. Route B stays ≥ 100 from day 13. With exactly 10 houses (eh = 100), 100 inhabitants require happiness 100.
- **Parks and factories are never needed.** A factory's pollution (−20 within 3) makes it unattractive next to housing, and 6 shops supply the 60 jobs. *Possible adjustments, not applied:* fewer jobs per shop, or a cheaper or less polluting factory, would give the factory a role.
- **The first days are tight** (€104 minimum on route B). Building more on day 1 leads to a negative treasury, which blocks construction until income recovers. There is no lockout.

### Tests

**New unit tests, `test/tiny-city-time.test.js` (15).** They run the page's own `next-day` and `apply-tool` actions. The harness `test/tiny-city-model.js` now also loads the page's named top-level actions.

| Required test | Test |
|---|---|
| Empty city advancing one day | "advances an empty city by one day …" (day 2, €10,000, 0 inhabitants, the exact report) |
| Pre-turn income and maintenance | "settles the first day of a supplied house: maintenance 24, no income, 10 arrivals" |
| New arrivals don't earn income | "does not let new arrivals earn income on the day they arrive" (0, then 3 × 10 + 4 × 6 = 54) |
| Positive and negative migration | "moves residents out when the target falls …" (+10, −3) |
| Migration limit and exact target | "moves exactly to the target …" (limit 50: exactly 30; limit 4: −4 toward the target 22) |
| Population nonnegative | "never makes the population negative" (5 → 0, then 0) |
| Overcrowding after demolition, gradual emigration | "empties an overcrowded city gradually" (30 → 20 → 10 → 10, targets 8, 9, 10) |
| Catalogue simulation parameters | migration limit, income per resident; goal parameters in the objective tests |
| Negative treasury, time goes on | "lets the treasury go negative …" (−€8; paid construction refused; demolition and days continue) |
| Daily reports and history order | "keeps the reports in order and every figure an integer" (chained treasury and population) |
| Reset | "resets the city, the goal and the history …" |
| Streak: increments, resets, threshold, continued play | "judges the goal on post-turn values, counts the streak, resets it and records the first win" |
| Post-turn, not stale pre-turn | the same test (met only through the arrivals) and "uses the post-turn happiness, not the pre-turn one" |
| Recalculation never advances time | "never advances time, changes the city or writes history while only recalculating" |
| Insufficient-jobs warning | "warns about missing jobs only when there are workers without one" |

**New Cypress tests, Phase 4 block (5):**

- empty city and report display;
- a house's first days, the jobs warning and the history list;
- negative treasury over 20 days, with a refused construction and the sign display;
- reset clearing history and goal;
- the **playability route**, ending in victory on day 17, one more construction and day 18 in sandbox play.

**Changes to earlier tests:**

- the statistics test counts 28 binds and lists the 4 new nodes in the empty-city values;
- the harness loads the page's top-level actions.

**Results (2026-12-11, merged branch):**

| Command | Result |
|---|---|
| `npx vitest run test/tiny-city` (5 files) | **60 passed**, 4 expected fail (#1–#4) |
| `npm test` | 146 files passed (1 skipped); **1389 passed**, 4 expected fail, 26 skipped, 0 failed |
| `npm run test:model` | 14 files, **109 passed** |
| `npx cypress run --spec cypress/e2e/tiny-city.cy.ts` | **27 passing** (Phase 1: 13, Phase 2: 5, Phase 3: 4, Phase 4: 5); no console errors |

**Not a Tiny City failure:** one earlier full `npm test` run failed `test/model-recalculation.test.js` ("is noted for updateModel() …", `rebuildMs > 0` measured as 0). The branch test is timing-dependent. It passed in three isolated runs and in the following full run, which is the one reported above. It is recorded in FORE-ISSUES.md.

### Deviations and design notes

1. **There is no `<last-day>` in `city`.** The completed day is the last `history` report, so there is a single source.
2. **The `templates` instance** holds the report template for `fx-insert`, keeping templates out of authoritative data.
3. **`objective-met` and `projected-migration` are derived nodes.** The same definition drives the goal panel, the projection and Next Day. Next Day reads them as snapshots: before the commit for migration, after `fx-update` for the objective.
4. **The report also stores pre-turn happiness, effective housing and target** (more than the minimum listed in the spec), so that migration can be explained.
5. **"Announce success when first reached":** the day is recorded in `objective-reached-day` and announced once. A later streak of 5 is not announced again.
6. **Recent days lists the last 7 reports.** All reports are kept in `history`; the chart belongs to Phase 7.

### Questions for the maintainer

1. **Balancing:** factories and parks are not needed to win. Keep v0.1 as is, or try one of the proposed adjustments in a later phase (reported separately)?
2. **The goal announcement** comes only once (first success). Should a later return to a 5-day streak be acknowledged?
3. **Recent days** shows 7 reports. Fine for v0.1?
4. **Undo (Phase 6):** should Next Day be undoable? The spec asks to decide; the `history` instance would then need to be part of the undo snapshot.

### Next recommended phase

Phase 5, visual polish and release candidate:

- original SVG assets (with an investigation of SVG sprites);
- responsive layout;
- skip navigation;
- help;
- demo integration (`doc/demos.html` with `class="updated"`).

Do not start it until it is authorized.

---

## Phase 3 — neighbourhoods and happiness

| | |
|---|---|
| Authorized phase | Phase 3 only (Phase 2 approved) |
| Status | **Complete — approved by the maintainer** (decisions recorded in TINY-CITY.md and under Phase 4) |
| Checkout | branch `tiny-city` (`dev` + `model-changesets` merge); nothing committed or pushed in this phase |
| Fore core changes | none |
| Application JavaScript | **0 lines** |
| Explicit refresh or update actions added | **none** |

### What was built

**Model.** Six new derived nodes in `stats`, all calculated:

- `road-access`: the tiles with road access, as a key list.
- `employment-coverage`, `city-amenity`, `happiness`.
- Infrastructure warnings: `unconnected-buildings`, `overcrowding`.

**Catalogue.** A new `<happiness base="40" employment-weight="25" energy-weight="20" water-weight="15" amenity-min="-40" amenity-max="20" pollution-max="100"/>`. These are the spec's constants, moved into data as was done for `<economy>`.

**Interface:**

- **Header:** *Happiness*.
- **Statistics panel:**
  - a *Warnings* list: no road access, energy shortage, water shortage, overcrowding, or "No infrastructure problems";
  - a *Happiness* group: happiness, employment coverage, and the mean amenity per house.
- **Inspector**, under *Local conditions*:
  - road access, only for buildings that need it;
  - park effect and pollution, for every tile;
  - the amenity score, for houses only.
- **Build feedback:** adds "It needs a road next to it before it can operate." when a building that needs a road has none next to it.

Warnings are plain text with a ⚠ marker, so colour is not the only cue. Like the other statistics, they are not announced. The build feedback, which is announced, carries the road hint.

### Formulas

| Statistic | Definition (TINY-CITY.md) | Written as |
|---|---|---|
| `road-access` | (helper) | `' x,y '` keys of the 4 orthogonal neighbours of every `connects="true"` tile. Keys outside the map match no tile, so nothing wraps |
| `road-housing`, `road-jobs`, `unconnected-buildings` | adjacency, as in Phase 2 | `contains($access, concat(' ', @x, ',', @y, ' '))` |
| `employment-coverage` | employment / workforce; 1 when the workforce is 0 | the same branch-free form as the utility coverages |
| `city-amenity` | mean over houses of clamp(Σ park effects − Σ factory effects, −40, 20); 0 without houses | each effect source becomes an array `[x, y, amenity-radius, amenity, pollution-radius, pollution]`; each house sums `amenity if d ≤ r_a` minus `pollution if d ≤ r_p`, where `d` is the Manhattan distance; then the clamp and `avg()` |
| `happiness` | round(clamp(40 + 25·emp + 20·energy + 15·water + amenity, 0, 100)) | the weights come from the catalogue; the raw sum is first rounded with `round-half-to-even(·, 6)`, then clamped and rounded |
| `unconnected-buildings` | buildings with `requires-road="true"` and no road access | count over catalogue-first types |
| `overcrowding` | residents above usable homes (spec: "display this as a warning") | `max(0, population − effective-housing)` |

**Interpretations:**

- **"House"** means any building with housing > 0, decided by the catalogue rather than the literal type `house`.
- **The amenity mean counts all houses,** connected or not. The spec says "across houses".
- **Factories pollute whether or not they operate,** as the spec says. Parks also act without road access.
- **Rounding:** XPath `round()` rounds .5 upwards. Before the final rounding, the raw value is rounded to 6 decimals. Without that, employment 2 of 7 together with energy 1 of 56 gives exactly 62.5 in exact arithmetic but 62.49999999999999 in doubles, i.e. 62 instead of 63. A search found this case, and a test covers it. Without the pre-rounding the test fails with 62, so the fix is proven necessary.
- **Pollution in the inspector** is the summed factory effect clamped to 0–100, the spec's overlay value. The overlay itself belongs to Phase 7.

### Dependency diagram (Phase 3 additions)

```mermaid
flowchart LR
  tiles[(city: map tiles)]
  pop[(city: population)]
  cat[(catalog: buildings)]
  hap[(catalog: happiness)]

  tiles & cat --> ra[road-access]
  ra --> rh[road-housing] & rj[road-jobs] & ub[unconnected-buildings]
  tiles & cat --> rh & rj & ub
  tiles & cat & hap --> ca[city-amenity]

  wf[workforce] & em[employment] --> ec[employment-coverage]
  ec & enc[energy-coverage] & wac[water-coverage] & ca & hap --> h[happiness]
  pop & eh[effective-housing] --> oc[overcrowding]
  rh --> eh
```

**Longest chain:** `tile → road-access → road-jobs → effective-jobs → employment → employment-coverage → happiness`, 6 calculated levels. The tests cover it from both ends: building or removing a road, and changing the population.

### Performance — found and fixed in this phase

In a deliberately crowded 12×12 city (56 houses, 47 roads, 8 parks, 6 factories, utilities), each placement took **2.7–5 s**, almost all of it recalculation. Evaluating each bind expression with fontoxpath alone (no Fore, no dependency tracking) located the cost:

| Expression | Raw evaluation before | After |
|---|---|---|
| `road-housing`, `road-jobs`, `unconnected-buildings` (each) | 322–343 ms | ~8 ms, plus ~9 ms once for `road-access` |
| `city-amenity` | 83–91 ms | 12 ms |

| Placement in the crowded city | Before | After |
|---|---|---|
| park / demolish / road, click until feedback | 1.4–5 s (recalculation 2.8 s) | **0.29–0.36 s** (recalculation 0.20–0.25 s) |

- **Causes.** The adjacency test `some $r in instance('city')/map/tile[…road types…] satisfies …` sits inside a predicate, so the map was scanned for roads once per candidate tile. The amenity looked up the catalogue for every (house, source) pair.
- **The Phase 2 road formulas had the same cost.** It was not noticed in Phase 2, whose tests use small cities.
- **Fixes:**
  - the road neighbourhood is computed once, as a key list in a chained derived node;
  - effect sources are read once into arrays.
- **Fore observation, indicative only:** the recalculation inside Fore was about 2.4× the sum of the raw evaluation times (2.8 s against about 1.17 s), which is the cost of dependency tracking. The numbers are single runs on one machine, on the merged model. The repeatable benchmark belongs to Phase 10.
- **Authoring lesson for Fore apps:** hoist sequences out of predicates into `let`. The hoisted `let` alone was 11× faster (29 ms), and a shared derived node is faster again.

### Test results (2026-12-11, merged branch)

| Command | Result |
|---|---|
| `npx vitest run test/tiny-city-neighbourhood.test.js` | **13 passed** |
| `npx vitest run test/tiny-city` (4 files) | 45 passed, 4 expected fail (#1–#4) |
| `npm test` | 145 files passed (1 skipped); **1374 passed**, 4 expected fail, 26 skipped, 0 failed |
| `npx cypress run --spec cypress/e2e/tiny-city.cy.ts` | **22 passing**: Phase 1 13, Phase 2 5, Phase 3 4; no console errors |

**Phase 3 acceptance (IMPLEMENTATION.md):**

| Criterion | Evidence |
|---|---|
| A diagonal road does not connect a house; an adjacent road does | Phase 2 adjacency test (now through `road-access`); `unconnected-buildings` test |
| Edge tiles do not wrap | road test at opposite edges (Phase 2); factory at the opposite map edge (distance 11) gives 0 |
| A park at distance 2 contributes 10, at distance 3 zero | unit test, also after demolition; Cypress inspector test |
| A factory at distance 3 contributes −20, at distance 4 zero | unit test, also after demolition |
| Overlapping effects sum and clamp | 3 parks give 20 (clamped); park + factory give −10; 3 factories give −40 (clamped from −60); mean over houses (10, −20, 0) |
| Happiness stays within 0–100 | 110 is clamped to 100; exactly 0; −20 (with `amenity-min` lowered) is clamped to 0; all values finite |
| Changes in both directions after demolition | parks, factories, roads and houses are each built and demolished in the tests; Cypress checks the factory demolition |

**Also verified:**

- Manhattan rather than diagonal distance: (7, 7) is at distance 2, (8, 8) at distance 4.
- Factories pollute whether or not they operate.
- Catalogue changes to radii, effects and happiness weights take effect.
- Employment coverage is 1 without a workforce, and 10/12 gives happiness 96.
- One action that changes tiles and population together recalculates correctly (#13 regression on the merged model).
- Day, treasury and population are never written by recalculation.

### Changes to earlier tests

- **Phase 1 Cypress "builds a house":** the expected feedback now includes the new road hint. The test's purpose (treasury and tile) is unchanged.
- **Phase 2 unit tests:**
  - the bind count rose from 18 to 24;
  - the empty-city statistics now include the new nodes;
  - the helpers moved to `test/tiny-city-model.js`, shared by the unit test files;
  - `expectFinite` skips the string node `road-access`.

### Deviations and design notes

1. **`road-access` is a derived string,** not a number. It is in effect an index stored in the model. The alternatives were 157 per-tile model items (rejected in Phase 1) or the slow per-tile scan.
2. **The inspector repeats the park, pollution and amenity sums** for the selected tile as template expressions. The city statistic needs the mean over houses, the inspector needs one tile, and per-tile model items were rejected. The constants still come only from the catalogue. Only the formula shape is repeated.
3. **Happiness constants are in the catalogue** (`<happiness>`), following the Phase 2 `<economy>` decision.
4. **No overlays** (Phase 7) and **no time rules** (Phase 4). Unemployment is not shown as a warning: the spec lists only infrastructure warnings and overcrowding.

### Fore findings in this phase

- **No new defects.**
- **Performance:**
  - dependency-tracked recalculation cost about 2.4× the raw evaluation time;
  - the authoring patterns above matter much more than that factor (10× for adjacency).

  Both observations are recorded for Phase 10, not in FORE-ISSUES.md, because they are not defects.
- **A misleading parse error.** An unbalanced parenthesis in a template expression was reported by fontoxpath as "Expected return" at a location far from the real error. It was also logged once per refresh, 30 errors in a short session. The Cypress console-error spy is what catches such mistakes. The cause is fontoxpath's parser, so it is noted here, not as a Fore issue.

### Questions for the maintainer

1. **`road-access` as a derived string node:** acceptable, or is a per-tile model, or a future Fore feature such as a computed index, preferable?
2. **The happiness constants in the catalogue:** accept them, as for `<economy>`?
3. **"Houses"** means any building with housing, and **the amenity mean counts unconnected houses too:** confirm?
4. **Rounding:** the 6-decimal pre-rounding before `round()`. Acceptable, or should the spec state the rounding mode explicitly?

### Next recommended phase

Phase 4, time and economy:

- Next Day with snapshot semantics;
- migration toward `floor(effective housing × happiness / 100)`;
- treasury, daily report, success streak.

`effective-housing` and `happiness` are ready as its inputs. Do not start Phase 4 until it is authorized.

---

## Phase 2 — reactive statistics

| | |
|---|---|
| Authorized phase | Phase 2 only (Phase 1 approved) |
| Status | **Complete — approved by the maintainer** |
| Checkout | branch `dev`, commit `4e600787`, Fore `5.3.0`; nothing committed or pushed |
| Fore core changes | none |
| Application JavaScript | **0 lines** (still only the shared `demo/demo.js`) |
| Explicit refresh or update actions added | **none**; every statistic follows from bindings |

**Maintainer decisions applied:**

- CSS-based asset mapping kept.
- One tab stop per tile; native skip navigation planned (below).
- Confirmed defects kept in FORE-ISSUES.md, with separate issue texts in `issues/`.
- The dependency-tracking issue (#5) treated as a correctness defect.
- Undo still disabled.

**Also done during this phase, at the maintainer's request:** every Fore finding was checked against the unmerged `model-changesets` branch (`a64cc40f`); see [FORE-ISSUES.md, Relation to model-changesets](FORE-ISSUES.md#relation-to-model-changesets).

**Maintainer decisions** (approved with Phase 2, recorded explicitly at the maintainer's request in Phase 4):

- the separate derived `stats` instance;
- the economy constants in the catalogue;
- `connects="true"` for road connectivity;
- the exact integer form of the effective-capacity formula;
- `utility-coverage` kept as a display value.

The approved rule text is in TINY-CITY.md.

### How to run

```bash
npm start   # then open http://localhost:8090/demo/tiny-city/index.html
npx vitest run test/tiny-city.test.js test/tiny-city-statistics.test.js test/tiny-city-fore-issues.test.js
npx cypress run --spec cypress/e2e/tiny-city.cy.ts   # needs npm start
```

### Files changed or added

| File | Change |
|---|---|
| `index.html` | `stats` instance; 18 calculated bindings; *City statistics* panel; *Daily balance* in the header |
| `tiny-city.css` | statistics panel; negative balance colour; palette and map span two rows, so the inspector and statistics stack in the right column |
| `data/statistics.xml` | **new**: the derived-state instance, pre-filled with the values of an empty city |
| `data/new-city.xml` | `<statistics/>` removed (see deviations) |
| `data/catalog.xml` | `<economy workforce-share income-per-resident income-per-employee/>`; `connects="true"` on road |
| `test/tiny-city-statistics.test.js` | **new**: 15 tests against the demo's own model |
| `test/tiny-city-fore-issues.test.js` | 3 new `it.fails`: #5 variants b and c, and #13 |
| `cypress/e2e/tiny-city.cy.ts` | 5 new tests (Phase 2 block); the 13 Phase 1 tests are unchanged |
| `FORE-ISSUES.md` | each finding checked against `model-changesets`; #5 rewritten as a correctness defect; #13 added |
| `issues/` | **new**: separate issue descriptions for the 8 confirmed defects |

### State separation

| Kind | Where | Written by |
|---|---|---|
| Authoritative | `instance('city')`: day, treasury, population, success streak, map tiles | actions only (build, demolish, reset; Next Day in Phase 4) |
| Rules and data | `instance('catalog')`: buildings and the `<economy>` constants | nobody at runtime (tests edit it to prove catalogue-driven recalculation) |
| Derived | `instance('stats')`: 18 elements, **every one calculated** | the model's calculates only. Recalculated from scratch after loading or reset, never saved or trusted |
| Transient UI | `instance('ui')`: tool, selected x/y, feedback | UI actions |

A unit test asserts that every `fx-bind` in the page binds into `instance('stats')`. No calculation can therefore touch the treasury, population or day. A second test asserts that construction, catalogue edits, demolition and forced recalculation leave them unchanged.

### Formulas

Notation: `count(T)` is the number of tiles of type T. `cat(T, a)` is the catalogue attribute `a` of building T; a missing or non-integer value counts as 0. Σ runs over **all catalogue buildings** (catalogue-first, see below).

| Statistic | Definition (TINY-CITY.md) | Written as |
|---|---|---|
| `installed-housing`, `installed-jobs` | Σ catalogue values over placed buildings | Σ_T count(T) × cat(T, housing \| jobs) |
| `energy-demand`, `water-demand` | Σ installed demand, disconnected buildings included | Σ_T count(T) × cat(T, …-demand) |
| `energy-supply`, `water-supply` | Σ installed production | Σ_T count(T) × cat(T, …-supply) |
| `road-housing`, `road-jobs` | capacity of buildings with road access | Σ_T cat(T, housing \| jobs) × count(tiles of T where `requires-road ≠ 'true'`, or where some tile of a `connects="true"` type is at Manhattan distance 1) |
| `energy-coverage`, `water-coverage` | min(1, supply / demand); 1 when demand is 0 | `min((1, $s div max(($d, 1)) + (if ($d gt 0) then 0 else 1)))` |
| `utility-coverage` | min(energy, water coverage) | `min((../energy-coverage, ../water-coverage))`. Not in the spec's list; shown for clarity, not used by other formulas |
| `effective-housing`, `effective-jobs` | floor(road-enabled × min(energy coverage, water coverage)) | `min(($c, ($c × min($es,$ed)) idiv max($ed,1) + [$c if $ed = 0], same for water))`. Exact integer form, see below |
| `workforce` | floor(population × 0.6) | `floor(xs:decimal(population) × xs:decimal(economy/@workforce-share))` |
| `employment` | min(workforce, effective jobs) | `min((../workforce, ../effective-jobs))` |
| `income` | 3 × population + 4 × employment | `economy/@income-per-resident × population + economy/@income-per-employee × ../employment` |
| `expenses` | Σ maintenance of all placed buildings | Σ_T count(T) × cat(T, maintenance) |
| `balance` | income − expenses | `../income − ../expenses` |

**Three authoring rules** come from FORE-ISSUES #5. They are documented in a comment in the model.

1. **Catalogue-first aggregates.** The sum runs over catalogue entries and counts the tiles of each type. Every catalogue entry and every tile type is therefore read at rebuild, even for building types placed only later. The tile-first form misses later types on `dev` (#5a).
2. **No input behind an `if` branch.** Coverage is written arithmetically, so the supply is read even when the demand is 0 (#5b). The `if` that remains only adds a constant.
3. **Pre-filled derived state.** `statistics.xml` ships with valid empty-city values, so no evaluation fails while dependencies are collected (#5c). Every catalogue and population read is guarded with `castable as`, so a broken value counts as 0 instead of producing NaN.

**Why effective capacity uses integers:** the spec's `floor(c × min(1, s/d))` fails in floating point. With 100 homes, 100 energy demand and 57 supply, `0.57 × 100` is `56.99999999999999`, and the floor gives 56. `min(c, (c × min(s, d)) idiv d)` is the same value computed exactly. One test covers this case. The coverage ratios themselves are displayed rounded to whole percent.

### Dependency diagram

Solid arrows are calculated dependencies (`../` chains or instance reads). Boxes on the left are authoritative state or catalogue data.

```mermaid
flowchart LR
  tiles[(city: map tiles)]
  pop[(city: population)]
  cat[(catalog: buildings)]
  eco[(catalog: economy)]

  tiles --> ih[installed-housing] & ij[installed-jobs] & ed[energy-demand] & wd[water-demand] & es[energy-supply] & ws[water-supply] & ex[expenses]
  cat --> ih & ij & ed & wd & es & ws & ex
  tiles --> rh[road-housing] & rj[road-jobs]
  cat --> rh & rj

  es & ed --> ec[energy-coverage]
  ws & wd --> wc[water-coverage]
  ec & wc --> uc[utility-coverage]

  rh & es & ed & ws & wd --> eh[effective-housing]
  rj & es & ed & ws & wd --> ej[effective-jobs]

  pop & eco --> wf[workforce]
  wf & ej --> em[employment]
  pop & eco & em --> in[income]
  in & ex --> bal[balance]
```

**Longest chains:**

- `tile → road-jobs → effective-jobs → employment → income → balance`: 5 calculated levels.
- `catalogue supply → energy-supply → effective-jobs → employment → income → balance`: 5 levels.
- `population → workforce → employment → income → balance`: 4 levels.

All of them are tested in both directions. `effective-housing` feeds nothing yet; it becomes the input of Phase 4 migration. `installed-*` and `utility-coverage` are shown in the panel only.

**Not implemented (later phases, as instructed):**

- employment coverage and happiness (Phase 3; employment coverage is only needed by happiness);
- local amenity and pollution, and warnings such as residents above effective capacity (Phase 3/4);
- any time-dependent rule (Phase 4).

Phase 2 uses road adjacency only, as IMPLEMENTATION.md allows ("initially use adjacency if verified").

### Display

- **Header:** *Daily balance*, with a sign and `data-sign="negative"` for a red value. The colour is not the only cue.
- **Panel:** a *City statistics* panel under the inspector, with plain `dl` lists.
  - *Homes:* inhabitants, usable homes, with road access, built.
  - *Jobs:* workforce, employed, usable, with road access, built.
  - *Utilities:* supply / demand, coverage %.
  - *Projected day:* income, expenses, balance.
- Statistics are not in a live region: as the spec says, outcomes are announced but statistics are not.
- Styling is functional only.

### Test results (2026-12-11, this checkout)

| Command | Result |
|---|---|
| `npx vitest run test/tiny-city-statistics.test.js` | **15 passed** |
| `npx vitest run test/tiny-city.test.js test/tiny-city-statistics.test.js test/tiny-city-fore-issues.test.js` | 28 passed, **8 expected fail** (the confirmed defect reproductions), 0 failed |
| `npm test` (full unit suite) | **125 files passed** (1 skipped); 1181 passed, 8 expected fail, 26 skipped, 0 failed |
| `npx cypress run --spec cypress/e2e/tiny-city.cy.ts` | **18 passing**: the 13 Phase 1 tests, unchanged, plus 5 Phase 2 tests; no console errors (spied in every test) |
| Same unit files on `model-changesets` `a64cc40f` (scratch export) | statistics 15/15 pass; the #5 (×3) and #13 reproductions report "expected to fail", i.e. fixed there |
| `npx prettier --check` on the changed test files | clean |

**Phase 2 acceptance (IMPLEMENTATION.md):**

| Criterion | Evidence |
|---|---|
| One of each building: housing 10, jobs 50, energy demand 20, water demand 10, supply 50/100, maintenance 64 | unit test, "sums one building of each type…"; Cypress test, the same plus the displayed values |
| Updates after construction and demolition without manual synchronization | unit test, "recalculates after construction and demolition…"; Cypress test, "updates usable homes…" (build road, water, solar, then demolish the road) |
| Zero demand never produces NaN | unit tests, "empty city", "never divides by zero"; `expectFinite` checks all 18 values in 5 tests |
| Disconnected houses have zero effective capacity | unit tests (acceptance city, adjacency test); Cypress |
| Catalogue-driven calculations | unit tests: catalogue edits to jobs, maintenance, `requires-road`, supply, housing and demand, and the economy constants, **all on types absent when the model was built** |
| Population stays 0 | unit and Cypress tests (the population is set only by tests that exercise the labour chain) |

**Additional requirements from the maintainer's brief:**

| Requirement | Evidence |
|---|---|
| Chains of at least 3 levels | 3 chain tests (4–5 levels), each changing the root and checking every level |
| Types absent at initial construction | every test starts from the empty city; "house first, power later" builds in the order that broke tile-first formulas |
| Numeric edge cases | empty city; supply without demand; demand without supply; partial supply (57/100 exact; 50/60 shown as 83%); invalid catalogue values (`'lots'`, `''`) |
| All statistics finite | `expectFinite` regex plus `Number.isFinite` over every element |
| Recalculation never mutates treasury, population or day | structural test (all binds target `stats`) plus behavioural test, including a forced `updateModel()` and `refresh(true)` |

### Deviations from the specification

1. **Derived statistics are in a separate `stats` instance**, not in `<statistics>` inside `city`. TINY-CITY.md lists the `city` instance as "persistent state and derived statistics".
   - The separation makes "never trusted, recomputed after load" structural: save and load in Phase 6 can serialize `city` without derived values.
   - `fx-reset instance="city"` cannot leave stale statistics.
   - The tests can prove that nothing calculated is authoritative.
2. **The economy constants are in the catalogue** (`<economy workforce-share="0.6" income-per-resident="3" income-per-employee="4"/>`), not in the formulas, following "avoid duplicating numerical rules in markup". The values are the spec's.
3. **Road connectivity is a catalogue attribute** (`connects="true"` on road), not the literal `'road'` in the formula.
4. **The effective capacity formula is the exact integer equivalent** of the spec's, for the floating-point reason above.
5. **`utility-coverage`** was added for display; it is not in the spec.

### Fore findings in this phase

- **New: FORE-ISSUES #13** (correctness, high). When one action changes two inputs of chains that later join, the join is computed with a stale value. Example: `j = b + c` with `b ← a ← x` and `c ← y`, where x and y are set in one action, gives j = 8 instead of 14.
  - Likely cause: the recalculation subgraph in `fx-model.js` keeps no edges between dependants.
  - Fixed on `model-changesets`. A full `fx-update` repairs it on `dev`.
  - The statistics tests change one kind of input per action, and the test file says why.
  - Tiny City's own actions change one input at a time.
- **#5 now has three variants:** (a) data-selected reads, (b) reads inside a branch not taken, (c) a failed evaluation during collection. Each has an `it.fails`, and all three are fixed on `model-changesets`. The authoring rules above work around them on `dev`.
- Separate, file-ready issue descriptions for the 8 confirmed defects are in `issues/` (nothing filed).

### Merge of model-changesets

After the review copy was pushed (`40e72d93`), the maintainer decided to continue on the latest model, so `origin/model-changesets` (`a64cc40f`) was merged into `tiny-city` (`b352576b`). The merge had no textual conflicts. Two consequences followed, plus a CI fix (item 3).

**1. The fixed-defect reproductions became regression tests.** The #5 (×3) and #13 reproductions now pass, as predicted. They were turned from `it.fails` into plain `it`, labelled "fixed by model-changesets". The four `it.fails` that remain are #1–#4, which are still present.

**2. A semantic merge conflict in `src/actions/fx-insert.js`.**

- `dev` commit `33805bb1` (`position="first"`/`"last"` on XML) calls `fore.signalChangeToElement()`.
- `model-changesets` removed that method. Its `structureChanged()` call after the insert reports the change for every position.
- Result: the four `position` tests in `test/insert.test.js` failed after the merge, with "Action execution failed".
- **Resolution:** drop the two obsolete calls, and add the attribute and read-only checks that the neighbouring `at` branch makes.
- This is the only change to `src/`. It is part of the merge, not a Tiny City change to Fore.

**3. CI failure of the first push, fixed.** `40e72d93` failed CI: Vitest aborted after 19 of 126 test files with "iframe … did not become ready". This was reproducible, not flaky, and `dev` was green.

- **Cause:** `test/tiny-city-statistics.test.js` fetched `/demo/tiny-city/index.html` through the Vite dev server. Vite transformed the page, found the dependencies of `demo.js` (the Polymer elements), optimised them mid-run and reloaded the browser, which broke the other test pages.
- It only happens with a cold dependency cache, as in CI. It was reproduced locally by deleting `node_modules/.vite`.
- **Fix:** the test reads the page with `import … from '../demo/tiny-city/index.html?raw'`.
- **Verified with a cold cache:** the full suite passes, and so does `npm run coverage -- --check` (unit coverage 87.4%, baseline 86.9%: ok).

**Results on the merged branch (2026-12-11):**

| Command | Result |
|---|---|
| `npm test` | 144 files passed (1 skipped); **1361 passed**, 4 expected fail (#1–#4), 26 skipped, 0 failed |
| `npm run test:model` (the branch's model suite) | 14 files, **109 passed** |
| Tiny City unit tests | 32 passed, 4 expected fail |
| `npx cypress run --spec cypress/e2e/tiny-city.cy.ts` | **18 passing** |
| `npm run lint` | not clean on the branch before or after the merge (832 problems, mostly existing ones in `src/ui`, `src/actions` and `src/model`). The merge fix adds none: `fx-insert.js` has 17 before and after |

**Consequences for later phases:**

- On this base, the Phase 2 workarounds for #5 (catalogue-first sums, no `if`-guarded inputs, pre-filled statistics) are no longer needed for correctness. They are kept: they are harmless, and catalogue-first sums are also cheaper.
- #13 no longer constrains Phase 4.
- Performance: in the Phase 0 performance test, placements recalculate 2–3× slower on this model. Phase 10 should measure it with the real model.

### Planned (not implemented): skip navigation around the map

Following the maintainer's decision for v0.1: one tab stop per tile, native skip navigation only, no roving focus or arrow keys.

- Before the map, a visually hidden link that becomes visible on focus: *Skip map* (`href="#statistics-title"`, or to a section after the map). It is a plain `<a>`, so no JavaScript.
- After the palette, a link *Go to map* pointing at the first tile is **not** planned. A link cannot target a shadow-delegated repeat item reliably without JS; to be verified in Phase 5.
- Each panel has a heading (`h2`), so screen-reader users can also jump by heading.
- Phase 5 will verify the order: header → *Skip map* → palette → map (144 stops) → inspector → statistics.

### Known limitations

- The aggregates scan all tiles for each of the 8 catalogue entries (about 8 × 144 comparisons per aggregate); adjacency scans all roads for each candidate tile. This is fine at 12×12; measuring it belongs to Phase 10.
- The empty feedback paragraph shows its left border before the first message (Phase 1 styling, to be fixed in Phase 5).

### Questions for the maintainer

1. **The separate `stats` instance:** accept it, and update TINY-CITY.md's instance list?
2. **Economy constants and `connects` in the catalogue:** accept them as catalogue schema?
3. **FORE-ISSUES #13:** file it now against `dev`, or treat it as fixed by `model-changesets`? The same question applies to #5. It affects whether Phase 4 must rely on `<fx-update/>` (planned anyway) for correctness.
4. **The `model-changesets` recalculation slowdown** (2–3× on placements in the Phase 0 probe): should Phase 10 benchmark both branches with the real Phase 2 model?

### Next recommended phase

Phase 3, neighbourhoods and happiness:

- per-house amenity and pollution with Manhattan radii;
- employment coverage;
- happiness;
- infrastructure warnings.

Phase 2's adjacency rule is already in place. The verified catalogue-first and branch-free rules carry over. Do not start it until it is authorized.

---

## Phase 1 — interactive map

| | |
|---|---|
| Authorized phase | Phase 1 only (Phase 0 approved; §4 corrections accepted) |
| Status | **Complete — approved by the maintainer** (decisions on its questions are recorded below) |
| Checkout | branch `dev`, commit `4e600787`, Fore `5.3.0`. Unchanged; nothing committed or pushed. |
| Fore core changes | None |
| Application JavaScript | **0 lines.** The page loads the repository's shared `demo/demo.js` (it imports `index.js` plus demo helpers such as the `fore-corner` back link), like the other game demos. Tiny City has no script of its own. |

**Maintainer decisions applied in this phase:**

- `demo/tiny-city/index.html` with `data/` and `assets/` subfolders.
- A 12×12 release target; larger maps are benchmarks only.
- Aggregate bindings rather than per-tile model items.
- Inline XPath 3.1 and chained calculated nodes; no custom functions for reactive rules.
- UI state to be excluded from undo later (instance opt-out preferred, no core change now).
- One focus target per tile.
- Fore issues recorded separately with reproductions.
- Phase 0 probes preserved as tests.
- No core changes; no application JavaScript.

### How to run

```bash
npm start                                              # Vite dev server on port 8090
# open http://localhost:8090/demo/tiny-city/index.html
npx vitest run test/tiny-city.test.js test/tiny-city-fore-issues.test.js   # unit tests
npx cypress run --spec cypress/e2e/tiny-city.cy.ts     # end to end, needs npm start
```

**Playing:** choose a building in *Tools*, then click (or Tab to and press Enter on) an empty tile.

- *Demolish* clears a tile.
- *Inspect* only selects a tile.
- The inspector shows the selected tile's catalogue data.
- *Reset city* asks for confirmation.

The demo is **not yet linked** from `doc/demos.html`; that belongs to Phase 5.

### Files

| File | Purpose |
|---|---|
| `demo/tiny-city/index.html` | The demo: model, the `apply-tool` action, header, feedback, palette, map, inspector (211 lines) |
| `demo/tiny-city/tiny-city.css` | Functional placeholder styles, responsive layout, and the type → graphic mapping |
| `demo/tiny-city/data/new-city.xml` | Initial scenario: day 1, €10,000, population 0, 144 grass tiles |
| `demo/tiny-city/data/catalog.xml` | Building catalogue: every value from TINY-CITY.md, plus label, description, `purchasable`, `requires-road`, amenity/pollution and their radii |
| `demo/tiny-city/data/ui.xml` | Transient UI state: tool, selected x/y, feedback |
| `demo/tiny-city/assets/*.svg` | 8 placeholder tiles, 64×64. Original and drawn for this demo (CC0); no external requests |
| `demo/tiny-city/FORE-ISSUES.md` | Fore defects and performance issues, with reproductions (new; maintainer request) |
| `test/tiny-city.test.js` | The preserved Phase 0 probes as permanent tests, using the demo's real data files (10 tests) |
| `test/tiny-city-fore-issues.test.js` | Minimal reproductions of the Fore issues (5 `it.fails` + 3 pinned behaviours) |
| `test/data/tiny-city-probe.xml` | Bind targets for `test/tiny-city.test.js` (the demo's statistics arrive in Phase 2) |
| `cypress/e2e/tiny-city.cy.ts` | Phase 1 acceptance, end to end, model and rendered UI (13 tests) |
| `demo/tiny-city/PROGRESS.md` | This report |

### Implementation

**Instances.** There are three XML instances: `city` (first, so it is the default; explicit `id`), `catalog` and `ui`.

- All three are loaded with `src` from `data/`.
- The `ui` instance was first inline (`type="html"`). That silently broke every predicate comparing UI state with the city (FORE-ISSUES #4), so it moved to `data/ui.xml`.
- `<statistics/>` and `<last-day/>` stay empty until Phases 2 and 4.

**Construction, demolition and inspection** all run through one shared action, `<fx-action id="apply-tool">`. A tile trigger sets `ui/x` and `ui/y`, then runs `<fx-call action="apply-tool">`, all inside one `fx-action`, so it is a single outermost action.

`apply-tool` first reads everything the outcome depends on into `fx-var`s, as atomic values: tool, coordinates, tile count, current type, catalogue entry count, cost and funds. Then mutually exclusive `fx-action if="…"` branches run on those snapshots:

| Situation | Result |
|---|---|
| Invalid coordinates | Feedback only |
| Valid build | Treasury `. - $cost` and tile `@type`, plus feedback (one update) |
| Occupied tile | Feedback only |
| Insufficient funds | Feedback only |
| Unknown tool | Feedback only |
| Demolish a building | Tile set to `grass`, no refund or fee |
| Demolish grass | Feedback only |
| Inspect | Selection only |

Because the conditions read snapshots, a branch can never see the state a previous branch just wrote. A rejected action changes neither treasury nor map, which is verified by comparing serialized city state.

**Tile identity** is stable: only `@type` is set, and the test checks node identity.

**Palette.** An `fx-repeat` over `instance('catalog')/building[@purchasable = 'true']` (label, cost, description as `title`), plus fixed *Inspect* and *Demolish* buttons. The selected tool has `aria-pressed="true"`. Selecting a tool writes only to `ui`.

**Map.** An `fx-repeat` over the 144 tiles, laid out as a CSS grid on the repeat host. The column count comes from `--map-width: {instance('city')/map/@width}`, not from CSS. Each tile is a native `<button>` inside `fx-trigger` with:

- `data-type="{@type}"`;
- `aria-label="{label}, column {@x}, row {@y}"` (the label is looked up in the catalogue);
- `aria-current` set on the selected tile.

**Inspector.** An `fx-group` bound to `instance('city')/map/tile[@x = instance('ui')/x][@y = instance('ui')/y]` shows the type, coordinates, description and the catalogue's cost, maintenance, housing, jobs, utility demand/supply and road requirement. While nothing is selected it is non-relevant, and a hint is shown instead. Local conditions are labelled as arriving in later phases.

**Feedback.** A `role="status"` `aria-live="polite"` paragraph shows `ui/feedback`, which every action outcome and tool selection sets. Statistics are not announced.

**Reset.** `fx-confirm` (native confirm dialog) → `fx-reset instance="city"` and `instance="ui"`, plus feedback.

**Keyboard.** All controls are native buttons with a visible `:focus-visible` outline. **There is one tab stop per tile without any core change** (corrects Phase 0 §2.5; see FORE-ISSUES "Corrected Phase 0 assumption"). Enter activates tools and tiles. Focus stays on a tile after building on it, because the tile is updated in place. Tabbing past the map means passing 144 tiles; arrow-key (roving) navigation would need JavaScript or core support, so it is deferred (§5).

### Decisions and rationale

- **All instances are XML files**, because of FORE-ISSUES #4. This also gives clean data with self-closing tiles and a deterministic `fx-reset`.
- **Aggregates are catalogue-first:** `sum(for $b in catalog/building return count(tiles[@type = $b/@type]) * $b/@x)`. The tile-first form misses dependencies recorded only at rebuild (FORE-ISSUES #5). This is not used in Phase 1 itself, but it is the pattern for Phase 2, and the preserved tests use it.
- **One shared `apply-tool` action** rather than 144 copies of the logic in the tile template. The template holds only the coordinate setvalues and an `fx-call`.
- **Graphics come from CSS keyed on `data-type`**, not `<img src="{…}">`. See the deviation below.
- **Undo is not enabled**, because UI changes would become undo steps (FORE-ISSUES #6; maintainer direction is an instance opt-out later).
- **No "Next day" button yet** (Phase 4).

### Test results (run on 2026-12-11, this checkout)

| Command | Result |
|---|---|
| `npx cypress run --spec cypress/e2e/tiny-city.cy.ts` (against the running dev server) | **13 passing**, 0 failing |
| `npx vitest run test/tiny-city.test.js test/tiny-city-fore-issues.test.js` | **13 passed, 5 expected fail** (the `it.fails` defect repros), 0 failed |
| `npm test` (full unit suite) | **124 files passed** (1 skipped); 1166 tests passed, 5 expected fail, 26 skipped, 0 failed |
| `npx prettier --write` on the three new test files | formatted. `npm run lint` excludes `test/` and `cypress/` via `.eslintignore`, so lint does not cover them |
| Manual check (Playwright, Chrome) | wide and 420 px layouts; Tab order; build, reject and inspect; no console errors or warnings on load |

Each `it.fails` was also run as a plain `it` to confirm it fails on its intended assertion. The Cypress spec asserts **no `console.error`** in every test.

**Phase 1 acceptance → evidence** (`cypress/e2e/tiny-city.cy.ts`):

| Acceptance criterion | Covered by |
|---|---|
| 144 unique tiles (model coordinates and accessible names) | "starts with 144 unique grass tiles…" |
| House placement 10000 → 9500 (model, header, tile, inspector, feedback) | "builds a house…" |
| Occupied tile rejected atomically | "rejects building on an occupied tile…" (city serialization unchanged) |
| Insufficient funds rejected atomically | "rejects a building the treasury cannot pay for…" (5 factories → €0, 6th refused, road refused) |
| Demolition leaves treasury unchanged | "demolishes without refund or fee" |
| Selecting a tool does not mutate the city | "selecting tools never mutates the city" (all 9 tools) |
| Keyboard operation | "is keyboard operable…" (`cy.press(Tab)`, Enter on tool and tile, one stop per tile) |
| Reset restores the initial state | "resets to the initial scenario after confirmation" and "keeps the city when the reset is cancelled" |
| No console errors | `afterEach` in every test |
| Also covered | palette generated from catalogue; tile node identity kept; inspection does not mutate; live region |

### Deviations from the specification

1. **Asset references live in `tiny-city.css`, keyed by type, not in the catalogue.** A templated `<img src>` would be fetched before evaluation (FORE-ISSUES #12, not verified by execution). The catalogue still supplies labels, costs, capacities and effects. Revisit in Phase 5: a non-fetching attribute, or an SVG sprite, could restore catalogue-driven assets.
2. **The `ui` instance is an XML file, not inline markup** (FORE-ISSUES #4).
3. **Catalogue attribute names:**
   - `requires-road` (true/false);
   - effects as `amenity`/`amenity-radius` (park) and `pollution`/`pollution-radius` (factory);
   - added `label`, `description` and `purchasable` (grass is `false`).
4. **Reset uses the native `confirm()` dialog** through `fx-confirm`. It is functional and keyboard-accessible, but not styleable; revisit in Phase 5.

### Known defects and limitations

- **Tab order:** 144 tile stops between the palette and the inspector (no roving tabindex without JS or core support).
- **Repeated feedback:** an identical feedback text repeated (for example the same rejection twice) may not be re-announced by screen readers, because the live region text does not change.
- **Browser coverage:** tested in Chrome/Electron only; keyboard behaviour in Firefox and Safari is not verified.
- **Graphics:** placeholders only.
- **Navigation:** the demo is not linked from `doc/demos.html` yet.

### Corrections to Phase 0 findings (discovered in Phase 1)

| Phase 0 statement | Correction |
|---|---|
| §2.3: `fx-setvalue/@value` is evaluated relative to the target node | Only outside repeats. **Inside a repeat item it is evaluated against the repeat item** (FORE-ISSUES #7). Phase 0's P5 (`value="@x"` in a tile template) was already consistent with this. |
| §2.5 / §5.3: two tab stops per tile | **One** tab stop. `fx-repeatitem` uses `delegatesFocus`, so the item is skipped (verified with Playwright and Cypress in Chrome). |
| §2.1: inline `type="html"` instances are fine | Not when mixed with XML instances in a predicate (FORE-ISSUES #4). Use XML files. |
| §2.1/2.2: cross-instance dependencies are tracked | True, but only for nodes read **at the last rebuild** (FORE-ISSUES #5). Use catalogue-first aggregates. |
| §3.1: inline `ui` instance pattern | Replaced by `<fx-instance id="ui" src="data/ui.xml">`. |
| §3.2: tile-first aggregate pattern | Replaced by the catalogue-first pattern. |

### Questions for the maintainer

1. **Assets:** keep the CSS mapping (deviation 1), or should Phase 5 restore catalogue-driven asset references, for example through an SVG sprite with `<use href>`?
2. **Tab order:** are 144 sequential tab stops acceptable for v0.1, or should a skip link around the map, or roving focus (needs JS or core), be planned?
3. **Fore issues:** FORE-ISSUES.md #4 and #5 are silent and easy to hit. Do you want them raised as GitHub issues? I have not created any.

**Maintainer answers** (given with the Phase 2 authorization):

1. Keep the CSS mapping for now. Catalogue-driven graphics remain the goal; investigate SVG sprites in Phase 5.
2. One tab stop per tile is accepted for v0.1. Plan native skip navigation (planned in Phase 2); roving focus and arrow keys are deferred.
3. Keep confirmed defects in FORE-ISSUES.md and prepare separate issue descriptions (done in Phase 2: `issues/`); do not modify Fore core. #5 is to be treated as a correctness defect. Undo stays disabled until the instance-level undo exclusion question is resolved.

### Next recommended phase

**Phase 2 — reactive statistics.** Add the statistics elements to `data/new-city.xml` and bind them with catalogue-first aggregate calculates, chained through `statistics/*`. It is ready to start; the questions above do not block it.

---

## Phase 0 — repository and capability audit

| | |
|---|---|
| Authorized phase | Phase 0 only |
| Status | **Complete — approved by the maintainer** (corrections found later are listed under Phase 1) |
| Checkout | branch `dev`, commit `4e600787` ("Execute the action fx-call calls, instead of only performing it"), Fore `5.3.0` |
| Working tree at start | `M README.md`, untracked `demo/tiny-city/`, `ts/` (all pre-existing, untouched) |
| Files changed | `demo/tiny-city/PROGRESS.md` (new). Nothing else. |
| Fore core changes | None |
| Commits / pushes | None |
| Application JS | 0 lines (no game code written) |

### Method

Evidence levels used throughout:

- **EXEC** — verified by execution in a temporary Vitest browser probe (real Chrome, same harness as `npm test`).
- **SRC** — verified by source inspection (file:line given).
- **UNVERIFIED** — inferred or not tested; listed explicitly.

The probes were temporary files `test/zz-tiny-city-probe*.test.js`. They were run with
`npx vitest run test/zz-tiny-city-probe.test.js test/zz-tiny-city-probe3.test.js`, then **removed from `test/`**. Nothing was committed. They built a full 12×12 city instance (144 `<tile>` elements), a catalogue instance, a UI instance and the bind/action patterns proposed below. Each probe is described with its result in the evidence sections; the results are reproduced from the run logs. The full unit suite and Cypress were **not** run (no Fore code changed).

---

## 1. Summary of findings

**Go for Phase 1**, with the specification corrections in §4. Every mechanism the game needs exists in current Fore and was demonstrated by execution on a 144-tile map. Five authoring rules must be followed (§3), and three Fore issues should be decided by the maintainer (§5).

What works as the specification hopes:

- **Cross-instance calculates.** Aggregates over the 144 tiles joined against `instance('catalog')`, recalculated when a tile's `@type` changes and when a catalogue value changes (EXEC).
- **Spatial rules in pure XPath 3.1.** Manhattan neighbourhoods, radius rules and clamps all work, with correct dependency tracking in both directions (build and demolish) (EXEC).
- **Atomic, guarded construction.** One `<fx-action if="…">` gives one update and one undo step. Rejected builds change nothing (EXEC).
- **Next Day with true pre-turn snapshots.** `fx-var` + `number()` gives snapshots, writes are committed once, and an explicit `<fx-update/>` then makes post-turn derived values available inside the same action (EXEC).
- **Undo/redo, reset and recalculation.** Undo/redo restore all instances and recompute derived values. `fx-reset` restores the load-time state (EXEC).
- **Tile rendering.** A 144-tile `fx-repeat` with `{…}` template expressions in `class`/`style`/`aria-label` updates the clicked tile's class (EXEC).

What the specification must change, or what needs care:

- **Expression context.** Calculate expressions are evaluated with the **bound node as context**. `fx-setvalue/@value` is evaluated with the **target node** as context. Paths must be written accordingly (two probe failures were caused by exactly this, not by Fore).
- **XPath, not XQuery.** Bind and action expressions are **XPath 3.1, not XQuery**: no `for … let … return` FLWOR, no `declare function`. `current()` is a stub.
- **Custom functions.** Model reads inside `fx-function` bodies are **not dependency-tracked**, and XPath functions declared with a numeric return type return **empty**. Do not put game rules in `fx-function`s.
- **Stale reads mid-action.** Calculated values read after a mutation **in the same action are stale** until the outermost action ends, or until an explicit `<fx-update/>`.
- **UI state and undo.** UI state in the same model **becomes undo steps** (selecting a tool is undoable and undoes before the last build). This needs a decision before Phase 6.
- **Rebuild cost.** It grows superlinearly with map size; this matters for Next Day (which needs one rebuild via `fx-update`) and for Phase 10, not for 12×12.

---

## 2. Capability evidence

### 2.1 Instances, loading, cross-instance references, initialisation

| Capability | Result | Evidence |
|---|---|---|
| Multiple instances, `instance('id')` | ✅ EXEC | Probes used `default`, `catalog`, `ui`. `instance('id')` returns the root **element** (SRC `src/xpath-evaluation.js:2408-2465`), so `instance('city')/map/tile` is correct. |
| Inline XML | ✅ EXEC, with constraint | Inline content requires `type="html"` (SRC `src/fx-instance.js:433-465`; inline `type="xml"` is rejected). HTML parsing means **no self-closing tags** (`<tile …></tile>`) and lower-cased names. |
| External XML (`src`) | ✅ SRC | `src="url"`, `src="localStore:key"`, `#querystring` (`src/fx-instance.js:40-54`; tests `test/fx-instance-loading.test.js`, `test/data-src.test.js`). Parsed as `application/xml`, so self-closing tiles are fine. |
| Default instance id | ✅ SRC | First instance is default; its id is `default` unless set (`src/fx-instance.js:109-151`, `test/instance-default.test.js`). **The authoring check flags `instance('default')`** when no element has `id="default"` (`src/authoring-check.js:76-97`). So give the first instance an explicit `id="city"`. |
| Init order | ✅ SRC | `model-construct` → all `instance.init()` in parallel → `model-construct-done` → `updateModel()` (`src/fx-model.js:399-480`). UI processing starts after `model-construct-done` (`src/fx-fore.js:146`). The `ready` event is fired at `src/fx-fore.js:1834`. |
| Cross-instance dependency tracking | ✅ EXEC + SRC | Touched nodes are canonicalised with **their own** instance id (`src/fx-bind.js:325-330`). Probe 3: a catalogue `@cost` edit recalculated an inline `sum(for $t … instance('catalog')/building[@type=$t/@type]/@cost)` (800 → 1300). Existing coverage: Cypress `cypress/e2e/bind-cross-instance-relevant.cy.ts`. There is **no unit test** for cross-instance `calculate`. |

### 2.2 Calculated bindings, aggregation, functions

| Capability | Result | Evidence |
|---|---|---|
| `calculate` on element and **attribute** nodes | ✅ EXEC | `statistics/*` elements, and `map/tile/@amenity` (144 attribute nodes). `src/fx-bind.js:386-434`, `test/bind.test.js:393`. |
| **Calculate context = bound node** | ⚠️ EXEC | `count(map/tile[@type='road'])` bound to `statistics/roads` was always 0. It is correct as `count(instance('city')/map/tile[...])` or `../../map/tile`. XForms semantics; not a bug. |
| Aggregation joined to catalogue | ✅ EXEC | `sum(for $t in instance('city')/map/tile return number((instance('catalog')/building[@type=$t/@type]/@housing, 0)[1]))` went 0 → 10 (house) → 0 (demolished). |
| Road adjacency (orthogonal only) | ✅ EXEC | `exists(instance('city')/map/tile[@type='road'][abs(@x - $t/@x) + abs(@y - $t/@y) = 1])`: house alone gives 0, adjacent road gives 10, demolish gives 0. Also verified with a `some … satisfies` variant. Diagonal/edge cases are not yet probed (Phase 3 acceptance). |
| Manhattan radius effects, clamp, mean | ✅ EXEC | Per-house amenity: park at distance 2 → 10; park at distance 3 → still 10 (ignored); factory at distance 3 → −10; park removed → −20. `avg` over houses → −20. Verified in both per-tile-bind form **and** single-aggregate form (§3.4). |
| Calculate → calculate chains | ✅ EXEC | `statistics/amenity` (avg of per-tile calculated `@amenity`) updated correctly. A deeper chain order is flagged UNVERIFIED in SRC (`src/fx-model.js:1016` adds only `dep → changed` edges); Phase 2 must test a 3-level chain (capacity → effective → employment → happiness). |
| Selective recalculation | ✅ SRC | Only dependants of changed paths are recomputed (`src/fx-model.js:990-1030`; `test/model.test.js:285,362`). Probe: 13 model items, 9 computes per Next Day. |
| Cycle detection | ✅ SRC | `compute-exception` + throw "Cyclic" (`src/dep_graph.js:50-96`, `test/dep.test.js:184,250,274`). |
| XPath engine / language | ✅ EXEC | fontoxpath ^3.34, `XPATH_3_1_LANGUAGE` everywhere (`src/xpath-evaluation.js:1569`). A mixed `for $s in … let $b := … return` fails with **XPST0003 "Use of XQuery FLWOR expressions in XPath is not allowed"**. Use `for … return let … return …`. Simple `let $a := …, $b := … return` is fine. |
| Math functions | ✅ EXEC | `math:pow(2,3)=8`, `math:sqrt(16)=4`, `abs(-2)=2`, `round(2.5)=3`, `floor(2.7)=2`, `max((1,5,3))=5`, `sum(())=0`, **`avg(())` = empty** (guard it). |
| `current()` | ❌ SRC | Stub that returns `null` (`src/xpath-evaluation.js:2241-2271`). Use `for $t in …` or `let $t := . return …`. |
| `fx-function` — availability | ✅ EXEC | `<fx-function signature="local:f($t as xs:string)" type="text/xpath">…</fx-function>` (`src/functions/registerFunction.js`; `test/function.test.js`). Registration is **global and first-wins** by name and arity. |
| `fx-function` — **numeric return types** | ❌ EXEC (likely defect) | `as xs:integer` / `as xs:double` / `as xs:decimal` on `text/xpath` functions return **empty**, in calculates and templates. `as item()*`, `as xs:string` and an omitted return type work. Existing tests only cover string returns for XPath functions. |
| `fx-function` — **dependency tracking** | ❌ EXEC + SRC | The body is evaluated without the caller's dom facade (`src/functions/registerFunction.js:139-156`). A calculate calling `local:cost('house')` that reads the catalogue internally stayed at 500 after the catalogue was set to 1000. Passing the catalogue element as an argument doesn't help either (the attribute is read inside the body). Template expressions only appear correct because custom-prefixed functions are treated as volatile (re-evaluated on every refresh, `src/template-dependency-tracker.js:8-9`). |

### 2.3 Actions, variables, batching, transactions

| Capability | Result | Evidence |
|---|---|---|
| Batching | ✅ EXEC + SRC | The update cycle runs once, at the end of the **outermost** action (`src/actions/abstract-action.js:344-364, 586-632`). Nested setvalues only mark `needsUpdate`. |
| **Stale derived values mid-action** | ⚠️ EXEC | Inside one `fx-action`: var `pre` → set tile to house → var `mid` → `pre|mid = 0|0`; after the action housing = 10. |
| `<fx-update/>` mid-action | ✅ EXEC | Runs `rebuild` → `recalculate` → `revalidate` synchronously (`src/actions/fx-update.js:20`, `src/fx-model.js:645-680`). After it, derived values are fresh (P3b: 10; Next Day: `staleWF=0 freshWF=6`). It costs **one rebuild** (see §2.6). |
| `fx-trigger` granularity | ⚠️ SRC | Direct children of `fx-trigger` each run as their **own** outermost action: separate update and separate undo step (`src/ui/fx-trigger.js:126-156`). Wrap multi-step logic in `<fx-action>`. |
| `if` / `while` / `iterate` / `delay` | ✅ EXEC (`if`) + SRC | `if` is evaluated just before the action runs (`abstract-action.js:391-402`). Probe: building on an occupied tile left treasury 9500 and the map unchanged. |
| `fx-var` | ✅ EXEC + SRC | Allowed in `fx-action`/`fx-trigger`/UI/model; lexical scope (`src/variable-scope.js:13-37`). Inside actions it is evaluated **once, in sequence** (`src/actions/fx-action.js:82-88`; `test/var.test.js:160,225`). Atomic values (`number(...)`) are true snapshots; node-valued vars are live references. Hyphenated names work (`$pre-housing`). |
| `fx-setvalue/@value` context | ⚠️ EXEC | Evaluated relative to the **target node** (`. - $cost` works; reading a sibling needs `../`). |
| Event plumbing | ✅ SRC | `event`/`target` attributes; `fx-dispatch` with `fx-property` → `event('name')`. The `observer` attribute is declared but **never read** (`abstract-action.js:86`). The `fx-dispatch` handler is not awaited (UNVERIFIED in practice); **do not** build the day transition on dispatched events. |
| Reset | ✅ EXEC | `<fx-reset instance="city">` restores the load-time data (`src/fx-instance.js:226-238`). The `instance` attribute is **required**: without it the element only dispatches an error. Probe: treasury 1 → 10000, tile → grass, housing → 0. `fx-reset` runs its own immediate update (`src/actions/fx-reset.js:45-48`). |
| Confirmation | ✅ SRC | `fx-confirm` wraps child actions (`src/actions/fx-confirm.js`, `test/fx-confirm.test.js`). It uses a native confirm dialog (UNVERIFIED for styling/accessibility). |
| Append history | ✅ SRC | `fx-insert` with `ref`/`origin`/`position` (`src/actions/fx-insert.js:63-65`; `test/insert.test.js`). Not probed. |

### 2.4 UndoManager and persistence

| Capability | Result | Evidence |
|---|---|---|
| Activation | ✅ EXEC | `<fx-model undo>` (`src/fx-model.js:405-412`), optional `undo-depth`, `keyboard-shortcuts` for Ctrl+Z. Actions are `<fx-undo/>`/`<fx-redo/>`; events are `undo-done`/`redo-done`. |
| Transaction = outermost action | ✅ EXEC | The guarded build (two setvalues inside one `fx-action`) produced **one** step. A complete Next Day produced **one** step. Undo of the 2nd day restored day 2, treasury 9990, population 10 **and** recomputed `workforce` = 6. |
| Snapshot scope | ⚠️ EXEC + SRC | Snapshot clones **all instances of the model** (`src/UndoManager.js:243-256`). Probe: build (1 step) → select another tool in `ui` (2 steps). One undo then reverted **only the tool selection**, so the build stayed. History and derived values are restored with the snapshot; derived values are then recomputed. |
| Failed `if` | UNVERIFIED | `fx-action` always sets `needsUpdate`, so a rejected build probably records an empty undo step (SRC inference). Test in Phase 6. |
| Persistence | ✅ SRC | `fx-submission`: `replace="instance"` / `none` / `download`; `localStore:key` URLs for get/post/delete (`src/fx-submission.js:216-258, 693-710`); `fx-upload` for files. Import validation must be expressed in XPath before `fx-replace`/`fx-setvalue`, or in a staging instance. Not probed. |

### 2.5 Repeat, templates, UI

| Capability | Result | Evidence |
|---|---|---|
| DOM structure | ✅ EXEC | `fx-repeat` > `fx-repeatitem` > template content; 144 items. The template is a `<template>` child. The repeat's shadow list is `display:contents` (`src/ui/fx-repeat.js:449-473`), so `display:grid` goes **on the `fx-repeat` host** and each `fx-repeatitem` is a grid cell (pattern: `demo/fore-vs-fore.html:45-62`). |
| Context, event targeting | ✅ EXEC | Actions inside a templated `fx-trigger` run with the tile as context: `@x`, `@y`, `@type` work. Clicking tile 15 set `ui/x=3, ui/y=2` and changed only that tile. |
| `{…}` template expressions | ✅ EXEC | `class="tile {@type}"` → `tile grass` → `tile house` after the click. `aria-label="{@type} at {@x},{@y}"` and `style="--x:{@x}"` work. No nested braces (`src/fx-fore.js:1593-1644`). |
| Template refresh | ✅ SRC | Re-evaluated only when a touched node is dirty (`src/template-dependency-tracker.js:116-126`). **Volatile** (re-evaluated on every refresh): `$var`, `index(`, `position(`, `current(`, `event(`, prefixed custom functions (`:8-9`). Keep tile templates free of those. |
| Repeat refresh | ✅ SRC | Positional diff, not keyed; items are rebound only when the node identity at a position changes (`src/ui/fx-repeat.js:1889-2025`). Mutating `@type` in place (as the specification requires) never re-creates items. |
| SVG in templates | ✅ SRC / UNVERIFIED by execution | The template scan uses `*` (`src/fx-fore.js:1381`). `demo/neon-turf.html:355-444` binds `{…}` on SVG attributes (Cypress `neon-turf.cy.ts` exists, not run here). |
| Keyboard | ⚠️ SRC | A native `<button>` inside `fx-trigger` is keyboard-operable. **But every `fx-repeatitem` also gets `tabindex="0"` and `role="listitem"`** (`src/ui/fx-repeatitem.js:57-60`), which means two tab stops per tile (288 for the map). Clicking or focusing an item triggers a full `fore.refresh()` (`fx-repeatitem.js:29-31,74-93`). `fx-trigger` logs `console.log('target', …)` on every mousedown (`src/ui/fx-trigger.js:35-38`). |

### 2.6 Performance (indicative, not a benchmark)

Headless Chrome via Vitest, developer laptop, single run, no warm-up. Values are wall-clock ms of `performActions()`, including update and refresh.

| Map | Model design | Init (repeat + model) | Placement | Next Day (incl. `fx-update`) | Rebuild alone |
|---|---|---|---|---|---|
| 12×12 | per-tile `@amenity` binds (157 model items) | 113 | 22–69 (no repeat) / 120 (via repeat click) | 85 | 48 |
| 12×12 | single aggregate amenity bind (13 model items) | — | 33 | 58 | 38 |
| 20×20 | per-tile | 401 | 87 / 223 | 284 | 240 |
| 32×32 | per-tile | 1628 | 214 / 453 | 1423 | 1355 |
| 32×32 | single aggregate | — | 178 | 933 | 891 |

What these numbers show:

- 12×12 is comfortably interactive.
- **Rebuild** (graph construction with dependency-tracked evaluation of every bind) is the scaling problem. It grows roughly with tiles² because the spatial and aggregate expressions touch every tile per evaluation.
- Rebuild happens at init, on `fx-update`, and whenever a bind's **`ref` predicate** reads a changed node (`refPredicateNeedsRebuild`, `src/fx-model.js:935`). Ordinary placements only recalculate.
- Related source-level costs, not individually measured: linear scans in `getInstanceIdForNode` (`fx-model.js:1451`), `resolveModelItem` (`fx-bind.js:286-298`) and `refPredicateNeedsRebuild` (`fx-model.js:937-939`).

---

## 3. Recommended exact markup patterns

All of these were executed in the probe, except where noted.

### 3.1 Instances

```html
<fx-model undo>
  <!-- first instance = default; explicit id keeps instance('city') valid for the authoring check -->
  <fx-instance id="city" src="data/new-city.xml"></fx-instance>        <!-- src: not probed; inline type="html" was -->
  <fx-instance id="catalog" src="data/catalog.xml"></fx-instance>
  <fx-instance id="ui" type="html"><ui><tool>house</tool><x></x><y></y><feedback></feedback></ui></fx-instance>
  …
</fx-model>
```

An external XML file is preferable to 144 inline tiles: it gives clean markup, self-closing tags are allowed, and it is reusable for reset, scenarios and tests.

### 3.2 Aggregates (bound in `statistics`, written with absolute instance paths)

```html
<fx-bind ref="statistics/installed-housing"
  calculate="sum(for $t in instance('city')/map/tile
                 return number((instance('catalog')/building[@type = $t/@type]/@housing, 0)[1]))"></fx-bind>
```

Road-enabled variant (orthogonal adjacency):

```html
calculate="sum(for $t in instance('city')/map/tile[@type = instance('catalog')/building[@road = 'true']/@type]
               return if (exists(instance('city')/map/tile[@type = 'road'][abs(@x - $t/@x) + abs(@y - $t/@y) = 1]))
                      then number(instance('catalog')/building[@type = $t/@type]/@housing) else 0)"
```

Reuse is achieved by **chaining calculated nodes** (`statistics/energy-coverage` reads `../energy-supply` and `../energy-demand`), not by `fx-function`s (§2.2).

### 3.3 Guarded atomic construction (one update, one undo step)

```html
<fx-action if="instance('city')/map/tile[@x = instance('ui')/x][@y = instance('ui')/y]/@type = 'grass'
               and number(instance('city')/treasury) ge number(instance('catalog')/building[@type = instance('ui')/tool]/@cost)">
  <fx-setvalue ref="instance('city')/treasury"
               value=". - number(instance('catalog')/building[@type = instance('ui')/tool]/@cost)"></fx-setvalue>
  <fx-setvalue ref="instance('city')/map/tile[@x = instance('ui')/x][@y = instance('ui')/y]/@type"
               value="instance('ui')/tool"></fx-setvalue>
</fx-action>
```

Rejection feedback needs a sibling `fx-action` with the negated condition. The condition must be evaluated *before* the build mutates (snapshot it into an `fx-var` first) — design in Phase 1.

### 3.4 Spatial rules — prefer one aggregate bind per city statistic

```html
<fx-bind ref="statistics/amenity" calculate="
  let $tiles := instance('city')/map/tile,
      $houses := $tiles[@type = 'house'],
      $src := $tiles[@type = ('park', 'factory')]
  return if (empty($houses)) then 0 else avg(
    for $h in $houses return max((-40, min((20, sum(
      for $s in $src return
        let $b := instance('catalog')/building[@type = $s/@type]
        return if (abs($s/@x - $h/@x) + abs($s/@y - $h/@y) le number($b/@radius))
               then number($b/@effect) else 0))))))"></fx-bind>
```

This version cuts model items from 157 to 13 and rebuilds ~20–35% faster than per-tile binds (38 vs 48 ms at 12×12, 891 vs 1355 ms at 32×32). Do **not** use binds whose `ref` predicate depends on `@type` (such as `map/tile[@type='house']/@amenity`): every type change would force a full rebuild.

Per-tile values for the inspector and overlays should be computed where they are displayed, with template expressions on the selected tile or the repeat item. Their cost must be measured in Phase 3/7.

### 3.5 Next Day (snapshot → commit once → explicit update → post-turn evaluation)

```html
<fx-action>
  <fx-var name="pre-housing" value="number(instance('city')/statistics/effective-housing)"></fx-var>
  <fx-var name="pre-happiness" value="number(instance('city')/statistics/happiness)"></fx-var>
  <fx-var name="pre-balance" value="number(instance('city')/statistics/balance)"></fx-var>
  <fx-var name="pre-pop" value="number(instance('city')/population)"></fx-var>
  <fx-var name="target" value="floor($pre-housing * $pre-happiness div 100)"></fx-var>
  <fx-var name="new-pop" value="max((0, $pre-pop + max((-10, min((10, $target - $pre-pop))))))"></fx-var>
  <fx-setvalue ref="instance('city')/treasury" value=". + $pre-balance"></fx-setvalue>
  <fx-setvalue ref="instance('city')/population" value="$new-pop"></fx-setvalue>
  <fx-setvalue ref="instance('city')/day" value=". + 1"></fx-setvalue>
  <!-- report / history insert here, from the $pre-* snapshots -->
  <fx-update></fx-update>   <!-- the one documented lifecycle step: post-turn derived values become fresh -->
  <fx-setvalue ref="instance('city')/success-streak"
               value="if (number(../population) ge 100 and number(../statistics/happiness) ge 75
                          and number(../statistics/balance) ge 0) then . + 1 else 0"></fx-setvalue>
</fx-action>
```

Executed with a simplified rule set: day 1 → 2 → 3, population 0 → 10 → 20, treasury −10 per day, `staleWF/freshWF` = `0/6` then `6/12`, one undo step per day. Refreshing never changes the day, because time advances only in this action.

### 3.6 Map

```html
<fx-repeat id="map" ref="instance('city')/map/tile" class="map"> <!-- .map { display:grid; grid-template-columns: repeat(12, 1fr) } -->
  <template>
    <fx-trigger class="tile {@type}">
      <button type="button" aria-label="{@type} at {@x}, {@y}">…</button>
      <fx-action>
        <fx-setvalue ref="instance('ui')/x" value="@x"></fx-setvalue>
        <fx-setvalue ref="instance('ui')/y" value="@y"></fx-setvalue>
      </fx-action>
    </fx-trigger>
  </template>
</fx-repeat>
```

Load Fore like the other game demos (`demo/minesweeper.html:9-11,225`): `vars.css`, `fore.css`, `demo.css` and `<script type="module" src="../demo.js">`. `demo/demo.js` is shared repository infrastructure (it imports `index.js`), not application JS.

---

## 4. Proposed specification corrections

1. **Instance syntax.** The first instance is `id="city"`; refer to it as `instance('city')` everywhere. Prefer an external `data/*.xml` for the initial city and the catalogue.
2. **Expression context.** State that `calculate` is evaluated in the context of the bound node and `fx-setvalue/@value` in the context of the target node. Use absolute `instance('…')/…` paths in game rules.
3. **"Reusable XPath/XQuery expressions"** → "chained calculated nodes in `statistics`". Bind and action expressions are XPath 3.1 only. Do not use `fx-function` for rules (no dependency tracking; numeric return types broken).
4. **Per-tile derived state.** Do not store per-tile derived values in the model in v0.1. Compute city-level statistics with aggregate binds, and per-tile display values in templates. "Avoid per-tile global scans when only houses need calculations" (Phase 3) is achievable via `$tiles[@type='house']` inside one aggregate, not via a predicate-filtered bind.
5. **Next Day step 6.** Document `<fx-update/>` after the commit as the single supported lifecycle step. Acknowledge that it causes one rebuild (≈40–50 ms at 12×12).
6. **Numeric edge cases.** `avg(())` is empty; `round(2.5) = 3` (half toward +∞, so `round(-2.5) = -2`). Guard zero demand with `if`. The specification already asks for this; restate it as a test.
7. **Undo granularity.** Construction and demolition must be wrapped in `fx-action` (not direct `fx-trigger` children) to become one step. UI-instance changes currently also become undo steps (§5.1).
8. **Reset.** `fx-reset` needs `instance="…"` per instance (city, ui, history), and resets to load-time data.
9. **Keyboard model.** The specification should decide between the default (two tab stops per tile, 288 for the map) and a single focusable element per tile. The latter needs either `fx-repeatitem` focus behaviour to change or a different element structure (§5.3).
10. **Phase 2/4 acceptance arithmetic** was checked and is consistent with the catalogue: maintenance 5+8+30+1+2+10+8 = 64; jobs 50; energy demand 20; water demand 10; the first-day cost for house+road+solar+water is 24. Initial happiness with population 0 and no amenities is 40+25+20+15 = 100. A rough route to the objective (10 houses, ~6 shops, roads, 1 solar, 1 water tower) is economically positive (≈ +400/day at 100 inhabitants) and takes ≥10 days of migration; this will be verified in Phase 4.

## 5. Unresolved questions for the maintainer

1. **UI state vs undo (Phase 6 blocker, not Phase 1).** All instances of a model are snapshotted. Choosing a tool, or inspecting a tile, creates undo steps and interleaves with builds. Options:
   - (a) accept it;
   - (b) host the UI state in a separate `fx-fore`/model (UNVERIFIED whether a nested model's actions can target the parent `city` instance cleanly);
   - (c) a small core feature such as an undo opt-out on `fx-instance` (needs approval).

   Which direction do you prefer?
2. **Core defects found (no changes made).** May these be raised or fixed separately?
   - (a) XPath `fx-function` with a numeric return type returns empty;
   - (b) `fx-function` bodies are not dependency-tracked;
   - (c) `current()` is a stub;
   - (d) the stray `console.log('target', …)` in `fx-trigger` on mousedown;
   - (e) the declared-but-unused `observer` attribute on actions.
3. **Tile focus.** Is it acceptable for each tile to have two tab stops (`fx-repeatitem tabindex=0` plus the button)? If not, is a core option to suppress repeat-item focusability acceptable?
4. **Rejected-action undo steps.** If a rejected `fx-action if=` turns out to record an empty undo step (to be verified), should that be fixed in core?
5. **Scale goal.** Rebuild cost is ~1.4 s at 32×32 with these rules. Is 32×32 a release goal (it would need rebuild optimisation in core) or a benchmark only?
6. **Demo location.** Should it be `demo/tiny-city/index.html` with `data/` and `assets/` subfolders (precedent: `demo/foreign-samples/`, `demo/booking/`), linked from the Fun section of `doc/demos.html` with `class="updated"`?

## 6. Repository conventions confirmed

- Dev server: `npm start` (Vite, port 8090).
- Unit tests: `npm test` (Vitest browser mode, `test/**/*.test.js`).
- E2E: `npx cypress run --spec cypress/e2e/<spec>.cy.ts` with `baseUrl` `http://localhost:8090/demo/`. Pattern: `cypress/e2e/minesweeper.cy.ts`.
- CI (`.github/workflows/main.yml`): build, unit tests, coverage check, package verification, Cypress run.
- Authoring check: on by default after `ready` (`src/fx-fore.js:1849-1866`); disable with `no-check`. It checks `instance()`/`index()` ids, action targets and `fx-reset instance`.
- Debug tools: `?debug` (fx-debugger), `?lens` / `<fx-lens>` (`tools/debug/`); `model.debugInfo` exposes rebuild/recalculate counts and per-phase timings (used for §2.6). `devtools/` contains only untracked `node_modules`; there is no Fore DevTools integration in this checkout.

## 7. Known defects / deviations

- No game code; no deviations from the authorized scope.
- §2.6 timings are single-run indications only.
- Not verified by execution: SVG template bindings, external `src` loading for the city, `fx-insert` history, the `fx-confirm` UX, persistence, and keyboard behaviour in a real page.

## 8. Next recommended phase

**Phase 1 — GO**, using the patterns in §3 and the corrections in §4. Phase 1 should also turn the probe scenarios into permanent tests in a Tiny City test file: cross-instance aggregate, guarded build atomicity, reset, and repeat class update. Question §5.1 must be answered before Phase 6. Questions §5.3 and §5.6 would ideally be answered before Phase 1.

## Merge of `model-changesets` `19a3afc5`

**What came in:** `dev` up to `9b19fdc3` and the single evaluation of facets whose reads depend on values. `src/` is identical to `model-changesets`; the one conflict, `fx-insert` position `first`/`last` (fixed independently here in `7e5e1dc8`), was resolved with the branch's version.

**Effect**, developed cities, median ms (`dev` / before / after):

| | 12×12 | 20×20 | 32×32 |
|---|---|---|---|
| Place a house | 238 / 435 / 291 | 587 / 1223 / 764 | 1721 / 4012 / 2418 |
| Demolish | 237 / 350 / 244 | 582 / 933 / 609 | 1716 / 2772 / 1761 |
| Next day | 452 / 451 / 434 | 1102 / 1016 / 967 | 3647 / 2862 / 2717 |

After placing a house and then a factory, `dev` at `9b19fdc3` showed a `runway` computed from the earlier expenses; with `model-changesets` it matches the new ones.

**Checks:** `npm test` 1500 passed, 4 expected fail; `npm run test:model` 119 passed; Cypress 283 passed, 2 skipped; `npm run build` succeeded.

## Replay, step 1 — demo game (2026-12-14, awaiting review)

A "Demo game" panel plays a recorded game move by move through `apply-tool` and `next-day`: Watch, Pause, Play, Step, Back to my city. The demo is the balancing route "mixed: shop + park" (`data/demo-route.xml`, 37 moves, objective reached on day 14). The player's city is set aside in `instance('backup')` and restored afterwards; tools, Next Day, Reset, Save and load and Creative mode are hidden while the demo is on the map. No application JavaScript, no Fore core changes.

- Clock: one `fx-action` with `while` and `delay="500"` per demo session; Play and Pause flip `replay/@playing`. A delayed loop cannot be cancelled, and `delay` is read once, so there is one speed.
- Known edge: leaving and reopening the demo within one tick should leave two clocks running (double speed, moves still in order); inferred from the code, not reproduced.
- Verified: `cypress/e2e/tiny-city-replay.cy.ts`; `tiny-city*.cy.ts` and the Tiny City unit tests pass (Chrome only).
- Not started: recording the player's own games (needs a move list in the save format), a live virtual player.

## "Under the hood" dialog (2026-12-14)

A dialog, opened from the header, explains the technique: live figures of the current city, counts of the model (15 instances, 56 calculated values) and the dependency graph after the demo game (836 nodes, 5,068 dependencies, read from `model.mainGraph`). The static figures are a snapshot; only the instance and calculation counts are checked by a test. It will probably be worked on more. Response times are kept here only, not in the demo.

### Response times (2026-12-14)

`node scripts/tiny-city-bench.mjs --sizes=12 --only=actions`, 12×12, from click to updated screen, median of 10. Apple M2, 24 GB, headless Chrome 158, Vite dev server (unbundled source).

| Action | Empty, ms | Developed (72 buildings), ms | Calculations run, developed |
|---|---|---|---|
| Select a tile | 69 | 67 | 0 |
| Demolish | 94 | 142 | 35 |
| Place a road | 119 | 154 | 60 |
| Place a house | 120 | 160 | 58 |
| Place a park | 101 | 165 | 43 |
| Next day | 342 | 363 | 23 |

The Phase 10 baseline had 570 ms for placing a house in the developed city.
