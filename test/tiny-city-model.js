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
    const model = new DOMParser().parseFromString(demoPage, 'text/html').querySelector('fx-model');
    modelMarkup = model.outerHTML.replaceAll('src="data/', `src="${DEMO}/data/`);
  }
  return modelMarkup;
}

/** the demo's model, plus a trigger per entry of `actions`: { id: [ref, value] , ... } */
export async function city(actions = {}) {
  const triggers = Object.entries(actions)
    .map(
      ([id, steps]) => `
        <fx-trigger id="${id}"><button></button><fx-action>
          ${steps.map(([ref, value]) => `<fx-setvalue ref="${ref}" value="${value}"></fx-setvalue>`).join('')}
        </fx-action></fx-trigger>`,
    )
    .join('');
  const el = fixtureSync(`<fx-fore>${await demoModel()}${triggers}</fx-fore>`);
  await oneEvent(el, 'refresh-done');
  return el;
}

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
export const authoritative = el => {
  const c = doc(el, 'city');
  return ['day', 'treasury', 'population'].map(n => c.querySelector(n).textContent).join('|');
};

/** derived values that are not numbers: road-access lists ' x,y ' keys */
const NOT_NUMERIC = ['road-access'];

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
