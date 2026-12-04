/**
 * Finding out which nodes an expression reads.
 */
import { DependencyNotifyingDomFacade } from '../DependencyNotifyingDomFacade.js';

/**
 * XML: the expression is evaluated with a DOM facade that notes every node read.
 *
 * @param {(facade: DependencyNotifyingDomFacade) => void} evaluate runs the expression with the facade
 * @returns {Node[]}
 */
export function xmlReferences(evaluate) {
  const touched = new Set();
  try {
    evaluate(new DependencyNotifyingDomFacade(node => touched.add(node)));
  } catch (_e) {
    // what was read until the expression failed still counts; the failure is reported when computed
  }
  return Array.from(touched);
}

/**
 * The lookups (`instance('data')?a?b`, `?title`) written in an expression.
 *
 * @param {string} expr
 * @returns {string[]}
 */
export function jsonLookups(expr) {
  const source = String(expr ?? '');
  const tokens = new Set();

  const absolute = source.match(/instance\s*\([^)]*\)\s*(?:\?\s*\*|\?\s*[a-zA-Z_][\w-]*)+/g) ?? [];
  absolute.forEach(token => tokens.add(token.replace(/\s+/g, '')));

  // relative lookups like ?title or ?query (not ?*)
  (source.match(/\?[a-zA-Z_][\w-]*/g) ?? []).forEach(token => tokens.add(token));

  return Array.from(tokens);
}

/**
 * JSON: lenses bypass the DOM facade, so the lookups of the expression are resolved one by one.
 *
 * @param {string} expr
 * @param {(lookup: string) => *[]} resolve the nodes a single lookup selects
 * @returns {*[]}
 */
export function jsonReferences(expr, resolve) {
  const touched = new Set();
  jsonLookups(expr).forEach(lookup => {
    try {
      resolve(lookup).forEach(node => touched.add(node));
    } catch (_e) {
      // collecting dependencies must never break the initialization of a bind
    }
  });
  return Array.from(touched);
}
