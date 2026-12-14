/* eslint-disable no-unused-expressions */
/**
 * Test harness for Tiny City (demo/tiny-city): the demo's own <fx-model>, taken from its index.html,
 * plus triggers that change tiles, catalogue values or the population directly with fx-setvalue.
 * Shared by the tiny-city-*.test.js files. Not a test file itself.
 */
import { fixtureSync, expect, oneEvent } from '@open-wc/testing';

import '../index.js';
// as text: fetching the page would let Vite transform it and optimise the dependencies of its
// demo.js mid-run, which reloads the browser and breaks other test files on a cold cache
import demoPage from '../demo/tiny-city/index.html?raw';

const DEMO = '/demo/tiny-city';

let modelMarkup;
async function demoModel() {
  if (!modelMarkup) {
    const page = new DOMParser().parseFromString(demoPage, 'text/html');
    // the model and the page's named top-level actions (apply-tool, next-day), as the game has them
    const actions = Array.from(page.querySelectorAll('fx-fore > fx-action[id]')).map(
      a => a.outerHTML,
    );
    modelMarkup = [page.querySelector('fx-model').outerHTML, ...actions]
      .join('\n')
      .replaceAll('src="data/', `src="${DEMO}/data/`);
  }
  return modelMarkup;
}

/**
 * One step of a test trigger: [ref, value] sets a value; { call: id } runs a page action
 * (next-day, apply-tool); { reset: instance } resets an instance from its src; { send: id } sends a submission.
 */
function step(s) {
  if (Array.isArray(s)) return `<fx-setvalue ref="${s[0]}" value="${s[1]}"></fx-setvalue>`;
  if (s.call) return `<fx-call action="${s.call}"></fx-call>`;
  if (s.reset) return `<fx-reset instance="${s.reset}"></fx-reset>`;
  if (s.undo) return '<fx-undo></fx-undo>';
  if (s.redo) return '<fx-redo></fx-redo>';
  if (s.send) return `<fx-send submission="${s.send}"></fx-send>`;
  throw new Error(`unknown step ${JSON.stringify(s)}`);
}

/** the demo's model and actions, plus a trigger per entry of `actions`: { id: [step, ...], ... } */
export async function city(actions = {}) {
  const triggers = Object.entries(actions)
    .map(
      ([id, steps]) => `
        <fx-trigger id="${id}"><button></button><fx-action>${steps.map(step).join('')}</fx-action></fx-trigger>`,
    )
    .join('');
  const el = fixtureSync(`<fx-fore>${await demoModel()}${triggers}</fx-fore>`);
  await oneEvent(el, 'refresh-done');
  return el;
}

/** Next Day, as the "Next day" button runs it */
export const nextDay = { call: 'next-day' };
/** a player action: choose a tool, select a tile (as the map does), apply the tool */
export const play = (tool, x, y) => [
  ["instance('ui')/tool", `'${tool}'`],
  ["instance('ui')/x", `'${x}'`],
  ["instance('ui')/y", `'${y}'`],
  { call: 'apply-tool' },
];

export const tile = (x, y, type) => [
  `instance('city')/map/tile[@x = ${x}][@y = ${y}]/@type`,
  `'${type}'`,
];
export const catalog = (type, attr, value) => [
  `instance('catalog')/building[@type = '${type}']/@${attr}`,
  `'${value}'`,
];
export const population = n => [`instance('city')/population`, `'${n}'`];

export const run = (el, id) => el.querySelector(`#${id}`).performActions();
export const doc = (el, id) => el.getModel().getInstance(id).getInstanceData();
export const stats = el =>
  Object.fromEntries(
    Array.from(doc(el, 'stats').documentElement.children).map(e => [e.localName, e.textContent]),
  );
/** the committed reports, as plain objects of their attributes */
export const history = el =>
  Array.from(doc(el, 'history').documentElement.children).map(r =>
    Object.fromEntries(Array.from(r.attributes).map(a => [a.name, a.value])),
  );
/** a value of the city instance */
export const cityValue = (el, name) => doc(el, 'city').querySelector(name).textContent;

export const authoritative = el => {
  const c = doc(el, 'city');
  return ['day', 'treasury', 'population'].map(n => c.querySelector(n).textContent).join('|');
};

/** derived values that are not numbers: road-access lists ' x,y ' keys */
const NOT_NUMERIC = [
  'road-access',
  'road-tiles',
  'essential-needs',
  'overlay-map',
  'chart-population-shape',
  'chart-treasury-shape',
  'chart-debt-shape',
];

/** every numeric statistic is a finite number - never empty, NaN or INF */
export function expectFinite(el) {
  Object.entries(stats(el))
    .filter(([name]) => !NOT_NUMERIC.includes(name))
    .forEach(([name, value]) => {
      expect(value, name).to.match(/^-?\d+(\.\d+)?$/);
      expect(Number.isFinite(Number(value)), name).to.be.true;
    });
}

/** stats as numbers, for the given names */
export const pick = (el, ...names) => {
  const s = stats(el);
  return Object.fromEntries(names.map(n => [n, Number(s[n])]));
};

/**
 * puts an XML text into the staging instance `import`, as a chosen file would (the untrusted input of
 * the Phase 6 load path), and lets the model and the page settle
 */
export async function stage(el, xmlText) {
  const staged = doc(el, 'import');
  const file = staged.querySelector('file');
  file.textContent = '';
  const parsed = new DOMParser().parseFromString(xmlText, 'application/xml');
  file.append(staged.importNode(parsed.documentElement, true));
  el.getModel().updateModel();
  await el.refresh(true);
}

/** the serialized outgoing save, after the `build-package` action ran */
export const savedText = el => new XMLSerializer().serializeToString(doc(el, 'package'));
