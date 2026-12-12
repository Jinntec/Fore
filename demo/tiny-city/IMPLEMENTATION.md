# Tiny City — staged implementation plan

Read TINY-CITY.md first. It defines the game rules, including the decisions accepted so far. Status per phase: 0–4 approved, 4.5 awaiting review (details and evidence in PROGRESS.md). Execute only the phase explicitly authorized by the maintainer. Keep each completed phase runnable. Do not modify Fore core without separate approval.

## Phase 0 — repository and capability audit (done, approved)
Inspect the current checkout, specification, authoring checks, relevant source and demos. Record branch/commit and actual paths. Verify rather than assume:

- Instance variables, external XML loading, cross-instance references and initialization.
- Repeat context, nested templates, actual repeat DOM wrappers, event targeting, dynamic classes/styles and SVG support.
- Calculated bindings, cross-instance dependency tracking, aggregation over tile attributes, custom XPath/XQuery functions and supported math functions.
- Conditional actions, variables and their scope/lifetime, pre-mutation snapshots, action batching, sequencing and event dispatch. Determine how to commit a day consistently and evaluate post-turn success without advancing time during recalculation.
- UndoManager transaction boundaries, whether derived values and history are restored, and current persistence APIs.
- Current demo imports, dev server, test commands, authoring validation, CI conventions and DevTools activation.
- Expected overhead of 144 tiles and spatial queries. Identify any likely dependency invalidation issues.

For each capability give evidence (file path, symbol or example, and relevant test). Distinguish verified by execution, verified by source inspection, and unverified. If a minimal probe is needed, propose it or use a temporary scratch probe without committing changes; record commands/results. Do not start game implementation. Create only the progress report in the proposed demo directory (or report a more appropriate directory). Include recommended exact markup patterns, unresolved questions, proposed spec corrections, and a go/no-go recommendation for Phase 1. Stop for review.

## Phase 1 — interactive map (done, approved)
Create the demo shell, XML instances, complete 144-tile map, catalogue, generated palette, tile inspector, construction and demolition. Use simple placeholder graphics. Implement reset and feedback. Keep map tile identity stable. Use repository conventions confirmed in Phase 0.

Acceptance: 144 unique tiles; house placement changes treasury 10000 → 9500; occupied tile and insufficient funds reject atomically; demolition leaves treasury unchanged; selecting a tool does not mutate city; keyboard operation works; reset restores initial state. No console errors. Test both model and rendered UI.

## Phase 2 — reactive statistics (done, approved)
Implement installed capacity/jobs, road-enabled capacity/jobs (initially use adjacency if verified), utility totals/coverage, effective capacity/jobs, workforce, employment and projected income/expenses. Keep population stored at zero until Phase 4. Render statistics from the same model.

Acceptance: one house, shop, factory, road, park, solar and water tower yield installed housing 10, jobs 50, energy demand 20, water demand 10, supply 50/100, maintenance 64. Verify updates after construction and demolition without manual synchronization. Zero demand never produces NaN. Disconnected houses have zero effective capacity. Confirm catalogue-driven calculations.

## Phase 3 — neighbourhoods and happiness (done, approved)
Implement Manhattan adjacency and radius rules, local amenity and pollution calculations, happiness, and infrastructure warnings. Prefer reusable expressions/functions supported by current Fore. Avoid per-tile global scans when only houses need calculations.

Acceptance: diagonal road does not connect a house; adjacent road does; edge tiles do not wrap; park distance 2 contributes 10 and distance 3 contributes zero; factory distance 3 contributes −20 and distance 4 contributes zero; overlapping effects sum and clamp; happiness stays 0–100. Verify changes in both directions after demolition.

## Phase 4 — time and economy (done, approved)
Implement Next Day as an explicit action with pre-turn snapshot semantics, population migration, treasury update, daily report, success streak and reset. Add a small daily history if needed for reliable reporting. Never advance time during model recalculation.

Maintainer requirements added for Phase 4:

