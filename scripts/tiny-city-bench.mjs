/* Measurements run one after another on purpose, hence the awaits in loops. */
/* eslint-disable no-await-in-loop, no-plusplus, no-bitwise, no-nested-ternary, no-return-assign, prefer-destructuring, import/no-unresolved, import/no-absolute-path */
/**
 * Tiny City benchmark (Phase 10). Test tooling only: nothing here is part of the demo.
 *
 * Drives the real demo page in Chrome with generated cities of several sizes and reads the timings
 * Fore already records (`model.debugInfo.lastCycle`, `fore.debugInfo.lastRefresh`) plus Chrome's
 * own counters and CPU profile. No Fore code is changed or patched.
 *
 *   npm start                                   # dev server on 8090, in another terminal
 *   node scripts/tiny-city-bench.mjs            # sizes 12, 20, 32 (all parts; it takes a while)
 *   node scripts/tiny-city-bench.mjs --sizes=12 --only=actions,profile,variants
 *
 * Writes demo/tiny-city/bench/results.json and prints Markdown tables.
 */
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';

const arg = (name, fallback) => {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const BASE = arg('base', 'http://localhost:8090/demo/tiny-city/');
const SIZES = arg('sizes', '12,20,32').split(',').map(Number);
const ONLY = arg('only', 'init,actions,profile,expressions,variants').split(',');
const OUT = arg('out', 'demo/tiny-city/bench/results.json');
const WARMUP = 3;
const REPS = 10;
const INITS = 5;
const QUIET_MS = 300;

/**
 * A reproducible city of size × size. "developed": a road on every third row, buildings in a fixed
 * cycle along both sides of each road (about half of all tiles are not grass), power and water
 * spread through them. "empty": grass only. The rows y % 3 = 1 keep their odd columns free, so
 * every city offers free tiles next to a road for the placement runs.
 */
function scenario(size, kind) {
  const cycle = ['house', 'house', 'shop', 'house', 'park', 'house', 'factory', 'house'];
  const tiles = [];
  const free = [];
  let n = 0;
  for (let y = 1; y <= size; y++) {
    for (let x = 1; x <= size; x++) {
      let type = 'grass';
      const lane = y % 3;
      if (kind === 'developed') {
        if (lane === 2) type = 'road';
        else if (lane === 0 || (lane === 1 && x % 2 === 0)) {
          n++;
          type = n % 23 === 0 ? 'solar' : n % 29 === 0 ? 'water' : cycle[n % cycle.length];
        }
      }
      if (type === 'grass' && lane === 1 && x % 2 === 1) free.push({ x, y });
      tiles.push(`<tile x="${x}" y="${y}" type="${type}"/>`);
    }
  }
  const template = readFileSync('demo/tiny-city/data/new-city.xml', 'utf8');
  const xml = template
    .replace(/<map [\s\S]*<\/map>/, `<map width="${size}" height="${size}">${tiles.join('')}</map>`)
    .replace('<treasury>10000</treasury>', '<treasury>100000000</treasury>');
  return { xml, free, buildings: tiles.filter(t => !/type="(grass|road)"/.test(t)).length };
}

/** Page variants for the attribution experiments. Each removes per-tile template expressions. */
const PAGE = readFileSync('demo/tiny-city/index.html', 'utf8');
const attribute = (name, value) => html =>
  html.replace(new RegExp(`(class="tile"[\\s\\S]*?) ${name}="[^"]*"`), `$1 ${name}="${value}"`);
const noOverlayText = html =>
  html
    .replace(
      /\{let \$t := \., \$m := string\(instance\('stats'\)\/overlay-map\)[^}]*\$mode[^}]*\}/,
      '',
    )
    .replace(/(<span class="ov" aria-hidden="true">)\{[^}]*\}/, '$1');
const noSprite = html =>
  html.replace(/href="assets\/tiles\.svg#\{[^"]*"/, 'href="assets/tiles.svg#grass"');
