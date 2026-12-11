# Nodes read inside an fx-function body are not dependency-tracked

**Fore:** 5.3.0 (`dev` `4e600787`). Also on `model-changesets` `a64cc40f`.

## Steps

```html
<fx-model>
  <fx-instance id="catalog"><catalog><building type="house" cost="500"/></catalog></fx-instance>
  <fx-instance><data><total/></data></fx-instance>
  <!-- no return type: see the numeric return type issue -->
  <fx-function signature="local:cost($type as xs:string)" type="text/xpath">
    number(instance('catalog')/building[@type = $type]/@cost)
  </fx-function>
  <fx-bind ref="total" calculate="local:cost('house')"></fx-bind>
</fx-model>
```

Then set `instance('catalog')/building/@cost` to `1000` with `fx-setvalue`.

(Simplified from the reproduction, which loads the catalogue from `demo/tiny-city/data/catalog.xml`.)

**Expected:** `total` becomes `1000`.

**Actual:** `total` stays `500` until the next rebuild. Passing the catalogue element in as an argument does not help when the body reads its attributes.

## Likely cause

`src/functions/registerFunction.js:139-156` evaluates the function body without the caller's `DependencyNotifyingDomFacade`, so the nodes it reads never reach the dependency graph.

Template expressions appear unaffected, but only because any custom-prefixed call makes the whole template volatile (`src/template-dependency-tracker.js:8-9`).

## Impact

There is no error: the value is silently stale. Reusable rule functions in calculates are therefore unsafe.

## Reproduction

`test/tiny-city-fore-issues.test.js` (`it.fails`, FORE-ISSUES #2).
