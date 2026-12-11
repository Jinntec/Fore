# current() is not implemented

**Fore:** 5.3.0 (`dev` `4e600787`). Also on `model-changesets` `a64cc40f`.

## Steps

```html
<fx-repeat ref="item">
  <template><span>{count(../item[@type = current()/@type])}</span></template>
</fx-repeat>
```

**Expected:** XForms `current()` returns the context node of the outermost expression.

**Actual:** `XPST0017: Function Q{http://www.w3.org/2002/xforms}current with arity of 0 not registered.`

## Cause

The implementation is a stub that returns `null` (`src/xpath-evaluation.js:2241-2242`). It is registered only with arity 1 (`:2266-2271`).

**Workaround:** `let $t := . return …`

## Reproduction

`test/tiny-city-fore-issues.test.js` (`it.fails`, FORE-ISSUES #3).
