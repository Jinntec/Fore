# Recalculation computes a join before its inputs when one action changes two inputs

**Fore:** 5.3.0 (`dev` `4e600787`). **Fixed on `model-changesets`** (`a64cc40f`); file this against `dev` only if that branch is not merged.

## Steps

```html
<fx-fore>
  <fx-model>
    <fx-instance><data><x>0</x><y>0</y><a/><b/><c/><j/></data></fx-instance>
    <fx-bind ref="a" calculate="../x + 1"></fx-bind>
    <fx-bind ref="b" calculate="../a + 1"></fx-bind>
    <fx-bind ref="c" calculate="../y + 1"></fx-bind>
    <fx-bind ref="j" calculate="../b + ../c"></fx-bind>
  </fx-model>
  <fx-trigger><button>go</button><fx-action>
    <fx-setvalue ref="x" value="'5'"></fx-setvalue>
    <fx-setvalue ref="y" value="'6'"></fx-setvalue>
  </fx-action></fx-trigger>
</fx-fore>
```

**Expected:** a=6, b=7, c=7, j=14.

**Actual:** a=6, b=7, c=7, **j=8**. `j` was computed with the old `c`. A later full rebuild and recalculation (`fx-update`) repairs it.

These variants show the same error:

- longer chains;
- reversed bind order;
- a further node reading `j`.

There is no error; totals are silently wrong.

## Likely cause

`recalculate()` (`src/fx-model.js:990-1033`) builds a subgraph from the dependants of each changed node. It adds only the edges from each dependant to the changed node, not the edges among the dependants. With one changed node the order is still correct. With two, `overallOrder()` of the subgraph can compute a node before its inputs.

## Reproduction

`test/tiny-city-fore-issues.test.js` (`it.fails`, FORE-ISSUES #13).
