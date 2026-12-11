# XPath fx-function with a numeric return type returns nothing

**Fore:** 5.3.0 (`dev` `4e600787`). Also on `model-changesets` `a64cc40f`.

## Steps

```html
<fx-fore>
  <fx-model>
    <fx-instance><data/></fx-instance>
    <fx-function signature="local:answer() as xs:integer" type="text/xpath">42</fx-function>
  </fx-model>
  <p>{local:answer()}</p>
</fx-fore>
```

**Expected:** `42`

**Actual:** an empty string. The console logs `Cannot convert JavaScript value '42' to the XPath type xs:integer since it is not valid.`

The same happens with `xs:double` and `xs:decimal`, both in calculates and in template expressions. `as xs:string`, `as item()*` and an omitted return type all work. `text/javascript` functions with numeric return types work (`test/function.test.js`).

## Likely cause

`src/functions/registerFunction.js:139-156` evaluates the body with Fore's `evaluateXPath`. The result reaches fontoxpath's return-type conversion as a string, not as a number.

## Reproduction

`test/tiny-city-fore-issues.test.js` (`it.fails`, FORE-ISSUES #1).
