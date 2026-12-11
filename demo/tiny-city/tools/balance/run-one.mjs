import { search } from './search.mjs';
import { table } from './report.mjs';
const overrides = JSON.parse(process.argv[2] ?? '{}');
const t = Date.now();
const result = search(overrides, { keepLogs: false });
console.log(JSON.stringify(overrides), `(${result.total} recipes, ${((Date.now() - t) / 1000).toFixed(1)} s)`);
console.log(table(result));
