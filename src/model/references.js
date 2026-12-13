/**
 * Finding out which nodes an expression reads.
 */
import { DependencyNotifyingDomFacade } from '../DependencyNotifyingDomFacade.js';
import { evaluateXPathToNodes, evaluateXPathToString, jsonAxisNodes } from './xpath.js';

/**
 * XML: the expression is evaluated with a DOM facade that notes every node read.
 *
 * @param {(facade: DependencyNotifyingDomFacade) => void} evaluate runs the expression with the facade
 * @returns {Node[]}
 */
export function xmlReferences(evaluate) {
  const touched = new Set();
  const listed = new Set();
  try {
    evaluate(
      new DependencyNotifyingDomFacade(node => touched.add(node), {
        touchEmpty: true,
        onChildrenRead: node => listed.add(node),
      }),
    );
  } catch (_e) {
    // what was read until the expression failed still counts; the failure is reported when computed
  }
  const references = Array.from(touched);
  // the nodes whose children were listed: adding or removing one changes the result
  references.listed = Array.from(listed);
  return references;
}

const STEP = String.raw`\?\s*(?:\*|\d+|[a-zA-Z_][\w-]*)`;
const PREDICATE = String.raw`\[[^\[\]]*\]`;
/** a chain of lookups, possibly after `instance()`, with predicates between its steps */
const CHAIN = new RegExp(
  String.raw`(?:instance\s*\([^)]*\)\s*)?${STEP}(?:\s*(?:${STEP}|${PREDICATE}))*`,
  'g',
);

const withoutPredicates = chain =>
  chain.replace(new RegExp(PREDICATE, 'g'), '').replace(/\s+/g, '');

/**
 * The lookups (`instance('data')?a?b`, `?title`) written in an expression. A relative lookup in a
 * predicate is returned as applying to what is filtered: `?items?*[?done]` reads `?items?*?done`.
 *
 * @param {string} expr
 * @returns {string[]}
 */
export function jsonLookups(expr) {
  const tokens = new Set();
  (String(expr ?? '').match(CHAIN) ?? []).forEach(chain => {
    tokens.add(withoutPredicates(chain));
    Array.from(chain.matchAll(new RegExp(PREDICATE, 'g'))).forEach(predicate => {
      const filtered = withoutPredicates(chain.slice(0, predicate.index));
      jsonLookups(predicate[0].slice(1, -1)).forEach(inner => {
        tokens.add(inner.startsWith('?') ? `${filtered}${inner}` : inner);
      });
    });
  });
  return Array.from(tokens);
}

/** whether an expression reads its context item, as `.` or implicitly */
function readsContextItem(expr) {
  const source = String(expr)
    .replace(/'[^']*'|"[^"]*"/g, '""')
    .replace(/\d*\.\d+|\d+\./g, '0');
  return /(?:^|[^\w.])\.(?![\w.])|\b(?:string|number|string-length|normalize-space)\(\s*\)/.test(
    source,
  );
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

/** stands for the result of an expression which cannot be evaluated */
const FAILED = '\u0000failed';

/**
 * The nodes an expression of a bind reads, evaluated against a single context node.
 *
 * @param {'xml'|'json'} bindType
 * @param {string} expr
 * @param {*} node the context node
 * @param {*} scope what the expression is evaluated against, see ./evaluation-context.js
 * @returns {*[] & {incomplete?: boolean}} `incomplete` if the expression failed
 */
export function expressionReferences(bindType, expr, node, scope) {
  if (!expr) return [];
  if (bindType === 'json') {
    const read = new Set(jsonReferences(expr, lookup => evaluateXPathToNodes(lookup, node, scope)));
    // plain paths like `../name` are resolved on the lenses as well
    (jsonAxisNodes(expr, node) ?? []).forEach(lens => read.add(lens));
    if (readsContextItem(expr)) read.add(node);
    return Array.from(read);
  }
  // Only the nodes read are of interest. A failing expression is reported when it is computed:
  // here the values it needs may not have been calculated yet.
  let failed = false;
  const references = xmlReferences(facade => {
    failed = evaluateXPathToString(expr, node, scope, facade, FAILED, { silent: true }) === FAILED;
  });
  // what a failing expression reads after the point of failure is not known yet
  if (failed) references.incomplete = true;
  return references;
}
