# Calculates miss dependencies on nodes they did not read at the last rebuild

**Fore:** 5.3.0 (`dev` `4e600787`). **Fixed on `model-changesets`** (`a64cc40f`); file this against `dev` only if that branch is not merged.

The dependency graph is built at rebuild from the nodes each expression reads at that moment. Recalculation re-evaluates expressions but does not record nodes they read later. A calculate then keeps a stale value, with no error, until something else causes a rebuild.

## a. A node selected by data that changed

```html
<fx-bind ref="maintenance" calculate="sum(for $t in instance('city')/map/tile
    return number(instance('catalog')/building[@type = $t/@type]/@maintenance))"></fx-bind>
```

At rebuild all tiles are grass. Place a house, then change the house's `@maintenance` in the catalogue: the sum does not change.

## b. A node read only in a branch not taken at rebuild

```html
<fx-bind ref="coverage" calculate="if (number(../demand) gt 0)
    then min((1, number(../supply) div number(../demand))) else 1"></fx-bind>
```

Start with demand 0, set demand 2, then supply 1. **Expected:** 0.5. **Actual:** 0.

## c. An evaluation that fails while dependencies are collected

```html
<fx-bind ref="a" calculate="2 + 3"></fx-bind>
<fx-bind ref="b" calculate="xs:integer(../a) + xs:integer(../c)"></fx-bind>
```

`a` is still empty while the graph is built, so the cast fails before `c` is read. Changing `c` later does not update `b`. **Expected:** 7. **Actual:** 6.

## Cause

`src/fx-bind.js:231-344` collects the reads at rebuild. `src/fx-model.js:975-1053` recalculates without collecting them again.

## Fix on model-changesets

That branch collects reads again for value-dependent expressions (`src/model/bind-graph.js`, `readsDependOnValues`). Its plan lists this defect as fixed.

## Reproduction

`test/tiny-city-fore-issues.test.js` (3 × `it.fails`, FORE-ISSUES #5). On `model-changesets` all three report "expected to fail", because the defect is gone.
