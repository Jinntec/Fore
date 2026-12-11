# The observer attribute on actions is declared but never read

**Fore:** 5.3.0 (`dev` `4e600787`). Also on `model-changesets` `a64cc40f`.

`observer` is declared as a property in `src/actions/abstract-action.js:83-86`, but nothing reads it. An author who sets `observer="…"` on an action gets no effect and no warning.

**Suggestion:** implement it as the XML Events `observer`, or remove it and document that actions observe their parent (or `target`).