const VARIANTS = {
  'as shipped': h => h,
  'no overlay expressions': h => noOverlayText(attribute('data-overlay', '')(h)),
  'no sprite expression': noSprite,
  'no accessible-name expression': attribute('aria-label', 'tile'),
  'no per-tile expressions': h =>
    [
      attribute('data-overlay', ''),
      noOverlayText,
      noSprite,
      attribute('aria-label', 'tile'),
      attribute('aria-current', 'false'),
      attribute('data-type', 'grass'),
    ].reduce((s, f) => f(s), h),
};

const median = values => {
  const s = [...values].sort((a, b) => a - b);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null;
};
const round = v => (v === null || v === undefined ? v : Math.round(v));
const summary = samples => {
  const keys = Object.keys(samples[0]);
  const out = {};
  for (const k of keys) out[k] = round(median(samples.map(s => s[k])));
  out.min = round(Math.min(...samples.map(s => s.total)));
  out.max = round(Math.max(...samples.map(s => s.total)));
  return out;
};

async function open(browser, size, kind, variant = 'as shipped') {
  const city = scenario(size, kind);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/data/new-city.xml*', route =>
    route.fulfill({ contentType: 'application/xml', body: city.xml }),
  );
  if (variant !== 'as shipped') {
    const html = VARIANTS[variant](PAGE);
    if (html === PAGE) throw new Error(`variant "${variant}" changed nothing`);
    await page.route('**/tiny-city/index.html', route =>
      route.fulfill({ contentType: 'text/html', body: html }),
    );
  }
  await page.addInitScript(() => {
    document.addEventListener(
      'ready',
      e => {
        if (e.target.nodeName === 'FX-FORE') window.__ready = performance.now();
      },
      true,
    );
  });
  await page.goto(`${BASE}index.html`);
  await page.waitForFunction(
    n => window.__ready && document.querySelectorAll('#map button.tile').length === n,
    size * size,
    { timeout: 300000 },
  );
  await page.waitForTimeout(1000);
  await page.evaluate(quiet => {
    const fore = document.querySelector('fx-fore');
    const model = fore.querySelector('fx-model');
    // Observe every cycle Fore records: one action can record several, and only the latest stays
    // readable in debugInfo.lastCycle.
    let log = [];
    let latest = model.debugInfo.lastCycle;
    Object.defineProperty(model.debugInfo, 'lastCycle', {
      configurable: true,
      enumerable: true,
      get: () => latest,
      set: cycle => {
        latest = cycle;
        log.push(cycle);
      },
    });
    /** clicks and waits until no further refresh follows; returns what Fore recorded */
    window.__act = async selector => {
      const [css, index] = selector;
      const el = document.querySelectorAll(css)[index];
      let last = 0;
      let painted = 0;
      const refreshes = [];
      const onRefresh = e => {
        if (e.target !== fore) return;
        last = performance.now();
        refreshes.push({ ...fore.debugInfo.lastRefresh });
        requestAnimationFrame(() => setTimeout(() => (painted = performance.now())));
      };
      log = [];
      fore.addEventListener('refresh-done', onRefresh);
      const start = performance.now();
      el.click();
      while (!last || performance.now() - last < quiet) {
        if (performance.now() - start > 180000) throw new Error(`no refresh after ${css} ${index}`);
        await new Promise(r => setTimeout(r, 20));
      }
      fore.removeEventListener('refresh-done', onRefresh);
      const cycles = log;
      const sum = (list, key) => [...list].reduce((a, c) => a + (c[key] || 0), 0);
      return {
        total: Math.max(last, painted) - start,
        rebuild: sum(cycles, 'rebuildMs'),
        recalculate: sum(cycles, 'recalculateMs'),
        revalidate: sum(cycles, 'revalidateMs'),
        refresh: sum(refreshes, 'durationMs'),
        refreshes: refreshes.length,
        cycles: cycles.length,
        computes: sum(cycles, 'computes'),
      };
    };
    window.__city = () => model.getInstance('city').getDefaultContext();
  }, QUIET_MS);
  return { context, page, city, errors };
}

const tileIndex = (size, { x, y }) => (y - 1) * size + (x - 1);
const act = (page, css, index = 0) => page.evaluate(s => window.__act(s), [css, index]);
const tool = (page, name) => act(page, `button.tool[data-tool="${name}"]`);
const typeAt = (page, { x, y }) =>
  page.evaluate(
    ([tx, ty]) => window.__city().querySelector(`tile[x="${tx}"][y="${ty}"]`).getAttribute('type'),
    [x, y],
  );

