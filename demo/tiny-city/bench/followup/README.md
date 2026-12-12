# Phase 10 follow-up: experiments

The two patches are not applied to the repository. To try one: `git apply demo/tiny-city/bench/followup/<name>.patch`
from the repository root, run `node scripts/tiny-city-bench.mjs --only=actions --out=/some/file.json`,
then `git apply -R` the same patch.

| File | Content |
|---|---|
| `attribute-by-name.patch` | the dependency facade returns only the attribute asked for (prefixed attributes not handled) |
| `xpath-debug-off.patch` | `debug: false` in `evaluateXPath` |
| `dev.json` | Tiny City on `dev` 4e600787 |
| `model-changesets.json` | this branch, unchanged |
| `three-fore-changes.json` | with both patches and the first, rough version of change 1 |
| `change-1-local-variables.json` | change 1 as implemented; `demo/demo.js` unchanged, so compare with `../results.json` |

`dev.json`, `model-changesets.json` and `three-fore-changes.json` were measured with `demo/demo.js` reduced to `import '../index.js';`
(the copies could not resolve its other imports). Compare them with each other, not with
`../results.json`.
