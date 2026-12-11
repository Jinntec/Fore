# A predicate comparing an inline HTML instance with an XML instance silently matches nothing

**Fore:** 5.3.0 (`dev` `4e600787`). Also on `model-changesets` `a64cc40f`.

## Steps

```html
<fx-model>
  <fx-instance id="city" src="data/new-city.xml"></fx-instance>        <!-- XML, 12 tiles with @x = 3 -->
  <fx-instance id="ui" type="html"><ui><x>3</x></ui></fx-instance>      <!-- inline -->
</fx-model>
<p>{count(instance('city')/map/tile[@x = instance('ui')/x])}</p>
```

**Expected:** `12`

**Actual:** `0`, with no error or warning.

These variants work, which makes the failure hard to spot:

- `string(instance('ui')/x)` on its own;
- `@x = instance('ui')/x` evaluated with a tile as context, for example inside a repeat over tiles;
- the same expression with `ui` loaded from an XML file.

## Likely cause

The inline `type="html"` instance is parsed into the XHTML namespace (it serializes as `<ui xmlns="http://www.w3.org/1999/xhtml">`). Unprefixed name tests are resolved for one namespace per evaluation, so one expression cannot match names in both kinds of instance. The exact resolver path was not traced.

## Suggestion

Fix the resolution if feasible. Otherwise, warn when one model mixes `type="html"` instances with XML instances.

## Reproduction

`test/tiny-city-fore-issues.test.js` (`it.fails`, plus a passing contrast test with an XML `ui` instance, FORE-ISSUES #4).
