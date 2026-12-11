# Tiny City — product and architecture specification

Status: proposed v0.1; subject to Phase 0 capability review.

## Purpose
Build a charming, playable city-building game that demonstrates Fore as a general-purpose data-driven application framework. The city is the model, not a second state store hidden behind the UI. Target zero application-specific JavaScript; Fore itself and its normal dependencies are permitted. Any exception requires documentation and approval.

## Player experience
Start with a 12 × 12 grass grid, €10,000, day 1 and zero inhabitants. Select a building from a palette, then select an empty tile to construct it. Demolition is a separate tool. Inspect any tile, see its costs and local conditions, and advance time manually. The objective is to reach 100 inhabitants, happiness of at least 75 and a nonnegative daily balance for five consecutive days. Continue in sandbox mode after success. No automatic clock in v0.1.

The screen contains a compact statistics header, building palette, central square map, selected-tile inspector, daily report and controls for next day, reset and eventually undo/redo and save/load. On narrow screens stack the panels. Use keyboard-operable native buttons, visible focus, meaningful accessible names and textual equivalents for colour-coded indicators. Announce action outcomes without announcing every recalculated statistic.

## Building catalogue
All numbers are fictional starting values for playtesting. Costs and maintenance are in whole euros; capacity, jobs and utility units are integers. Missing numeric capabilities default to zero.

| Type | Cost | Daily maintenance | Housing | Jobs | Energy demand | Water demand | Energy supply | Water supply |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| house | 500 | 5 | 10 | 0 | 2 | 3 | 0 | 0 |
| shop | 800 | 8 | 0 | 10 | 3 | 2 | 0 | 0 |
| factory | 2000 | 30 | 0 | 40 | 15 | 5 | 0 | 0 |
| road | 50 | 1 | 0 | 0 | 0 | 0 | 0 | 0 |
| park | 300 | 2 | 0 | 0 | 0 | 0 | 0 | 0 |
| solar | 1200 | 10 | 0 | 0 | 0 | 0 | 50 | 0 |
| water | 900 | 8 | 0 | 0 | 0 | 0 | 0 | 100 |

Grass is not purchasable. Houses, shops and factories require an orthogonally adjacent road to operate; construction itself is allowed without one. Other buildings operate without road access in v0.1. Utilities are pooled globally, not routed through networks. Parks contribute 10 happiness points within Manhattan distance 2; factories impose 20 pollution points within distance 3, whether operational or not. No diagonal adjacency, wrapping, traffic, individual citizens or pathfinding.

## State and instances
Use XML as authoritative state. The following is a conceptual schema, not verified Fore markup. Exact instance binding syntax must be established in Phase 0.

```xml
<city version="1" name="New Fore">
  <day>1</day><treasury>10000</treasury>
  <population>0</population><success-streak>0</success-streak>
  <map width="12" height="12">
    <tile x="1" y="1" type="grass"/>
    <!-- exactly one tile for every coordinate -->
  </map>
  <statistics><!-- derived fields --></statistics>
  <last-day><!-- committed daily report --></last-day>
</city>
```

Separate instances: `city` (persistent state and derived statistics), `catalog` (building definitions), `ui` (selected tool, selected coordinate, overlay, feedback), `history` (daily snapshots). History is persistent when save/load is implemented. Derived fields are recomputed after loading, never trusted as authoritative. Keep tile identity stable by mutating its type rather than replacing the tile. The catalogue supplies labels, asset references, costs, maintenance, capacities, demands, supplies, road requirements, park and pollution effects/radii. The palette is generated from it. Avoid duplicating numerical rules in markup or CSS.

## Simulation rules
### Reactive calculations
- Installed capacity and jobs: sum catalogue values across placed buildings.
- Road-enabled capacity/jobs: sum only eligible buildings with required road access.
- Energy/water demand: sum installed demand, including disconnected buildings (deliberate conservative simplification). Supply: sum installed production.
- Utility coverage: min(1, supply / demand), or 1 when demand is zero. Effective housing and jobs = floor(road-enabled capacity/jobs × min(energy coverage, water coverage)).
- Workforce = floor(population × 0.6); employment = min(workforce, effective jobs). Employment coverage = employment/workforce, or 1 if workforce is zero.
- For each house, local amenity score = clamp(sum nearby park effects − sum nearby factory effects, −40, 20). City amenity score is the mean across houses, or zero if none. Pollution overlay uses summed factory effects clamped to 0–100.
- Happiness = round(clamp(40 + 25 × employment coverage + 20 × energy coverage + 15 × water coverage + city amenity score, 0, 100)).
- Projected daily income = 3 × population + 4 × employment. Expenses = sum maintenance of all placed buildings. Balance = income − expenses.

Use calculated bindings or reusable XPath/XQuery expressions, according to verified dependency semantics. Do not introduce cyclic calculations. Actual population is stored, not calculated from capacity; it changes on a day transition only. Construction may temporarily leave more residents than effective capacity. Display this as a warning.

### Construction and demolition
Validate coordinates, selected catalogue entry, empty tile and sufficient funds before any mutation. Construction deducts cost and sets type as one logical action. Invalid operations change neither treasury nor map. Demolition sets type to grass; no refund or demolition fee. Inspecting tiles and choosing tools do not alter persistent state. Undo should restore the complete logical transaction, not merely its last mutation.

### Next day
Snapshot all pre-turn derived values before writing any state. Use those values consistently throughout the action; do not rely on intermediate recalculation timing.

1. Compute income, expenses and resulting treasury from the pre-turn state.
2. Target population = floor(effective housing × happiness / 100).
3. Move actual population toward target by at most 10 inhabitants per day (clamp at zero).
4. Commit treasury, population and increment day exactly once.
5. Store a daily report with day, income, expenses, migration, resulting treasury and population. Append a history entry when history is implemented.
6. Evaluate success against post-turn population, happiness and projected balance; increment or reset success streak once per turn. If this requires a separate supported lifecycle step, document and test it rather than adding arbitrary refresh calls.

Negative treasury is allowed through maintenance but prevents further paid construction. Demolition and advancing days remain available. No game-over lockout. Reset restores the initial scenario with confirmation.

## Visual direction
A miniature illustrated town, top-down with subtle depth. Muted greens, cream, terracotta and slate. Consistent square SVG tile assets, shared scale and light direction. Roads can initially use a generic paved tile; connected variants are optional. Use CSS Grid, with actual repeat wrappers accounted for. Avoid canvas and WebGL initially. Do not make external asset requests at runtime. Use original or appropriately licensed assets; record provenance. Placeholder graphics are acceptable for early phases.

## Later features
Pollution, happiness, road access and utility overlays; daily history chart; undo/redo; XML export/import with validation; scenarios; editable catalogue in a separate sandbox mode; optional timer; Fore DevTools integration; larger map benchmarks. Editing rules must not retroactively alter paid construction costs. Imported data must not be interpreted as executable markup or expressions.

## Architecture constraints
Use current Fore conventions, not assumed historical APIs. Prefer native HTML/CSS/SVG and existing Fore actions. No parallel JS store, manual synchronization, or gratuitous refresh/recalculate calls. Separate immediate derivation from explicit time transitions. No Fore core changes without approval. Document missing capabilities and proposed alternatives. Keep demo self-contained and use repository conventions for build, tests and assets.

## Definition of v0.1 done
Playable from an empty map to the stated objective, with construction, demolition, reactive statistics, spatial effects, daily economy, migration, feedback and coherent graphics. Keyboard operation and reset work. Automated tests cover state transitions and visible updates. Undo and export/import are desired follow-up features, not blockers for the first playable release. All assumptions and JS exceptions are recorded.