- one outermost action with an atomic pre-turn snapshot;
- a separate authoritative `history` instance;
- migration limit and objective parameters in the catalogue;
- objective progress, and a one-time announcement of success;
- the completed day shown apart from the projection;
- an insufficient-jobs warning;
- integer arithmetic;
- verify whether `fx-update` is needed for post-turn values;
- a reproducible playable route from €10,000 to the objective.

Acceptance: empty city advances to day 2 with unchanged treasury/population; a connected, fully supplied house with no jobs and initial zero population grows by 10 on first day (pre-turn happiness 100); next day uses the newly derived happiness and population, not stale values. For a house, road, solar and water tower, first day costs 24 and income is zero. Repeated refresh does not change day or treasury. Negative treasury prevents paid building but not demolition or next day. Verify objective and streak reset with deterministic fixtures. Test a full playable route to the objective; report balance adjustments separately rather than silently changing rules.

## Phase 4.5 — playability and balancing (done, approved)
Investigate whether the existing simulation rules support several meaningful construction strategies, without new building types or mechanics. The current catalogue is the baseline and stays unchanged; recommend parameter changes with evidence for maintainer approval.

- Retain the independent simulation as a development-only balancing tool (`tools/balance/`). It must not be loaded by the application and reads catalogue parameters from `data/catalog.xml` instead of duplicating constants.
- Study at least four strategy families: commercial (shops), industrial (factories), residential supported by parks, and mixed. Vary shop employment, factory cost and park cost; other catalogue parameters only if justified.
- For each promising configuration report: construction sequence, days to victory, minimum and final treasury, population and happiness, building distribution, utility demand and supply, population stability, and whether recovery from financial difficulties is possible. Compare with the original catalogue.
- Look for dominant strategies, unnecessary building types, excessive population oscillation and unrecoverable economic situations. The aim is a purpose for every building type and several successful approaches, not equal efficiency.
- Verify promising routes against the real application with real clicks, not only in the simulator.
- No visual polish, overlays, persistence or undo implementation. Zero application JavaScript; no Fore core changes. Do not change the production catalogue without approval.

Acceptance: the findings and recommendations in PROGRESS.md are backed by reproducible tool output; recommended routes replay in the application with daily figures equal to the simulation.

Outcome (approved): objective happiness 80, factory cost 1500 and shop jobs 20 are applied to `data/catalog.xml`; the specification, the affected tests and the reference routes are updated and re-verified. The simulator and the opt-in replay suite stay. Raw results are not tracked. No mechanics are added against soft locks; instead *declarative contextual warnings* (missing infrastructure, financial danger, reliably detectable unrecoverable situations) are planned as derived statistics after Phase 5.

## Phase 5 — visual polish and release candidate (done, approved provisionally)
Replace placeholders with coherent original/licensed SVG assets. Polish responsive layout, focus, selected states, feedback, accessible names and contrast. Test narrow and wide layouts. Add concise help and a visible source/inspect entry point. Integrate with demo navigation/build using verified conventions.

Acceptance: playable v0.1 as defined in specification; no broken assets, external runtime asset dependencies, console errors or inaccessible essential controls. Run relevant unit/browser tests and authoring checks; record exact commands and results. Do not claim zero application JS unless verified.

Outcome: original sprite file drawn through `<use>` and named by the catalogue; connected road tiles; responsive layout from 320 px; skip links, focus rings, contrast, axe clean; a `<dialog>` for reset; help, source link and a `doc/demos.html` entry. Reference: PROGRESS.md, Phase 5. Contextual warnings (Phase 4.5 decision 5) are not part of Phase 5.

## Phase 5.5 — contextual guidance (done, committed)
Declarative, actionable guidance (Phase 4.5 decision 5): missing infrastructure, road access, financial danger, recoverable debt and provable dead ends, all derived from `stats` with catalogue numbers. No JavaScript, no core changes, no new mechanics. Reference: PROGRESS.md, Phase 5.5; TINY-CITY.md, Contextual guidance.

## Phase 6 — undo and persistence (persistence done and committed; undo not started)
Planning clarification (Phase 5 review): **persistence is separate from undo and is not blocked by FORE-ISSUES #6.** Which instance takes part in which:

