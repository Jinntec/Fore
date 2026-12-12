# Tiny City benchmark

```bash
npm start                              # dev server on port 8090
node scripts/tiny-city-bench.mjs       # sizes 12, 20 and 32, all parts; it takes a while
node scripts/tiny-city-bench.mjs --sizes=12 --only=actions --out=/some/other.json
```

Needs an installed Chrome (Playwright, `channel: 'chrome'`). `--only` takes `init`, `actions`,
`profile`, `expressions`, `variants`. Without `--out` the run **overwrites** `results.json`, also
when it measured only a part.

`results.json` is the Phase 10 baseline. Compare runs from the same machine only, with nothing else
busy. The interpretation is in `../PROGRESS.md` (Phase 10).

- **total**: click until the last `refresh-done` and the following frame.
- **recalculate**, **refresh**: Fore's own records; for map actions refresh contains recalculation.
- **profile**: Chrome CPU profile of 10 actions, per action; the profiler adds some overhead.
- **expressions**: median of 5 evaluations without dependency tracking.