/** WARMUP + REPS runs of one click per free tile; checks that each click did what it should */
async function series(page, size, tiles, expected) {
  const samples = [];
  for (const t of tiles.slice(0, WARMUP + REPS)) {
    samples.push(await act(page, '#map button.tile', tileIndex(size, t)));
    const type = await typeAt(page, t);
    if (type !== expected) throw new Error(`tile ${t.x},${t.y} is ${type}, expected ${expected}`);
  }
  return summary(samples.slice(WARMUP));
}

async function actions(browser, size, kind) {
  const { context, page, city, errors } = await open(browser, size, kind);
  const free = city.free;
  const out = {};
  const park = free.slice(0, WARMUP + REPS);
  const house = free.slice(park.length, 2 * (WARMUP + REPS));
  await tool(page, 'park');
  out['place park'] = await series(page, size, park, 'park');
  await tool(page, 'demolish');
  out.demolish = await series(page, size, park, 'grass');
  await tool(page, 'house');
  if (house.length >= WARMUP + 3) out['place house'] = await series(page, size, house, 'house');
  await tool(page, 'road');
  out['place road'] = await series(page, size, park, 'road');
  await tool(page, 'inspect');
  const inspect = [];
  for (let i = 0; i < WARMUP + REPS; i++) {
    inspect.push(await act(page, '#map button.tile', tileIndex(size, free[i])));
  }
  out['inspect a tile'] = summary(inspect.slice(WARMUP));
  const days = [];
  for (let i = 0; i < WARMUP + REPS; i++) days.push(await act(page, '.next-day button'));
  out['next day'] = summary(days.slice(WARMUP));
  const day = await page.evaluate(() => Number(window.__city().querySelector('day').textContent));
  if (day !== 1 + WARMUP + REPS) throw new Error(`day ${day} after ${WARMUP + REPS} days`);
  await context.close();
  if (errors.length) throw new Error(errors.join('\n'));
  return out;
}

async function init(browser, size, kind) {
  const samples = [];
  for (let i = 0; i < INITS; i++) {
    const { context, page } = await open(browser, size, kind);
    samples.push(
      await page.evaluate(() => {
        const fore = document.querySelector('fx-fore');
        const d = fore.debugInfo;
        return {
          total: window.__ready,
          modelConstruct: d.modelConstructDoneAt - d.modelConstructStartedAt,
          elements: document.getElementsByTagName('*').length,
        };
      }),
    );
    await context.close();
  }
  return summary(samples);
}

/** CPU profile of placements, attributed to XPath, Fore, garbage collection and the browser */
async function profile(browser, size, what) {
  const { context, page, city } = await open(browser, size, 'developed');
  await tool(page, 'park');
  for (const t of city.free.slice(0, 2)) await act(page, '#map button.tile', tileIndex(size, t));
  const runs =
    what === 'next day'
      ? Array.from({ length: REPS }, () => ['.next-day button', 0])
      : city.free.slice(2, 2 + REPS).map(t => ['#map button.tile', tileIndex(size, t)]);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
  const metrics = async () =>
    Object.fromEntries(
      (await cdp.send('Performance.getMetrics')).metrics.map(m => [m.name, m.value]),
    );
  const before = await metrics();
  await cdp.send('Profiler.start');
  for (const [css, index] of runs) await act(page, css, index);
  const { profile: p } = await cdp.send('Profiler.stop');
  const after = await metrics();
  await context.close();

  const byId = new Map(p.nodes.map(n => [n.id, n]));
  const parent = new Map();
  p.nodes.forEach(n => (n.children || []).forEach(c => parent.set(c, n.id)));
  const isXPath = n => /fontoxpath|xspattern|prsc/i.test(n.callFrame.url);
  const bucket = n => {
    const { url, functionName } = n.callFrame;
    if (functionName === '(idle)') return 'idle';
    if (functionName === '(garbage collector)') return 'garbage collection';
    if (isXPath(n)) return 'XPath engine';
    if (/\/src\/|\/index\.js/.test(url)) return 'Fore';
    if (url) return 'other script';
    return 'browser (native DOM, layout, other)';
  };
  const self = {};
  let insideXPath = 0;
  let busy = 0;
  const functions = {};
  p.samples.forEach((id, i) => {
    const ms = (p.timeDeltas[i] || 0) / 1000;
    const node = byId.get(id);
    const b = bucket(node);
    if (b === 'idle') return;
    busy += ms;
    self[b] = (self[b] || 0) + ms;
    for (let n = node; n; n = byId.get(parent.get(n.id))) {
      if (isXPath(n)) {
        insideXPath += ms;
        break;
      }
    }
    if (b === 'Fore' || b.startsWith('browser')) {
      const key = `${node.callFrame.functionName || '(anonymous)'} ${node.callFrame.url.split('/').pop().split('?')[0]}`;
      functions[key] = (functions[key] || 0) + ms;
    }
  });
  const per = v => round(v / runs.length);
  return {
    perAction: {
      busy: per(busy),
      self: Object.fromEntries(Object.entries(self).map(([k, v]) => [k, per(v)])),
      insideXPathCalls: per(insideXPath),
      layout: per((after.LayoutDuration - before.LayoutDuration) * 1000),
      styleRecalc: per((after.RecalcStyleDuration - before.RecalcStyleDuration) * 1000),
    },
    hottest: Object.entries(functions)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name, v]) => ({ name, ms: per(v) })),
  };
}

