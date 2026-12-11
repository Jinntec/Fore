# Issue descriptions, ready to file

Each file below describes one **confirmed** Fore defect found by Tiny City. It is written as a GitHub issue: title on the first line, then the body. **None has been filed.** Whether and where to file them is the maintainer's call.

The full context (workarounds, performance findings and pinned behaviour) is in [`../FORE-ISSUES.md`](../FORE-ISSUES.md). Each issue's executable reproduction is an `it.fails` in `test/tiny-city-fore-issues.test.js`.

| File | FORE-ISSUES # | On `dev` (`4e600787`) | On `model-changesets` (`a64cc40f`) |
|---|---|---|---|
| [01-fx-function-numeric-return.md](01-fx-function-numeric-return.md) | 1 | present | present |
| [02-fx-function-dependencies.md](02-fx-function-dependencies.md) | 2 | present | present |
| [03-current-function.md](03-current-function.md) | 3 | present | present |
| [04-html-and-xml-instances-in-one-expression.md](04-html-and-xml-instances-in-one-expression.md) | 4 | present | present |
| [05-dependencies-collected-only-at-rebuild.md](05-dependencies-collected-only-at-rebuild.md) | 5 | present | **fixed**: file against `dev` only if that branch is not merged |
| [13-recalculation-order-with-several-changes.md](13-recalculation-order-with-several-changes.md) | 13 | present | **fixed**: as above |
| [10-fx-trigger-console-log.md](10-fx-trigger-console-log.md) | 10 | present | present |
| [11-observer-attribute-unused.md](11-observer-attribute-unused.md) | 11 | present | present |

Not included:

- **#6–#9** are behaviour or performance observations, not defects.
- **#12** is unverified.