| Instance | Persistence | Undo |
|---|---|---|
| `city` | yes | yes |
| `history` | yes | yes |
| `catalog` | version reference only | no |
| `stats` | no; recalculated | no |
| `ui` | no | no |
| `templates` | no | no |

Next Day must eventually be **one undo transaction** with every authoritative city and history mutation. No application-specific undo workaround. **Undo stays disabled until Fore can exclude individual instances from undo tracking.** Phase 6 has not started.

Outcome (persistence): save in the browser and as a file, staged load with derived validation, review before replace; see PROGRESS.md, Phase 6 and TINY-CITY.md, Saving and loading. Undo is deliberately not integrated.

Integrate verified UndoManager APIs. Decide and document whether a daily turn is undoable; if so restore all persistent state and history atomically. Implement XML save/load with version, coordinate uniqueness, known types, numeric bounds and required fields validation. Reject invalid imports without modifying current city. Recompute derived state. Keep UI state separate.

Acceptance: construction and demolition undo/redo restore map and treasury; new action after undo follows current UndoManager semantics; export/import roundtrip restores persistent state; malformed or unsupported data rejected safely.

## Phase 7 — overlays and charts (done, committed)
Add normal, pollution, happiness, road access and utility overlays. Use explicit legends. Utility overlay must reflect global coverage, not imply per-building routing. Add daily history visualization with SVG or native HTML/CSS.

Acceptance: switching overlays changes no persistent state; overlays update after relevant mutations; chart agrees with committed reports; accessible textual equivalents available.

## Phase 8 — creative mode and scenarios (done, committed)
Add editable catalogue in sandbox mode, validated numeric fields, and scenario loading. Catalogue changes update palette and derived state without rewriting historical payments. Do not accept executable expressions or markup from imported scenarios.

Acceptance: changing a park radius affects nearby houses; changing house cost affects future purchases only; scenario reset is deterministic; invalid catalogue entries are rejected.

## Phase 9 — developer mode (done, committed)
Candidate from Phase 3: binding-level performance profiling (time per calculate) as a Fore DevTools enhancement; record as missing instrumentation, do not change core.

Integrate existing Fore inspection tools through supported mechanisms. Expose live instances and available dependency/event/performance information. Keep debug overhead out of normal play. Document any missing instrumentation instead of changing core.

## Phase 10 — performance (baseline done, awaiting review)
Carry over the measurements recorded in PROGRESS.md:

- Phase 0 probe timings on `dev` and `model-changesets`;
- Phase 3 crowded-city placements, before and after the authoring optimisations;
- Phase 4 Next Day timings;
- Phase 5 placement costs: about 300 ms before, 530 ms with a naive connected-road scan, 385 ms with the shared `road-tiles` index. **Investigate below 100 ms for ordinary placement** (a target, not an acceptance criterion), and the local-update use case in FORE-ISSUES.md.

- Phase 7: three per-tile template expressions raised a placement from about 400 ms to 460 ms (PROGRESS.md, Phase 7).

- Phase 9 (debugger): UI refresh costs 150 ms or more even in cycles that recalculate nothing.

No core optimisation in earlier phases.

Benchmark 12×12, 20×20, 32×32 and optionally larger maps using reproducible scenarios. Measure initialization, single placement, demolition, day advancement, recalculation and refresh counts/timings when available. Record hardware/browser, warmup and repeated measurements. Separate XPath cost from rendering where possible. Do not set arbitrary performance targets before baseline. Propose optimizations separately.

## Progress report protocol
Maintain PROGRESS.md with checkout revision, authorized phase, status, files changed, decisions and rationale, evidence, test commands/results, known defects, deviations, JS line count/bridges, and next recommended phase. Include unresolved blockers and questions for the maintainer. At each phase end stop and report. Never claim tests passed if they were not run. Run the Tiny City unit tests (`test/tiny-city*.test.js`), the full unit suite, the model suite (`npm run test:model`) and the Tiny City Cypress spec. Do not commit or push unless explicitly authorized by the maintainer or existing repository workflow requires it and the maintainer has approved that workflow.