/**
 * What single expressions cost, evaluated with Fore's own XPath functions against the live data of
 * a developed city (without dependency tracking, so a lower bound for what Fore pays).
 */
async function expressions(browser, size) {
  const { context, page } = await open(browser, size, 'developed');
  const result = await page.evaluate(async html => {
    const xpath = await import('/src/model/xpath.js');
    const fore = document.querySelector('fx-fore');
    const model = fore.querySelector('fx-model');
    const root = model.getInstance('city').getDefaultContext();
    const timed = run => {
      const times = [];
      for (let i = 0; i < 5; i++) {
        const start = performance.now();
        run();
        times.push(performance.now() - start);
      }
      return times.sort((a, b) => a - b)[2];
    };
    const binds = [...model.querySelectorAll('fx-bind[calculate]')].map(bind => {
      const ref = bind.getAttribute('ref');
      const node = xpath.evaluateXPathToNodes(ref, root, bind)[0] || root;
      const calculate = bind.getAttribute('calculate');
      return { ref, ms: timed(() => xpath.evaluateXPathToString(calculate, node, bind)) };
    });
    // the per-tile templates of the map: cost of evaluating each once for every tile
    // taken from the source page: fx-repeat does not keep the template element in place
    const template = new DOMParser()
      .parseFromString(html, 'text/html')
      .querySelector('#map template')
      .content.querySelector('button.tile');
    const map = document.querySelector('#map');
    const tiles = [...root.querySelectorAll('tile')];
    const sources = {
      'data-type': template.getAttribute('data-type'),
      'data-overlay': template.getAttribute('data-overlay'),
      'aria-current': template.getAttribute('aria-current'),
      'aria-label': template.getAttribute('aria-label'),
      sprite: template.querySelector('use').getAttribute('href'),
      'overlay value': template.querySelector('.ov').textContent,
    };
    const braces = text => {
      const found = [];
      let depth = 0;
      let start = 0;
      for (let i = 0; i < text.length; i++) {
        if (text[i] === '{' && depth++ === 0) start = i + 1;
        else if (text[i] === '}' && --depth === 0) found.push(text.slice(start, i));
      }
      return found;
    };
    const templates = Object.entries(sources).map(([name, source]) => ({
      name,
      ms: timed(() => {
        for (const tile of tiles) {
          for (const e of braces(source)) xpath.evaluateXPathToString(e, tile, map);
        }
      }),
    }));
    return { binds, templates };
  }, PAGE);
  await context.close();
  const total = result.binds.reduce((a, b) => a + b.ms, 0);
  return {
    bindCount: result.binds.length,
    allBindsMs: round(total),
    slowestBinds: result.binds
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 10)
      .map(b => ({ ref: b.ref, ms: Math.round(b.ms * 10) / 10 })),
    tileTemplates: result.templates.map(t => ({ name: t.name, ms: round(t.ms) })),
  };
}

