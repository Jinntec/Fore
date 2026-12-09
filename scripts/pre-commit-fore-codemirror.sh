#!/usr/bin/env sh
# The committed bundle in demo/fore-codemirror/dist includes src/fore-tree.json and the sources of
# the sub-project. Rebuilds it and adds it to the commit when one of those is committed; CI fails
# on a stale bundle.
set -e
cd "$(git rev-parse --show-toplevel)"

sub=demo/fore-codemirror
inputs="src/fore-tree.json $sub/src $sub/scripts $sub/package.json $sub/package-lock.json"

# shellcheck disable=SC2086
if git diff --cached --quiet -- $inputs; then
  exit 0
fi

# the build reads the working tree, so that has to match what is being committed
# shellcheck disable=SC2086
if ! git diff --quiet -- $inputs || [ -n "$(git ls-files --others --exclude-standard -- $inputs)" ]; then
  echo "fore-codemirror: stage or stash the other changes in these first, its bundle is built from them:"
  echo "  $inputs"
  exit 1
fi

echo "fore-codemirror: rebuilding its bundle"
(
  cd "$sub"
  # build with exactly the locked versions, as CI does
  npm ls --silent >/dev/null 2>&1 || npm ci --silent --no-audit --no-fund
  npm run build --silent
)
git add "$sub/dist"
