# Tiny City — product and architecture specification

Status: v0.1 in progress. Phases 0–9 approved; Phase 10 (performance baseline) awaiting review. Decisions taken during implementation are recorded under [Accepted decisions](#accepted-decisions) and folded into the sections below.

## Purpose
Build a charming, playable city-building game that demonstrates Fore as a general-purpose data-driven application framework. The city is the model, not a second state store hidden behind the UI. Target zero application-specific JavaScript; Fore itself and its normal dependencies are permitted. Any exception requires documentation and approval.

## Player experience
Start with a 12 × 12 grass grid, €10,000, day 1 and zero inhabitants. Select a building from a palette, then select an empty tile to construct it. Demolition is a separate tool. Inspect any tile, see its costs and local conditions, and advance time manually. The objective is to reach 100 inhabitants, happiness of at least 80 and a nonnegative daily balance for five consecutive days. Continue in sandbox mode after success. No automatic clock in v0.1.

The screen contains a compact statistics header, building palette, central square map, selected-tile inspector, daily report and controls for next day, reset and eventually undo/redo and save/load. On narrow screens stack the panels. Use keyboard-operable native buttons, visible focus, meaningful accessible names and textual equivalents for colour-coded indicators. Announce action outcomes without announcing every recalculated statistic.

## Building catalogue
All numbers are fictional starting values for playtesting. Costs and maintenance are in whole euros; capacity, jobs and utility units are integers. Missing numeric capabilities default to zero.

| Type | Cost | Daily maintenance | Housing | Jobs | Energy demand | Water demand | Energy supply | Water supply |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| house | 500 | 5 | 10 | 0 | 2 | 3 | 0 | 0 |
| shop | 800 | 8 | 0 | 20 | 3 | 2 | 0 | 0 |
| factory | 1500 | 30 | 0 | 40 | 15 | 5 | 0 | 0 |
| road | 50 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| park | 300 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| solar | 1200 | 10 | 0 | 0 | 0 | 0 | 50 | 0 |
| water | 900 | 8 | 0 | 0 | 0 | 0 | 0 | 100 |

The catalogue also holds the city-wide rule constants, so no numerical rule is duplicated in markup:

- `<economy workforce-share="0.6" income-per-resident="3" income-per-employee="4"/>`
- `<happiness base="40" employment-weight="25" energy-weight="20" water-weight="15" amenity-min="-40" amenity-max="20" pollution-max="100"/>`
- `<simulation migration-limit="10"/>`
- `<objective population="100" happiness="80" balance="0" days="5"/>`

A building with `connects="true"` (the road) gives road access to its orthogonal neighbours. A residential building is any building with housing capacity greater than zero, whatever its type name.

Grass is not purchasable. Houses, shops and factories require an orthogonally adjacent road to operate; construction itself is allowed without one. Other buildings operate without road access in v0.1. Utilities are pooled globally, not routed through networks. Parks contribute 10 happiness points within Manhattan distance 2; factories impose 20 pollution points within distance 3, whether operational or not. No diagonal adjacency, wrapping, traffic, individual citizens or pathfinding.

## State and instances
Use XML as authoritative state. The following is a conceptual schema, not verified Fore markup. Exact instance binding syntax must be established in Phase 0.

```xml
<city version="1" name="New Fore">
  <day>1</day><treasury>10000</treasury>
  <population>0</population><success-streak>0</success-streak>
  <objective-reached-day/><!-- the day the goal streak was first completed -->
  <map width="12" height="12">
    <tile x="1" y="1" type="grass"/>
    <!-- exactly one tile for every coordinate -->
  </map>
</city>
```

Separate instances, all loaded from XML files:

| Instance | Kind | Content |
|---|---|---|
| `city` | authoritative | persistent state only, as above |
| `history` | authoritative | one committed `<report>` per completed day, oldest first; written only by Next Day, cleared by reset |
| `catalog` | rules | buildings and rule constants |
| `stats` | derived | every statistic, all calculated; never saved or trusted |
| `ui` | transient | selected tool, selected coordinate, overlay, feedback |
| `templates` | read-only | node templates for insertion (the daily report) |

History is persistent when save/load is implemented. The derived statistics are a separate instance rather than a `<statistics>` element in `city`, so that saving `city` can never include derived values. The last completed day is the last entry of `history`, not a separate `<last-day>`. Derived fields are recomputed after loading, never trusted as authoritative. Keep tile identity stable by mutating its type rather than replacing the tile. The catalogue supplies labels, asset references, costs, maintenance, capacities, demands, supplies, road requirements, park and pollution effects/radii. The palette is generated from it. Avoid duplicating numerical rules in markup or CSS.

## Simulation rules
### Reactive calculations
- Installed capacity and jobs: sum catalogue values across placed buildings. Missing or non-integer catalogue values count as zero.
- Road-enabled capacity/jobs: sum only eligible buildings with required road access.
- Energy/water demand: sum installed demand, including disconnected buildings (deliberate conservative simplification). Supply: sum installed production.
- Utility coverage: min(1, supply / demand), or 1 when demand is zero. Effective housing and jobs = floor(road-enabled capacity/jobs × min(energy coverage, water coverage)), computed exactly with integers: min(c, (c × min(s, d)) div d) per utility.
- Workforce = floor(population × 0.6); employment = min(workforce, effective jobs). Employment coverage = employment/workforce, or 1 if workforce is zero.
- For each residential building, local amenity score = clamp(sum nearby park effects − sum nearby factory effects, −40, 20). City amenity score is the mean across all residential buildings, connected to a road or not, or zero if there are none. Pollution overlay uses summed factory effects clamped to 0–100.
- Happiness = round(clamp(40 + 25 × employment coverage + 20 × energy coverage + 15 × water coverage + city amenity score, 0, 100)). The raw sum is first rounded to six decimals, so that floating-point noise cannot change the result: employment 2 of 7 with energy 1 of 56 is exactly 62.5 and must give 63. `round` rounds halves upwards (XPath `round`).
- Projected daily income = 3 × population + 4 × employment. Expenses = sum maintenance of all placed buildings. Balance = income − expenses.
- Infrastructure warnings: buildings that need a road and have none; energy or water shortage; residents above effective housing (overcrowding); workers without a job (workforce above effective jobs, never shown for an empty city).

Use calculated bindings or reusable XPath/XQuery expressions, according to verified dependency semantics. Do not introduce cyclic calculations. Actual population is stored, not calculated from capacity; it changes on a day transition only. Construction may temporarily leave more residents than effective capacity. Display this as a warning.

### Construction and demolition
Validate coordinates, selected catalogue entry, empty tile and sufficient funds before any mutation. Construction deducts cost and sets type as one logical action. Invalid operations change neither treasury nor map. Demolition sets type to grass; no refund or demolition fee. Inspecting tiles and choosing tools do not alter persistent state. Undo should restore the complete logical transaction, not merely its last mutation.

### Next day
Snapshot all pre-turn derived values before writing any state. Use those values consistently throughout the action; do not rely on intermediate recalculation timing.

1. Compute income, expenses and resulting treasury from the pre-turn state.
2. Target population = floor(effective housing × happiness / 100), in integer arithmetic.
3. Move actual population toward target by at most the catalogue's migration limit (10) per day, in either direction; never below zero.
4. Commit treasury, population and increment day exactly once.
5. Append a daily report to `history`: day, pre-turn income, expenses, balance, happiness, effective housing and target; population before, migration, resulting population and treasury; then whether the objective was met and the streak.
6. Evaluate success against post-turn population, happiness and projected balance; increment or reset success streak once per turn. Inside one Fore action, calculated values stay at their pre-turn values until the update cycle runs, so Next Day runs one explicit `<fx-update/>` after committing and before judging (verified, see PROGRESS.md Phase 4).
7. The first time the streak reaches the objective's number of days, record the day in `objective-reached-day` and announce it. Play continues (sandbox); the goal is not announced again.

Financial and migration figures are integers throughout.

Negative treasury is allowed through maintenance but prevents further paid construction. Demolition and advancing days remain available. No game-over lockout. Reset restores the initial scenario with confirmation.

## Visual direction
A miniature illustrated town, top-down with subtle depth. Muted greens, cream, terracotta and slate. Consistent square SVG tile assets, shared scale and light direction. Roads can initially use a generic paved tile; connected variants are optional. Use CSS Grid, with actual repeat wrappers accounted for. Avoid canvas and WebGL initially. Do not make external asset requests at runtime. Use original or appropriately licensed assets; record provenance. Placeholder graphics are acceptable for early phases.

## Contextual guidance

A Guidance panel lists, in plain language, what is wrong and what to do about it. It is derived from the model (`stats`) only: it never changes the city and disappears by itself when the problem is resolved. Numbers come from the catalogue (`<guidance runway-days>`, building costs, economy rates).

- Before anybody lives in the city missing energy and water are calm **next steps**; an empty city shows "No problems."
- Missing road access, energy or water supply, jobs and overcrowding are **warnings** with the corrective action and the cheapest price.
- A negative treasury is **recoverable** (balance ≥ 0, shown with the days to recovery) or **growing** (still losing). Building is paused while negative; Next day and demolition are not.
- **Financial danger** appears when the money lasts only `runway-days` more days at the current loss, either while the start-up money is being eaten by upkeep, or when the city would lose money even at its target population.
- A **dead end** is only declared when it is provable: nobody lives here and the treasury is below the cheapest possible start (a lower bound), so no legal move can change anything. Reset is the way out. Everything else is communicated as danger, never as a dead end.

## Saving and loading

Persistence is separate from undo (FORE-ISSUES #6 does not block it). What takes part:

| Instance | Saved | Role |
|---|---|---|
| `city`, `history` | yes | the persistent state |
| `catalog` | no: only its `persistence/@format-version` is compared | rules, read-only |
| `stats`, `ui`, `templates` | no | derived, transient, read-only |
| `package` | no | the outgoing save, built on demand |
| `import` | no | staging area of an incoming save |

- A save is one XML document: `<tiny-city-save format="tiny-city" version="1">` holding a copy of `<city>` (with its map) and `<history>`, and nothing derived. It is written to the browser (`localStorage`, key `tiny-city/save`) or exported as a file (`tiny-city-save.xml`).
- Loading never reads straight into the game. A file or the browser save is first put into `import`; derived nodes judge it (`present`, `error`, `valid`, `summary`). The panel shows what it found ("Ready to load: day 7, …") or why it was refused, and nothing changes until the player presses *Load this city*. A rejected save leaves the city, the history and the statistics exactly as they were.
- Validation: one root of the right format and **version** (from the catalogue), exactly one city with one map and one history; required whole numbers (day, treasury, population, success streak) and their **bounds** (day ≥ 1, limits from `persistence/@max-day` and `@max-amount`, streak ≤ the objective's days); the map size equal to the game's, one tile for each field, coordinates in range and **unique**, every tile type **known** to the catalogue; one complete report for every finished day, in order, with all numeric figures the report template names.
- The document is only ever read as text and numbers. Markup or `{…}` in it is data and is never evaluated.
- Loading replaces `city` and `history` with copies from the staged document, resets the interface state, and the statistics are recalculated, never trusted.
- **Undo.** `<fx-model undo undo-instances="city history catalog scenario">`: what a save and the rules hold. Interface state, statistics and staging areas are not covered, so choosing a tool or a rejected move adds no step. A construction, a Next Day, a reset, a load and new rules are one step each. Opening or closing the demo game clears the history (`<fx-commit-history clear>`), as the demo's moves are not the player's.

## Map views and history

The map has five views (`ui/overlay`): normal, pollution, neighbourhood (each home's parks-minus-factories score), road access and utilities (city-wide coverage; no per-building routing). A view shows its value on the tile as text, a tint by level, a legend, and the same words in the tile's accessible name. It never changes the city. A chart shows residents and treasury of the last 30 days from the committed reports, with the numbers also as text.

## Creative mode and scenarios

- The rules can be edited in a **draft** and apply only when valid: numbers within `data/limits.xml`; buildings, names, pictures and all other values stay as shipped. Money already spent and finished days are never recalculated.
- A **scenario** is a save at day 1 with its own rules (`scenario="true"`): map, treasury, rules; no residents, no history. Reset returns to its start; "Back to the standard game" leaves it.
- A save carries the rules only when they differ from the shipped ones; a save without rules restores the standard rules.

## Developer mode

Fore's own tools, switched on by URL (`?debug`, `?lens`) and offered as plain links in the footer. They are not part of normal play and nothing of them is downloaded there.

## Later features
Undo/redo; optional timer; larger map benchmarks. Editing rules must not retroactively alter paid construction costs. Imported data must not be interpreted as executable markup or expressions.

## Architecture constraints
Use current Fore conventions, not assumed historical APIs. Prefer native HTML/CSS/SVG and existing Fore actions. No parallel JS store, manual synchronization, or gratuitous refresh/recalculate calls. Separate immediate derivation from explicit time transitions. No Fore core changes without approval. Document missing capabilities and proposed alternatives. Keep demo self-contained and use repository conventions for build, tests and assets.

## Definition of v0.1 done
Playable from an empty map to the stated objective, with construction, demolition, reactive statistics, spatial effects, daily economy, migration, feedback and coherent graphics. Keyboard operation and reset work. Automated tests cover state transitions and visible updates. Undo and export/import are desired follow-up features, not blockers for the first playable release. All assumptions and JS exceptions are recorded.

## Release acceptance criteria

Beyond the tests listed per phase, a published release of v0.1 is accepted only after:

- **Firefox and Safari** (current releases) have been used to play the demo from an empty map to the objective and to the reset dialog, with the Tiny City Cypress scenarios run or replayed by hand. The external SVG `<use>` sprites, the native `<dialog>`, `aria-label`-driven badges and the responsive layout are the features most likely to differ. Phase 5 was verified in Chromium only.
- The footer links to the application source **at the revision that was released** (a tag or commit URL), not to the moving `dev` branch.
- No console errors, no failed requests and no requests to other origins (checked by the Phase 5 Cypress test in Chromium; repeat by hand in the other browsers).

## Accepted decisions

Decisions by the maintainer, by phase. They are reflected in the sections above.

**Phase 1:**

- Location `demo/tiny-city/` with `data/` and `assets/`; 12 × 12 release target; larger maps are benchmarks only.
- Aggregate bindings instead of per-tile model items.
- Inline XPath 3.1 with chained calculated nodes; no custom functions for reactive rules while the related Fore defects are open.
- One tab stop per tile; native skip navigation around the map (implemented in Phase 5); roving focus deferred.
- Fore defects recorded separately with reproductions (FORE-ISSUES.md).
- UI state is excluded from undo per instance (`undo-instances`).
- Graphics mapped to building types in CSS in Phases 1–4. **Phase 5: catalogue-driven.** Each building names its graphic (`sprite="house"`) and the page draws it from the symbols of the one sprite file `assets/tiles.svg` with `<use href>`; a connecting building (`connects="true"`, the road) has 16 graphics chosen by its road neighbours.

**Phase 2:**

- Derived statistics in a separate `stats` instance.
- Rule constants in the catalogue.
- `connects="true"` marks road connectivity.
- The integer form of the effective-capacity formula.

**Phase 3:**

- `road-access` (a list of `' x,y '` keys of the tiles next to a road) is approved as a shared derived string index.
- The happiness constants are in the catalogue.
- Residential means housing > 0.
- Disconnected residential buildings count in the amenity mean.
- Happiness is pre-rounded to six decimals, and the regression test is kept.

**Phase 4:**

- Migration limit and objective parameters in the catalogue.
- A separate authoritative `history` instance.
- Integer arithmetic for money and migration.
- No bankruptcy lockout: negative treasury blocks only paid construction.

**Phase 4 review (approved):**

- The authoritative `history` instance, and no `<last-day>` node.
- The separate read-only `templates` instance.
- The single explicit `<fx-update/>` in Next Day: a necessary intermediate calculation boundary between committing the day and judging the goal on its post-turn values.
- The additional report attributes (pre-turn happiness, effective housing, target, population before, objective met, streak).
- The first-success announcement stays a one-time achievement.
- The interface shows the 7 most recent reports; the complete history is kept.
- Next Day must eventually be undoable as **one transaction**: the history insertion, population, treasury, day, streak and victory state together. Derived statistics and transient UI state must not take part in undo. Both hold with `undo-instances` (FORE-ISSUES #6, resolved).
- The timing-dependent model test finding stays in FORE-ISSUES.md.

**Phase 4.5 review (approved).**

- The three recommended parameter changes are applied: objective happiness 75 → **80**, factory cost 2000 → **1500**, shop jobs 10 → **20**. The tables above carry the approved values. No building type or mechanic was added. The evidence is in PROGRESS.md (Phase 4.5).
- The balance simulator (`tools/balance/`, development only, never loaded by the page) and the replay suite (`cypress/e2e/tiny-city-balance.cy.ts`) are kept. The replay suite stays opt-in (`--env balance=true`).
- Regenerable raw results (`tools/balance/results/grid.json`, `rows.json`) are not tracked by Git.
- **No new economic mechanics will be added to prevent soft locks.** Instead, *declarative contextual warnings* are planned for: missing infrastructure (houses without a power or water plant, buildings without a road), financial danger (a treasury that cannot pay the next days' maintenance) and reliably detectable unrecoverable situations (no income, no money to build the missing plant, nobody to move in). They are derived statistics shown in the existing warnings list, not new rules, and are scheduled after Phase 5. Reset stays the exit from a dead end.

**Phase 5 review (provisionally approved, subject to visual review).**

- External SVG sprites with catalogue-driven graphic selection; connected roads from 16 directional variants and the shared derived `road-tiles` index; native skip navigation, responsive layout and declarative dialog handling.
- The visual direction stays: flat top-down sprites, warm paper palette, terracotta accents. No additional simulation mechanics.
- The footer has separate links for the application source and the Fore documentation; released versions will link to the source revision (see *Release acceptance criteria*).
- Firefox and Safari verification are release acceptance criteria.
- The CSS rule `[aria-label$='no road access']` is **technical debt** (PROGRESS.md): human-readable accessibility text must not determine visual state, particularly with internationalization in mind. It stays for now.
- Phase 5 measurements are preserved for Phase 10 (IMPLEMENTATION.md, FORE-ISSUES.md).

**Phase 5 (visual polish), as implemented.** Original CC0 sprites in one SVG file drawn through `<use>`, named by the catalogue's `sprite` attribute; visually connected roads from the derived `stats/road-tiles`; a "no road" badge and accessible name; responsive layout (320 px to wide screens); skip links; a styled modal `<dialog>` for the reset (declarative `fx-show` and `fx-hide`); a how-to-play disclosure; a demo entry in `doc/demos.html`. No simulation mechanics and no application JavaScript were added.

**Possible future Fore enhancements**, recorded and not implemented:

- structured reactive XPath values (maps and arrays as calculated values);
- binding-level performance profiling in Fore DevTools.

