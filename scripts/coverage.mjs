#!/usr/bin/env node
/**
 * Line coverage for `src/` using Chrome's built-in V8 coverage (no instrumentation).
 *
 * Why not `karma --coverage`? The Istanbul path hangs after the run finishes and reports 0/0.
 *
 * Unit: starts a Karma server without a browser, launches headless Chrome ourselves, attaches
 * over the DevTools protocol, starts precise coverage, lets `karma run` execute the tests, then
 * maps V8 block ranges of `src/` files to line coverage.
 *
 * E2E: starts the Vite dev server (unless one already listens on :8090), runs `cypress run` in
 * Chrome with a remote debugging port and attaches to it. V8 resets its counters on every
 * `takePreciseCoverage`, so coverage is polled while Cypress runs and OR-merged. Because Cypress
 * reloads the page between tests, anything executed in the last poll interval before a
 * navigation can be missed: treat e2e numbers as a slight underestimate.
 *
 * A unit run that stalls (`karma run` never finishing, typically after the browser disconnected, or
 * Chrome no longer answering over DevTools) is killed and repeated, up to three attempts. Failing
 * tests are not retried. A run in which no test executes at all fails.
 *
 * Every .js file in `src/` counts, one that no test loads with 0% (see EXCLUDE for the
 * exceptions). Only lines holding code count, not blank lines and comments.
 *
 * coverage-baseline.json (committed) records the goal and the numbers of the last accepted run.
 * `--check` fails if a total drops more than TOLERANCE points below it, as CI does for the unit
 * tests. `--update-baseline` records the current numbers for the modes that ran.
 *
 * Usage:
 *   npm run coverage                      unit tests
 *   npm run coverage:e2e                  Cypress specs (slow)
 *   npm run coverage:all                  both, merged
 *   ... -- --grep test/foo.test.js        limit unit tests
 *   ... -- --spec cypress/e2e/foo.cy.ts   limit Cypress specs
 *   ... -- --check                        compare with the baseline
 *   ... -- --update-baseline              record this run in the baseline
 * Env:    CHROME_BIN               path to a Chrome/Chromium binary (unit mode)
 *         COVERAGE_KARMA_TIMEOUT   seconds before a unit run counts as stalled (default 180)
 * Output: table on stdout, coverage/summary.json with per-file counts and uncovered line ranges
 *         (coverage/ is git-ignored, every run overwrites the file)
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const CDP = require('chrome-remote-interface');
const acorn = require('acorn');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KARMA_PORT = 9876;
const VITE_PORT = 8090;
const UNIT_DEBUG_PORT = 9333;
const E2E_DEBUG_PORT = 9334;
const POLL_MS = 200;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KARMA_TIMEOUT_MS = (Number(process.env.COVERAGE_KARMA_TIMEOUT) || 180) * 1000;
const SPEC_TIMEOUT_MS = 10 * 60 * 1000;
const CDP_TIMEOUT_MS = 30 * 1000;
const UNIT_ATTEMPTS = 3;
const EXCLUDE = new Set([
  'src/drawdown.js', // third-party Markdown converter, only loaded by demo pages
]);
const BASELINE = path.join(ROOT, 'coverage-baseline.json');
const TOLERANCE = 0.5; // percentage points; Cypress runs vary by a few tenths

/** A run that stopped making progress, as opposed to one that failed. */
class Stalled extends Error {}

