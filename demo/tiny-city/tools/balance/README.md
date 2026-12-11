# Tiny City balancing tool (development only)

An independent implementation of TINY-CITY.md's rules, used to study whether the catalogue supports
several construction strategies (PROGRESS.md, Phase 4.5). **The application never loads anything from
this directory.** The Tiny City page, the unit tests and CI do not depend on it. Plain Node, no
dependencies: `node <script>` from this directory.

Numbers are never duplicated: `catalog.mjs` reads `../../data/catalog.xml` (buildings, economy,
happiness, simulation and objective) and applies in-memory overrides for what-if runs. The file on disk
is never written.

| File | Purpose |
|---|---|
| `catalog.mjs` | Reads the catalogue; `loadCatalog({ shop: { jobs: 20 }, $objective: { happiness: 80 } })`. The `xml` of the modified catalogue is what the Cypress replay serves to the real page. |
| `sim.mjs` | The rules: statistics (integer effective capacity, six-decimal happiness), Next Day, objective streak. Mirrors the application's formulas. |
| `strategy.mjs` | A fixed town layout, a build queue made from a recipe `{ house, shop, factory, park, order }`, and a player policy: build in queue order while the treasury can pay the next package (building, a missing road tile, the plant it makes necessary), then press Next day. After the win it plays 10 more days without building to test stability. |
| `search.mjs`, `run-one.mjs`, `report.mjs` | Enumerates ~17,700 recipes for one catalogue and ranks them by family. `node run-one.mjs '{"$objective":{"happiness":80}}'` |
| `grid.mjs`, `analyze.mjs` | The lever grid (objective happiness × shop jobs × factory cost × park cost, 81 catalogues, 8 processes) and its summary. About 6 minutes. |
| `traps.mjs`, `rescue.mjs` | Recovery scenarios: financial mistakes and whether legal moves undo them. |
| `detail.mjs` | Detailed per-family reports (`results/detail-*.md`) and the replay routes (`routes/routes.json`). |
| `check.mjs`, `baseline-check.mjs` | Regression check against Phase 4's route B; quick recipe trials. |
| `results/` | Generated output (`grid.json` is large; regenerate with `grid.mjs`). |

`cypress/e2e/tiny-city-balance.cy.ts` replays `routes/routes.json` in the real application with real
clicks and compares every daily report with the simulation. It is opt-in:
`npx cypress run --spec cypress/e2e/tiny-city-balance.cy.ts --env balance=true`.

## Limits of the study

- The **layout is fixed** (utilities in row 1; houses in rows 3 and 5 on a road in row 4; parks in rows 2
  and 6; shops and factories in their own rows). It is chosen so that no building disturbs another.
  Clustering factories next to houses is not searched (pollution would lower the city's amenity).
- The **player is a queue player**: it builds in a fixed order and waits when the next package is not
  affordable. It does not demolish or re-plan. Results are therefore a conservative estimate of what a
  careful player can do, not a proven optimum.
- **Strategy families** are defined by which types are in the recipe: houses only, commercial (shops),
  industrial (factories), residential + parks, mixed (two or three of them). Recipes whose later items
  were not yet built at the moment of victory do not count.
- **Viable** means: the goal is won, the treasury never went below zero, and the goal is still met on at
  least 8 of the next 10 days. **Near-optimal** means viable, at most one day behind the fastest viable
  recipe, and never below €100 in the treasury.
- Days to victory is bounded below by the migration limit: 100 inhabitants at 10 per day take 10 days,
  and the 5-day streak ends on day 14. Many recipes tie there, so the minimum treasury is the usual
  tie-breaker.