async function variants(browser, size) {
  const out = {};
  for (const variant of Object.keys(VARIANTS)) {
    const { context, page, city } = await open(browser, size, 'developed', variant);
    await tool(page, 'park');
    const place = await series(page, size, city.free, 'park');
    await tool(page, 'inspect');
    const inspect = [];
    for (let i = 0; i < WARMUP + REPS; i++) {
      inspect.push(await act(page, '#map button.tile', tileIndex(size, city.free[i])));
    }
    out[variant] = { ...place, inspect: summary(inspect.slice(WARMUP)).total };
    await context.close();
  }
  return out;
}

const table = (head, rows) =>
  [head, head.map(() => '---'), ...rows].map(r => `| ${r.join(' | ')} |`).join('\n');

async function main() {
  const browser = await chromium.launch({ channel: 'chrome' });
  const results = {
    date: new Date().toISOString().slice(0, 10),
    machine: `${os.cpus()[0].model}, ${os.cpus().length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GB, ${os.platform()} ${os.release()}`,
    browser: `Chrome ${browser.version()}, headless, 1280×900, Vite dev server (unbundled source)`,
    method: { warmup: WARMUP, repetitions: REPS, initLoads: INITS, quietMs: QUIET_MS },
    cities: {},
    init: {},
    actions: {},
    profile: {},
    expressions: {},
    variants: {},
  };
  const save = () => {
    mkdirSync(OUT.replace(/\/[^/]*$/, ''), { recursive: true });
    writeFileSync(OUT, `${JSON.stringify(results, null, 2)}\n`);
  };
  try {
    for (const size of SIZES) {
      for (const kind of ['empty', 'developed']) {
        const key = `${size}×${size} ${kind}`;
        results.cities[key] = { tiles: size * size, buildings: scenario(size, kind).buildings };
        if (ONLY.includes('init')) results.init[key] = await init(browser, size, kind);
        if (ONLY.includes('actions')) results.actions[key] = await actions(browser, size, kind);
        console.error(`done: ${key}`);
        save();
      }
      if (ONLY.includes('profile')) {
        for (const what of ['place park', 'next day']) {
          results.profile[`${size}×${size} ${what}`] = await profile(browser, size, what);
        }
      }
      if (ONLY.includes('expressions')) {
        results.expressions[`${size}×${size}`] = await expressions(browser, size);
      }
      if (ONLY.includes('variants')) {
        results.variants[`${size}×${size}`] = await variants(browser, size);
      }
      console.error(`done: ${size}×${size} profile and variants`);
      save();
    }
  } finally {
    await browser.close();
  }

  console.log(`${results.machine}\n${results.browser}\n`);
  console.log(
    table(
      ['city', 'buildings', 'ready ms', 'model construct ms', 'elements'],
      Object.entries(results.init).map(([k, v]) => [
        k,
        results.cities[k].buildings,
        v.total,
        v.modelConstruct,
        v.elements,
      ]),
    ),
  );
  console.log();
  console.log(
    table(
      ['city', 'action', 'total ms (min–max)', 'recalculate', 'refresh', 'cycles', 'computes'],
      Object.entries(results.actions).flatMap(([k, v]) =>
        Object.entries(v).map(([a, s]) => [
          k,
          a,
          `${s.total} (${s.min}–${s.max})`,
          s.recalculate,
          s.refresh,
          s.cycles,
          s.computes,
        ]),
      ),
    ),
  );
  console.log(
    `\n${JSON.stringify({ profile: results.profile, expressions: results.expressions }, null, 1)}`,
  );
  for (const [size, v] of Object.entries(results.variants)) {
    console.log(
      `\n${table(
        [`${size} developed`, 'place park ms', 'recalculate', 'refresh', 'inspect ms'],
        Object.entries(v).map(([name, s]) => [name, s.total, s.recalculate, s.refresh, s.inspect]),
      )}`,
    );
  }
}

main().catch(e => {
  console.error(e);
  process.exitCode = 1;
});