/** A DevTools call on a hung page never settles, so every one of them gets a deadline. */
function withTimeout(promise, what, ms = CDP_TIMEOUT_MS) {
  let t;
  const deadline = new Promise((_, reject) => {
    t = setTimeout(() => reject(new Stalled(`${what} did not answer within ${ms / 1000}s`)), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(t));
}

/** Wait for a child to exit; kill it and return 'timeout' if it takes too long. */
function exited(proc, ms) {
  return new Promise(resolve => {
    const t = setTimeout(() => {
      killTree(proc);
      resolve('timeout');
    }, ms);
    proc.on('exit', code => {
      clearTimeout(t);
      resolve(code ?? 1);
    });
  });
}

const args = process.argv.slice(2);
const opt = name => {
  const i = args.indexOf(name);
  return i > -1 ? args[i + 1] : undefined;
};
const mode = args.includes('--all') ? 'all' : args.includes('--e2e') ? 'e2e' : 'unit';
const grep = opt('--grep');
const spec = opt('--spec');
const check = args.includes('--check');
const updateBaseline = args.includes('--update-baseline');
if ((check || updateBaseline) && (grep || spec)) {
  console.error('--check and --update-baseline need a full run, without --grep or --spec.');
  process.exit(1);
}

const children = new Set();

/**
 * Kills a child together with everything it spawned. Killing just the `npx` process leaves karma,
 * Cypress or Chrome helpers behind, which keep their ports and make the next run hang.
 */
function killTree(proc) {
  try {
    process.kill(-proc.pid, 'SIGKILL'); // the process group, see `detached` in start()
  } catch {
    proc.kill('SIGKILL'); // group already gone, or no process groups on this platform
  }
}

/** killTree, then wait until the child is gone. */
async function stop(proc) {
  if (!proc) return;
  const gone =
    proc.exitCode !== null || proc.signalCode !== null
      ? Promise.resolve()
      : new Promise(resolve => proc.once('exit', resolve));
  killTree(proc);
  await Promise.race([gone, sleep(5000)]);
  children.delete(proc);
}

const killAll = () => children.forEach(killTree);
// Children live in their own process groups, so a Ctrl-C in the terminal does not reach them.
for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
  ['SIGHUP', 129],
]) {
  process.on(signal, () => {
    killAll();
    process.exit(code);
  });
}

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const found = candidates.find(c => fs.existsSync(c));
  if (!found) throw new Error('Chrome not found. Set CHROME_BIN to a Chrome/Chromium binary.');
  return found;
}

function start(cmd, cmdArgs, options = {}) {
  const proc = spawn(cmd, cmdArgs, {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
    ...options,
  });
  children.add(proc);
  const log = { text: '' };
  proc.stdout?.on('data', d => (log.text += d));
  proc.stderr?.on('data', d => (log.text += d));
  return { proc, log };
}

const httpGet = (port, urlPath = '/') =>
  new Promise((resolve, reject) => {
    http
      .get({ port, path: urlPath }, res => {
        let body = '';
        res.on('data', d => (body += d));
        res.on('end', () => resolve(body));
      })
      .on('error', reject);
  });

async function waitForPort(port, what, tries = 120) {
  for (let i = 0; i < tries; i++) {
    try {
      await httpGet(port);
      return;
    } catch {
      await sleep(500);
    }
  }
  throw new Error(`${what} did not start on port ${port}`);
}

async function connectCDP(port, matchUrl) {
  for (let i = 0; i < 120; i++) {
    try {
      const targets = await withTimeout(CDP.List({ port }), 'Chrome target list');
      const target = targets.find(
        t => t.type === 'page' && (!matchUrl || t.url.includes(matchUrl)),
      );
      if (target) return await withTimeout(CDP({ port, target }), 'Chrome DevTools');
    } catch {
      /* not up yet */
    }
    await sleep(500);
  }
  throw new Error(`Could not connect to Chrome DevTools on port ${port}`);
}

// ---------------------------------------------------------------------------
// Coverage accumulation
// ---------------------------------------------------------------------------

const SRC_RE = /^https?:\/\/localhost:\d+\/(?:base\/)?(src\/.*?\.js|index\.js)(?:\?.*)?$/;

/** acc: Map<relative file, { url, executed: Uint8Array }> — flags every char V8 saw executing. */
function accumulate(acc, scripts) {
  for (const s of scripts) {
    const m = s.url.match(SRC_RE);
    if (!m) continue;
    const ranges = s.functions.flatMap(fn => fn.ranges);
    if (!ranges.length || ranges.every(r => r.count === 0)) continue;
    const length = Math.max(...ranges.map(r => r.endOffset));

    let entry = acc.get(m[1]);
    if (!entry) {
      entry = { url: s.url, executed: new Uint8Array(length) };
      acc.set(m[1], entry);
    } else if (entry.executed.length < length) {
      const grown = new Uint8Array(length);
      grown.set(entry.executed);
      entry.executed = grown;
    }
    entry.url = s.url;

    // V8 lists outer ranges first, so inner ranges override on later iterations.
    const cnt = new Uint8Array(length);
    for (const r of ranges) cnt.fill(r.count > 0 ? 1 : 0, r.startOffset, r.endOffset);
    for (let i = 0; i < length; i++) if (cnt[i]) entry.executed[i] = 1;
  }
}

