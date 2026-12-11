# fx-trigger logs to the console on every mousedown

**Fore:** 5.3.0 (`dev` `4e600787`). Also on `model-changesets` `a64cc40f`.

`src/ui/fx-trigger.js:35-38` contains a leftover debug statement, `console.log('target', e.target.nodeName)`. Every click on any trigger writes to the console.

**Suggestion:** remove it.
