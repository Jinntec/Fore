# Tiny City — Maintainer review and next steps

## Phase 5 — Review

Phase 5 is provisionally approved, subject to visual review and completion of the test report.

### Accepted decisions

- External SVG sprites with catalogue-driven graphic selection.
- Connected-road rendering using 16 directional variants and the shared derived `road-tiles` index.
- Native skip navigation, responsive layout and declarative dialog handling.
- Retain the current visual direction: flat top-down sprites, warm paper palette and terracotta accents.
- No additional simulation mechanics.

### Before closing Phase 5

1. Complete the missing `RESULTS_TABLE` in `PROGRESS.md`.
2. Provide screenshots for maintainer review: empty city on desktop, developed city with connected roads, parks and factories, city with infrastructure problems, and mobile layout.
3. Provide separate footer links for application source and Fore documentation. Published releases should eventually link to the corresponding source revision.
4. Record Firefox and Safari verification as release acceptance criteria.
5. Document the external SVG `<use>` pattern as a reusable Fore authoring technique, including its avoidance of premature resource requests in this particular case.
6. Record the CSS dependency on `[aria-label$='no road access']` as technical debt. Human-readable accessibility text should not determine visual state, particularly with future internationalization in mind. Retain the implementation temporarily.
7. Record accepted decisions and commit Phase 5 separately after review.

### Fore findings and performance

Preserve the Phase 5 measurements for Phase 10:

- Previous implementation: approximately 300 ms per action.
- Naive connected-road implementation: approximately 530 ms.
- Shared derived road index: approximately 385 ms.

Investigate a target below 100 ms for ordinary building placement during Phase 10. This is an investigation target, not a current acceptance criterion.

The architectural question is how Fore can achieve local UI updates when expressions depend on shared derived values. Adding or removing a road should affect the road graphics of at most five tiles, yet the shared index may invalidate considerably more expressions.

Record this as a concrete use case for structured reactive values, finer-grained dependency tracking, binding-level profiling, template-expression invalidation analysis, and separating XPath evaluation costs from dependency tracking and DOM update costs.

Do not optimize Fore core during the current phase.

## Phase 5.5 — Contextual guidance

Authorized after completion of Phase 5.

### Purpose and requirements

Help players understand the consequences of their decisions and distinguish recoverable financial difficulties from genuine dead ends.

Implement declarative, actionable contextual warnings for:

- Missing essential infrastructure.
- Insufficient road access.
- Financial danger.
- Recoverable negative treasury.
- Reliably detectable unrecoverable situations.

Warnings should explain the problem and possible corrective action. Avoid overwhelming the player during normal initial construction. An empty city is not a failing city.

Do not classify a city as unrecoverable merely because its treasury is negative or construction is temporarily unaffordable. Where unrecoverability cannot be established reliably, communicate financial danger rather than a definitive dead end.

### Architectural constraints

- Zero application JavaScript.
- No Fore core modifications.
- No new economic or simulation mechanics.
- All numerical rules remain catalogue-driven.
- Warnings are derived from model state; reuse existing derived statistics wherever possible.
- Warnings disappear automatically when conditions are resolved.
- Warning calculations never modify authoritative game state.
- Reset remains the exit from a confirmed dead end.

### Verification

Add tests covering warning activation and removal, empty-city behaviour, missing power and water infrastructure, missing road access, insufficient funds for essential infrastructure, negative treasury with subsequent recovery, confirmed dead ends, false-positive prevention, and unchanged simulation behaviour.

Measure additional performance costs introduced by warnings.

## Phase 6 — Planning clarification

Separate persistence from undo. Persistence should not be unnecessarily blocked by FORE-ISSUES #6.

| Instance | Persistence | Undo |
|---|---|---|
| `city` | Yes | Yes |
| `history` | Yes | Yes |
| `catalog` | Version reference only | No |
| `stats` | No; recalculate | No |
| `ui` | No | No |
| `templates` | No | No |

Next Day must eventually constitute a single undo transaction, including all authoritative city and history mutations.

Do not implement an application-specific undo workaround. Undo remains disabled until Fore can properly exclude individual instances from undo tracking.

Update IMPLEMENTATION.md accordingly, but do not begin Phase 6 yet.

## General instructions

Continue treating Tiny City as both a flagship Fore demo and a framework stress test.

Record reusable authoring patterns, framework defects, performance findings and enhancement proposals separately from application-specific decisions.

Maintain the existing specification, testing discipline and separation of authoritative, derived and transient state.

Stop for maintainer review after Phase 5.5.

## Review limitations

This handover is based on PROGRESS(5).md and the preceding review. Screenshots have not been independently reviewed, the application has not been independently run, and the Phase 5 test report still contains a placeholder. Visual approval therefore remains provisional.