/** Per line: true (executed), false (not executed), null (no code: blank or comment). */
function toLineCoverage(src, executed) {
  const code = new Uint8Array(src.length);
  acorn.parse(src, {
    ecmaVersion: 'latest',
    sourceType: 'module',
    allowHashBang: true,
    onToken: t => code.fill(1, t.start, t.end),
  });

  let off = 0;
  return src.split('\n').map(l => {
    const start = off;
    off += l.length + 1;
    let result = null;
    for (let i = start; i < start + l.length; i++) {
      if (!code[i] || /\s/.test(src[i])) continue;
      if (executed[i]) return true;
      result = false;
    }
    return result;
  });
}

/** Resolve the source text V8's offsets refer to: raw file for Karma, served text for Vite. */
async function readSource(file, url, served) {
  if (served) {
    try {
      const u = new URL(url);
      return await httpGet(Number(u.port), u.pathname + u.search);
    } catch {
      /* fall through to local file */
    }
  }
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

async function finalize(acc, served) {
  const lines = new Map();
  for (const [file, entry] of acc) {
    const src = await readSource(file, entry.url, served);
    lines.set(file, toLineCoverage(src, entry.executed));
  }
  return lines;
}

function mergeLines(a, b) {
  const out = new Map(a);
  for (const [file, lc] of b) {
    const prev = out.get(file);
    if (!prev) out.set(file, lc);
    else {
      const merged = prev.length >= lc.length ? prev.slice() : lc.slice();
      for (let i = 0; i < Math.min(prev.length, lc.length); i++) merged[i] = prev[i] || lc[i];
      out.set(file, merged);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Runners
// ---------------------------------------------------------------------------

/** runUnitOnce, repeated if it stalls. */
async function runUnit(tmp) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await runUnitOnce(fs.mkdtempSync(path.join(tmp, 'unit-')));
    } catch (e) {
      if (!(e instanceof Stalled) || attempt === UNIT_ATTEMPTS) throw e;
      console.warn(`Unit run stalled (${e.message}); retrying ${attempt + 1}/${UNIT_ATTEMPTS}`);
    }
  }
}

/** Fails if something listens on `port`: we would silently talk to it instead of our own process. */
async function assertPortFree(port) {
  try {
    await withTimeout(httpGet(port), `port ${port}`, 5000);
  } catch (e) {
    if (e.code === 'ECONNREFUSED') return;
  }
  throw new Error(
    `Port ${port} is in use (a leftover or watching Karma?). Stop that process first.`,
  );
}

async function runUnitOnce(tmp) {
  await assertPortFree(KARMA_PORT);
  await assertPortFree(UNIT_DEBUG_PORT);
  const karmaConf = path.join(tmp, 'karma.v8.conf.js');
  fs.writeFileSync(
    karmaConf,
    `const base = require(${JSON.stringify(path.join(ROOT, 'karma.conf.js'))});
module.exports = config => {
  base(config);
  config.set({
    basePath: ${JSON.stringify(ROOT)},
    browsers: [],
    singleRun: false,
    autoWatch: false,
    reporters: ['dots'],
  });
};
`,
  );

  const server = start('npx', ['karma', 'start', karmaConf, ...(grep ? ['--grep', grep] : [])]);
  const chrome = start(
    findChrome(),
    [
      '--headless=new',
      `--remote-debugging-port=${UNIT_DEBUG_PORT}`,
      `--user-data-dir=${path.join(tmp, 'chrome-profile')}`,
      '--disable-web-security',
      '--disable-gpu',
      '--no-sandbox',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let client;
  let run;
  try {
    // Karma's config silences INFO logs, so wait for the port rather than a log line.
    await waitForPort(KARMA_PORT, `Karma (${server.log.text})`);
    client = await connectCDP(UNIT_DEBUG_PORT);
    await withTimeout(client.Profiler.enable(), 'Profiler.enable');
    await withTimeout(client.Page.enable(), 'Page.enable');
    await withTimeout(
      client.Profiler.startPreciseCoverage({ callCount: false, detailed: true }),
      'Profiler.startPreciseCoverage',
    );
    await withTimeout(
      client.Page.navigate({ url: `http://localhost:${KARMA_PORT}/?id=coverage` }),
      'Page.navigate',
    );
    await sleep(3000); // let Karma capture the browser

    // no --grep here: after `karma run --` it would reach Mocha and filter by test title
    run = start('npx', ['karma', 'run']);
    const code = await exited(run.proc, KARMA_TIMEOUT_MS);
    if (code === 'timeout') {
      throw new Stalled(`karma run did not finish within ${KARMA_TIMEOUT_MS / 1000}s`);
    }
    const { result } = await withTimeout(
      client.Profiler.takePreciseCoverage(),
      'Profiler.takePreciseCoverage',
    );

    const acc = new Map();
    accumulate(acc, result);
    const summary = run.log.text
      .split('\n')
      .filter(l => /Executed \d+ of/.test(l))
      .pop();
    const executed = [...run.log.text.matchAll(/Executed (\d+) of/g)].pop()?.[1];
    // Karma succeeds with nothing to execute, eg. if the test files could not be found
    if (!Number(executed)) {
      throw new Error(`No unit tests ran.\n${run.log.text.slice(-4000)}`);
    }
    return {
      label: 'unit',
      lines: await finalize(acc, false),
      summary: summary && summary.replace(/\x1b\[[0-9;]*m/g, '').trim(),
      ok: code === 0,
      log: run.log.text,
    };
  } finally {
    // a hung page must not keep us from cleaning up
    if (client) await withTimeout(client.close(), 'closing DevTools', 5000).catch(() => {});
    await Promise.all([stop(run?.proc), stop(chrome.proc), stop(server.proc)]);
  }
}

/**
 * One `cypress run` per spec. Running all specs in a single process crashes Cypress on this
 * project ("* is not a valid URL" after the first spec), and a separate process per spec also
 * keeps one failing spec from hiding the coverage of the others.
 */
async function runSpec(specFile, acc) {
  const cypress = start('npx', ['cypress', 'run', '--browser', 'chrome', '--spec', specFile], {
    env: { ...process.env, CYPRESS_REMOTE_DEBUGGING_PORT: String(E2E_DEBUG_PORT) },
  });
  let exitCode;
  exited(cypress.proc, SPEC_TIMEOUT_MS).then(c => (exitCode = c));

  let client;
  let polls = 0;
  try {
    while (exitCode === undefined) {
      if (!client) {
        // Cypress opens its debug port a moment after start-up.
        try {
          const targets = await withTimeout(
            CDP.List({ port: E2E_DEBUG_PORT }),
            'Cypress target list',
          );
          const target = targets.find(
            t => t.type === 'page' && t.url.includes(`localhost:${VITE_PORT}`),
          );
          if (!target) throw new Error('no page yet');
          client = await withTimeout(CDP({ port: E2E_DEBUG_PORT, target }), 'Cypress DevTools');
          client.on('disconnect', () => (client = undefined));
          await withTimeout(client.Profiler.enable(), 'Profiler.enable');
          await withTimeout(
            client.Profiler.startPreciseCoverage({ callCount: false, detailed: true }),
            'Profiler.startPreciseCoverage',
          );
        } catch {
          client = undefined;
          await sleep(200);
          continue;
        }
      }
      try {
        const { result } = await withTimeout(
          client.Profiler.takePreciseCoverage(),
          'Profiler.takePreciseCoverage',
        );
        accumulate(acc, result);
        polls++;
      } catch {
        /* page navigating */
      }
      await sleep(POLL_MS);
    }
  } finally {
    await stop(cypress.proc);
  }
  const text = cypress.log.text.replace(/\x1b\[[0-9;]*m/g, '');
  const tests = Number((text.match(/Tests:\s+(\d+)/) || [])[1] || 0);
  const passing = Number((text.match(/Passing:\s+(\d+)/) || [])[1] || 0);
  const failing = Number((text.match(/Failing:\s+(\d+)/) || [])[1] || 0);
  return { ok: exitCode === 0, tests, ran: passing + failing, failing, polls, log: text };
}

async function runE2e() {
  let vite;
  try {
    await httpGet(VITE_PORT);
    console.log(`Reusing server already running on :${VITE_PORT}`);
  } catch {
    vite = start('npx', ['vite', '--port', String(VITE_PORT), '--strictPort'], {
      env: { ...process.env, BROWSER: 'none' },
    });
    await waitForPort(VITE_PORT, 'Vite dev server');
  }

  try {
    const specs = spec
      ? spec.split(',')
      : walk(path.join(ROOT, 'cypress', 'e2e'), /\.cy\.(js|ts|jsx|tsx)$/)
          .map(f => path.relative(ROOT, f))
          .sort();
    const acc = new Map();
    const failed = [];
    let tests = 0;
    let ranTests = 0;
    let failingTests = 0;
    let lastLog = '';
    for (const [i, specFile] of specs.entries()) {
      const r = await runSpec(specFile, acc);
      tests += r.tests;
      ranTests += r.ran;
      lastLog = r.log;
      failingTests += r.failing;
      if (!r.ok) failed.push(specFile);
      console.log(
        `[${i + 1}/${specs.length}] ${r.ok ? 'ok  ' : 'FAIL'} ${specFile} ` +
          `(${r.tests} tests, ${r.failing} failing)`,
      );
    }
    if (!ranTests) throw new Error(`No Cypress tests ran.\n${lastLog.slice(-4000)}`);
    if (!acc.size) throw new Error('No coverage collected.');
    return {
      label: 'e2e',
      lines: await finalize(acc, true), // Vite is still up here
      summary:
        `Cypress: ${specs.length} specs, ${tests} tests, ${failingTests} failing` +
        (failed.length ? `; failed specs:\n  ${failed.join('\n  ')}` : ''),
      ok: failed.length === 0,
      log: failed.length ? `${failed.length} spec(s) failed` : '',
    };
  } finally {
    await stop(vite?.proc);
  }
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function walk(dir, match = /\.js$/) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap(e =>
      e.isDirectory()
        ? walk(path.join(dir, e.name), match)
        : match.test(e.name)
          ? [path.join(dir, e.name)]
          : [],
    );
}

/** Uncovered line ranges, e.g. "12-18,40". Blank and comment lines do not interrupt a range. */
function uncoveredRanges(lc) {
  const ranges = [];
  let from;
  let to;
  const flush = () => {
    if (from) ranges.push(from === to ? `${from}` : `${from}-${to}`);
    from = undefined;
  };
  lc.forEach((c, i) => {
    if (c === true) flush();
    else if (c === false) {
      if (!from) from = i + 1;
      to = i + 1;
    }
  });
  flush();
  return ranges.join(',');
}

const percent = (covered, total) => (total ? Math.round((1000 * covered) / total) / 10 : 100);

function report(title, loadedLines) {
  const sources = walk(path.join(ROOT, 'src'))
    .map(f => path.relative(ROOT, f))
    .sort();
  const unloaded = sources.filter(f => !loadedLines.has(f) && !EXCLUDE.has(f));
  const lines = new Map([...loadedLines].filter(([file]) => !EXCLUDE.has(file)));
  for (const file of unloaded) {
    const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
    lines.set(file, toLineCoverage(src, new Uint8Array(src.length)));
  }

  const rows = [...lines].map(([file, lc]) => ({
    file,
    covered: lc.filter(c => c === true).length,
    total: lc.filter(c => c !== null).length,
    uncovered: uncoveredRanges(lc),
  }));
  const total = rows.reduce((a, r) => a + r.total, 0);
  const covered = rows.reduce((a, r) => a + r.covered, 0);

  rows.sort((a, b) => a.covered / a.total - b.covered / b.total);
  console.log(
    `\n${title}: ${percent(covered, total).toFixed(1)}% line coverage ` +
      `(${covered}/${total}) in ${rows.length} src files, ${unloaded.length} of them never loaded\n`,
  );
  console.log('Lowest coverage (files with >= 20 lines):');
  rows
    .filter(r => r.total >= 20)
    .slice(0, 25)
    .forEach(r =>
      console.log(
        `${((100 * r.covered) / r.total).toFixed(0).padStart(4)}%  ` +
          `${String(r.covered).padStart(5)}/${String(r.total).padEnd(5)} ${r.file}`,
      ),
    );
  if (unloaded.length) console.log(`\nNever loaded:\n${unloaded.map(f => `  ${f}`).join('\n')}`);
  return { covered, total, files: rows, unloaded };
}

// ---------------------------------------------------------------------------
// Baseline
// ---------------------------------------------------------------------------

const readBaseline = () =>
  fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : {};

const filePercents = result =>
  Object.fromEntries(
    result.files
      .map(f => [f.file, percent(f.covered, f.total)])
      .sort(([a], [b]) => a.localeCompare(b)),
  );

/** Returns false if a total dropped by more than TOLERANCE. */
function checkBaseline(results) {
  const baseline = readBaseline();
  let passed = true;
  for (const [label, result] of Object.entries(results)) {
    const base = baseline[label];
    if (!base) {
      console.log(`\nNo ${label} baseline to compare with.`);
      continue;
    }
    const now = percent(result.covered, result.total);
    const ok = now >= base.percent - TOLERANCE;
    console.log(`\n${label}: ${now}%, baseline ${base.percent}%: ${ok ? 'ok' : 'DROPPED'}`);
    if (ok) continue;
    passed = false;
    Object.entries(filePercents(result))
      .map(([file, p]) => ({ file, p, was: base.files[file] }))
      .filter(f => f.was === undefined || f.p < f.was)
      .sort((a, b) => a.p - (a.was ?? 100) - (b.p - (b.was ?? 100)))
      .slice(0, 10)
      .forEach(f => console.log(`  ${f.file}: ${f.p}% (${f.was ?? 'new file'})`));
  }
  return passed;
}

function writeBaseline(results) {
  const baseline = readBaseline();
  for (const [label, result] of Object.entries(results)) {
    const { covered, total } = result;
    baseline[label] = {
      percent: percent(covered, total),
      covered,
      total,
      files: filePercents(result),
    };
  }
  fs.writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`\nWrote ${path.basename(BASELINE)}`);
}

function reportGoal(combined) {
  const { goal } = readBaseline();
  if (!goal || !combined) return;
  const below = combined.files.filter(
    f => f.total >= goal.minFileLines && percent(f.covered, f.total) < goal.minFile,
  );
  console.log(
    `\nGoal: ${goal.combined}% combined (now ${percent(combined.covered, combined.total)}%), ` +
      `no file of ${goal.minFileLines}+ lines below ${goal.minFile}% (now ${below.length})`,
  );
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fore-coverage-'));
let ok = true;
try {
  const runs = [];
  if (mode !== 'e2e') runs.push(await runUnit(tmp));
  if (mode !== 'unit') runs.push(await runE2e());

  const out = {};
  let merged = new Map();
  for (const r of runs) {
    if (r.summary) console.log(`\n[${r.label}] ${r.summary}`);
    if (!r.ok) {
      ok = false;
      console.error(r.log.slice(-4000));
      console.error(`${r.label} tests failed; coverage below is incomplete.`);
    }
    out[r.label] = report(`${r.label} coverage`, r.lines);
    merged = mergeLines(merged, r.lines);
  }
  if (runs.length > 1) out.combined = report('Combined coverage', merged);

  fs.mkdirSync(path.join(ROOT, 'coverage'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'coverage', 'summary.json'), JSON.stringify(out, null, 2));
  console.log('\nWrote coverage/summary.json');
  reportGoal(out.combined);
  if (check && !checkBaseline(out)) ok = false;
  if (updateBaseline) {
    if (ok) writeBaseline(out);
    else console.error('Baseline not updated: this run failed.');
  }
} finally {
  killAll();
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(ok ? 0 : 1);
