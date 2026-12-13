/**
 * XPath evaluation for models: XML via FontoXPath, JSON via lens nodes.
 *
 * Everything an expression needs from its surroundings - instances, variables, namespaces, repeat
 * indexes, where errors go - comes from an evaluation context (see ./evaluation-context.js). The
 * `scope` the exported functions take is such a context, or, on a page, whatever the page adapter
 * (../xpath-evaluation.js) makes one of.
 */
import {
  evaluateXPath as engineEvaluateXPath,
  evaluateXPathToBoolean as engineEvaluateXPathToBoolean,
  evaluateXPathToFirstNode as engineEvaluateXPathToFirstNode,
  evaluateXPathToNodes as engineEvaluateXPathToNodes,
  evaluateXPathToNumber as engineEvaluateXPathToNumber,
  evaluateXPathToString as engineEvaluateXPathToString,
  evaluateXPathToStrings as engineEvaluateXPathToStrings,
  registerCustomXPathFunction,
  registerXQueryModule,
  Language,
} from 'fontoxpath';

import { contextOf } from './evaluation-context.js';
import { ATTRIBUTE_NODE, DOCUMENT_NODE, ELEMENT_NODE } from './node-types.js';
import { formatNumber } from '../functions/format-number.js';

export const XFORMS_NAMESPACE_URI = 'http://www.w3.org/2002/xforms';

/**
 * The engine takes a context item of `0`, `''` or `false` for no context item at all, but those are
 * values of JSON instances like any other. Such an item is passed as a variable instead.
 */
function keepingFalsyContext(evaluate) {
  const wrapped = (expr, item, domFacade, variables, ...rest) => {
    if (item !== 0 && item !== '' && item !== false) {
      return evaluate(expr, item, domFacade, variables, ...rest);
    }
    return evaluate(
      `$fore-context-item ! (${expr}\n)`,
      null,
      domFacade,
      { ...variables, 'fore-context-item': item },
      ...rest,
    );
  };
  return Object.assign(wrapped, { ALL_RESULTS_TYPE: evaluate.ALL_RESULTS_TYPE });
}

const fxEvaluateXPath = keepingFalsyContext(engineEvaluateXPath);
const fxEvaluateXPathToBoolean = keepingFalsyContext(engineEvaluateXPathToBoolean);
const fxEvaluateXPathToFirstNode = keepingFalsyContext(engineEvaluateXPathToFirstNode);
const fxEvaluateXPathToNodes = keepingFalsyContext(engineEvaluateXPathToNodes);
const fxEvaluateXPathToNumber = keepingFalsyContext(engineEvaluateXPathToNumber);
const fxEvaluateXPathToString = keepingFalsyContext(engineEvaluateXPathToString);
const fxEvaluateXPathToStrings = keepingFalsyContext(engineEvaluateXPathToStrings);

// IMPORTANT: source of truth is instance.type / @type
export function _isJsonInstance(instance) {
  if (!instance) return false;
  const t =
    (typeof instance.getAttribute === 'function' && instance.getAttribute('type')) ||
    instance.type ||
    '';
  return t === 'json';
}

export function _isJsonNode(n) {
  return !!n && typeof n === 'object' && n.__jsonlens__ === true;
}

/**
 * The XPath engine does not know JSON lenses: handed a lens as context item it treats it as a plain JS
 * object and recurses through its parent/child references until the stack overflows. Expressions that
 * are not resolved by the lens-aware lookup code are therefore evaluated against the RAW JS value of the
 * node (string/number/boolean, or map/array which `?key` lookups understand).
 *
 * @param {object} node a JSON lens node
 * @returns {*} the raw value, `null` if there is none
 */
function _rawJsonContext(node) {
  const v = typeof node.getValue === 'function' ? node.getValue() : node.value;
  return v === undefined ? null : v;
}

/**
 * Resolves a plain XPath location path made of simple axis steps against a JSON lens node.
 *
 * The XPath engine cannot navigate lenses (see _rawJsonContext), and node results have to keep their
 * lens identity, so the supported subset is resolved here via the lens API.
 *
 * Supported steps, separated by `/` (a leading `/` starts at the root of the lens tree):
 *  `.`  `..`  `*`  `name`  `self::*`  `parent::*`  `child::*`  `child::name`
 * each optionally followed by one 1-based numeric predicate, eg. `*[2]` or `child::item[1]`.
 * Anything else (functions, comparisons, `//`, other axes, ...) is not supported.
 *
 * @param {string} expr
 * @param {object} lens a JSON lens node
 * @returns {object[]|null} the resulting lens nodes, or null if the expression is outside the subset
 */
function _resolveJsonAxisPath(expr, lens) {
  const s = String(expr ?? '').trim();
  if (!s) return null;

  let nodes = [lens];
  let rest = s;
  if (rest.startsWith('//')) return null;
  if (rest.startsWith('/')) {
    let root = lens;
    while (root.getParent && root.getParent()) root = root.getParent();
    nodes = [root];
    rest = rest.slice(1);
    if (rest === '') return nodes;
  }

  const STEP = /^(\.\.|\.|(?:(?:child|parent|self)::)?(?:\*|[A-Za-z_][\w.-]*))(?:\[(\d+)\])?$/;
  for (const raw of rest.split('/')) {
    const m = STEP.exec(raw.trim());
    if (!m) return null;
    const [, test, position] = m;
    let axis = 'child';
    let name = test;
    if (test === '..') {
      axis = 'parent';
      name = '*';
    } else if (test === '.') {
      axis = 'self';
      name = '*';
    } else if (test.includes('::')) {
      [axis, name] = test.split('::');
    }

    let next = [];
    nodes.forEach(n => {
      let candidates;
      if (axis === 'self') candidates = [n];
      else if (axis === 'parent') candidates = n.getParent && n.getParent() ? [n.getParent()] : [];
      else candidates = n.getChildren ? n.getChildren() : [];
      if (name !== '*') candidates = candidates.filter(c => String(c.getKey()) === name);
      if (position !== undefined) {
        const picked = candidates[Number(position) - 1];
        candidates = picked ? [picked] : [];
      }
      next = next.concat(candidates);
    });
    nodes = Array.from(new Set(next));
  }
  return nodes;
}

/**
 * @returns {object[]|null} the lenses a plain path like `../name` selects, null if the expression is
 *   something else
 */
export function jsonAxisNodes(expr, lens) {
  return _resolveJsonAxisPath(expr, lens);
}

function _unsupportedJsonExpression(expr, context) {
  context.reportError(
    expr,
    `Expression '${expr}' is not supported on JSON nodes (supported: ?key lookups and the steps . .. * name, optionally with a numeric predicate)`,
  );
}

export function _getJsonRootNode(instance) {
  return instance?.nodeset && _isJsonNode(instance.nodeset) ? instance.nodeset : null;
}

/**
 * Avoid calling any instance getters here.
 * Some FxInstance implementations rebuild lenses / trigger evaluation in getters,
 * which can recurse into XPath evaluation and overflow the stack.
 */
export function _getRawJsonRootValue(instance) {
  if (!instance) return null;

  // Canonical backing field in FxInstance
  if (instance._instanceData !== undefined) return instance._instanceData;

  // Alternate field name
  if (instance.jsonData !== undefined) return instance.jsonData;

  // Last fallback: unwrap a JSONNode root
  if (instance.nodeset && instance.nodeset.__jsonlens__ === true) return instance.nodeset.value;

  return null;
}

// ------------------------------------------------------------
// Index('repeat') without XPath evaluation (prevents recursion)
// ------------------------------------------------------------

export function _matchIndexExpr(expr) {
  const s = String(expr ?? '').trim();
  const m = s.match(/^index\s*\(\s*(['"])(.*?)\1\s*\)\s*$/);
  return m ? m[2] : null;
}

// ------------------------------------------------------------
// JSON lookup handling
// ------------------------------------------------------------

function _looksLikeLookupExpr(expr) {
  // a `?` inside a string literal (eg. 'really?') is no lookup operator
  const s = String(expr ?? '')
    .trim()
    .replace(/'[^']*'|"[^"]*"/g, '""');
  return s.includes('?');
}

/**
 * Split "…?*[(predicate)]" => { base: "…?*", predicate: "(predicate)" }
 * Works for:
 *   instance('data')?movies?*[true()]
 *   ?movies?*[instance('data')?ui?query = 'Ma']
 */
function _splitStarPredicate(expr) {
  const s = String(expr ?? '').trim();
  const m = s.match(/^(.*\?\*)\s*\[\s*([\s\S]+?)\s*\]\s*$/);
  if (!m) return null;
  return { base: m[1].trim(), predicate: m[2].trim() };
}

/**
 * Determine whether expression is a "simple navigation" lens path that can be resolved
 * by JSONNode.get chain:
 * - no "*[predicate]" (handled separately)
 * - no operators
 * - no function calls beyond instance()/index()
 * - predicates allowed ONLY in form "prop[NUMBER]" or "prop[index('repeat')]"
 */
function _isSimpleLookupExpr(expr) {
  const s = String(expr ?? '').trim();

  // star predicate is not simple (handled by _splitStarPredicate path)
  if (/\?\*\s*\[/.test(s)) return false;

  // operators => not simple
  if (/[=<>!]=|[=<>]/.test(s)) return false;

  // arithmetic and other whitespace separated operators (`?a + 1`, `?a and ?b`, `?a || 'x'`)
  if (
    /\s[-+*|]|[+|]|\s(?:div|idiv|mod|and|or|to|union|except|intersect)\s/.test(
      s.replace(/'[^']*'|"[^"]*"/g, '""'),
    )
  ) {
    return false;
  }

  // function calls other than instance()/index() => not simple
  const parens = s.match(/[a-zA-Z_][\w.-]*\s*\(/g) || [];
  const otherCalls = parens.filter(m => !/^instance\s*\(/.test(m) && !/^index\s*\(/.test(m));
  if (otherCalls.length) return false;

  // bracket predicates allowed only as array access
  if (/\[[\s\S]*\]/.test(s)) {
    const steps = s.split('?').filter(Boolean);
    for (const step of steps) {
      const bm = step.match(/^(.*?)\[(.+)\]$/);
      if (!bm) continue;
      const inside = bm[2].trim();
      if (/^\d+$/.test(inside)) continue;
      if (_matchIndexExpr(inside)) continue;
      return false;
    }
  }

  return true;
}

function _parseSimpleLookupPath(expr) {
  const s = String(expr ?? '').trim();

  let instanceId = null;
  let rest = s;

  const instExplicit = s.match(/^instance\s*\(\s*(['"])(.*?)\1\s*\)\s*(\?.*)$/);
  if (instExplicit) {
    instanceId = instExplicit[2];
    rest = instExplicit[3];
  } else {
    const instDefault = s.match(/^instance\s*\(\s*\)\s*(\?.*)$/);
    if (instDefault) {
      instanceId = 'default';
      rest = instDefault[1];
    } else if (s.startsWith('.?')) rest = s.slice(1);
    else if (!s.startsWith('?')) return null;
  }

  const steps = rest
    .split('?')
    .filter(Boolean)
    .map(part => part.trim())
    .filter(Boolean);

  return { instanceId, steps, hasExplicitInstance: !!instExplicit };
}

function _getInstanceIdForLookupExpr(expr0, context) {
  const parsed = _parseSimpleLookupPath(expr0);
  if (parsed && parsed.instanceId) return parsed.instanceId;
  return context.instanceIdOf(expr0);
}

function _isRelativeJsonLookup(expr0, contextNode) {
  const s = String(expr0 ?? '').trim();
  // relative lookup: starts with ? or .?
  if (!(s.startsWith('?') || s.startsWith('.?'))) return false;
  return _isJsonNode(contextNode);
}

/** @returns {number|null} what `index('repeatId')` stands for, null for any other expression */
function _resolveIndexExpr(expr, context) {
  const repeatId = _matchIndexExpr(expr);
  return repeatId ? context.repeatIndex(repeatId) : null;
}

function _resolveBracketIndex1(idxExpr, context) {
  const t = String(idxExpr ?? '').trim();
  if (/^\d+$/.test(t)) return Number(t);

  // index('movies')
  const rid = _matchIndexExpr(t);
  if (rid) return context.repeatIndex(rid) ?? 1;

  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function _resolveSimpleLookupToJsonNode(expr, contextNode, context) {
  const parsed = _parseSimpleLookupPath(expr);
  if (!parsed) return null;

  const trimmed = String(expr ?? '').trim();
  const isExplicitInstance = trimmed.startsWith('instance(');

  // IMPORTANT: always return a NEW array for children (copy),
  // otherwise fx-repeat may keep a cached reference and miss inserts/deletes.
  const getChildren = n => {
    if (!n) return [];
    const kids =
      typeof n.getChildren === 'function'
        ? n.getChildren() || []
        : Array.isArray(n.children)
          ? n.children
          : [];
    return Array.from(kids);
  };

  let node = null;

  if (parsed.instanceId) {
    const instance = context.instance(parsed.instanceId);
    if (!_isJsonInstance(instance)) return null;
    node = _getJsonRootNode(instance);
    if (!node) return null;
  } else if (!isExplicitInstance && _isJsonNode(contextNode)) {
    node = contextNode;
  } else {
    const fallbackId = context.instanceIdOf(expr) || 'default';
    const instance = context.instance(fallbackId);
    if (!_isJsonInstance(instance)) return null;
    node = _getJsonRootNode(instance);
    if (!node) return null;
  }

  // one step from one node, null if there is nothing there
  const applyStep = (from, step) => {
    if (/^\d+$/.test(step)) return from.get?.(Number(step) - 1) || null;

    const bm = step.match(/^(.*?)\[(.+)\]$/);
    if (!bm) return from.get?.(step) || null;

    const prop = bm[1].trim();
    const container = prop ? from.get?.(prop) : from;
    if (!container || !Array.isArray(container.value)) return null;
    const idx1 = _resolveBracketIndex1(bm[2].trim(), context);
    if (!Number.isFinite(idx1) || idx1 < 1) return null;
    return container.get?.(idx1 - 1) || null;
  };

  let nodes = [node];
  // after a `*` the following steps apply to each of the members it selected
  let isList = false;
  for (const step of parsed.steps.map(String)) {
    if (step === '*') {
      nodes = nodes.flatMap(getChildren);
      isList = true;
    } else {
      nodes = nodes.map(from => applyStep(from, step)).filter(Boolean);
    }
  }

  // an array stands for its members
  const expand = n => (Array.isArray(n.value) ? getChildren(n) : [n]);
  if (isList) return parsed.steps.at(-1) === '*' ? nodes : nodes.flatMap(expand);

  if (!nodes.length) return null;
  return Array.isArray(nodes[0].value) ? getChildren(nodes[0]) : nodes[0];
}

export const globallyDeclaredFunctionLocalNames = [];

function functionNameResolver({ prefix, localName }, _arity) {
  switch (localName) {
    case 'context':
    case 'base64encode':
    case 'boolean-from-string':
    case 'current':
    case 'depends':
    case 'event':
    case 'fore-attr':
    case 'index':
    case 'instance':
    case 'json2xml':
    case 'xml2Json':
    case 'log':
    case 'parse':
    case 'local-date':
    case 'local-dateTime':
    case 'logtree':
    case 'uri':
    case 'uri-fragment':
    case 'uri-host':
    case 'uri-param':
    case 'uri-path':
    case 'uri-relpath':
    case 'uri-port':
    case 'uri-query':
    case 'uri-scheme':
    case 'uri-scheme-specific-part':
      return { namespaceURI: XFORMS_NAMESPACE_URI, localName };
    default:
      if (prefix === '' && globallyDeclaredFunctionLocalNames.includes(localName)) {
        return { namespaceURI: 'http://www.w3.org/2005/xquery-local-functions', localName };
      }
      if (prefix === 'fn' || prefix === '') {
        return { namespaceURI: 'http://www.w3.org/2005/xpath-functions', localName };
      }
      if (prefix === 'local') {
        return { namespaceURI: 'http://www.w3.org/2005/xquery-local-functions', localName };
      }
      return null;
  }
}

// ------------------------------------------------------------
// JSON star-predicate filtering using FontoXPath per item
// ------------------------------------------------------------

function _jsonAtomicFromResolved(resolved) {
  if (resolved === null || resolved === undefined) return '';

  // Arrays: join atomic values with spaces (XPath-ish).
  if (Array.isArray(resolved)) {
    return resolved
      .map(r => _jsonAtomicFromResolved(r))
      .filter(s => s !== null && s !== undefined && s !== '')
      .join(' ');
  }

  // JSONNode: prefer getValue() if present.
  if (_isJsonNode(resolved)) {
    const v = typeof resolved.getValue === 'function' ? resolved.getValue() : resolved.value;

    if (v === null || v === undefined) return '';

    const t = typeof v;
    if (t === 'string') return v;
    if (t === 'number' || t === 'boolean' || t === 'bigint') return String(v);

    try {
      return JSON.stringify(v);
    } catch (_e) {
      return '';
    }
  }

  // Primitives
  const t = typeof resolved;
  if (t === 'string') return resolved;
  if (t === 'number' || t === 'boolean' || t === 'bigint') return String(resolved);

  // Other objects
  try {
    return JSON.stringify(resolved);
  } catch (_e) {
    return String(resolved);
  }
}

/**
 * Like `_jsonAtomicFromResolved`, but numbers and booleans keep their type: as strings, comparing them
 * with a number would be a type error and comparing two of them would be lexicographic.
 */
function _jsonTypedFromResolved(resolved) {
  const value = _isJsonNode(resolved) ? resolved.value : resolved;
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return _jsonAtomicFromResolved(resolved);
}

function _materializeInstanceLookupsInPredicate(predicateExpr, currentJsonNode, context) {
  const src = String(predicateExpr ?? '');
  let out = '';
  const extraVars = {};
  let varCount = 0;

  let inSingle = false;
  let inDouble = false;

  const isBoundary = ch =>
    ch === undefined ||
    ch === null ||
    /\s/.test(ch) ||
    ch === ',' ||
    ch === ')' ||
    ch === ']' ||
    ch === '+' ||
    ch === '-' ||
    ch === '*' ||
    ch === '=' ||
    ch === '>' ||
    ch === '<' ||
    ch === '!' ||
    ch === '|' ||
    ch === '&';

  function readLookupTail(start) {
    let k = start;

    if (src[k] === '.') {
      if (src[k + 1] !== '?') return null;
      k += 1;
    }
    if (src[k] !== '?') return null;

    let bracketDepth = 0;
    let inS = false;
    let inD = false;

    while (k < src.length) {
      const ch = src[k];

      if (ch === "'" && !inD) {
        inS = !inS;
        k += 1;
        continue;
      }
      if (ch === '"' && !inS) {
        inD = !inD;
        k += 1;
        continue;
      }
      if (inS || inD) {
        k += 1;
        continue;
      }

      if (ch === '[') bracketDepth += 1;
      else if (ch === ']') {
        if (bracketDepth > 0) bracketDepth -= 1;
        else break;
      }

      if (bracketDepth === 0 && k !== start && isBoundary(ch)) break;
      k += 1;
    }

    return { raw: src.slice(start, k), end: k };
  }

  function readInstanceLensAt(start) {
    if (!src.slice(start).match(/^instance\s*\(/)) return null;

    let j = start;
    let inS = false;
    let inD = false;
    let depth = 0;

    while (j < src.length) {
      const ch = src[j];

      if (ch === "'" && !inD) {
        inS = !inS;
        j += 1;
        continue;
      }
      if (ch === '"' && !inS) {
        inD = !inD;
        j += 1;
        continue;
      }
      if (inS || inD) {
        j += 1;
        continue;
      }

      if (ch === '(') depth += 1;
      else if (ch === ')') {
        depth -= 1;
        if (depth === 0) break;
      }
      j += 1;
    }

    if (j >= src.length) return null;

    let k = j + 1;
    while (k < src.length && /\s/.test(src[k])) k += 1;
    const tail = readLookupTail(k);
    if (!tail) return null;

    return { raw: src.slice(start, tail.end), end: tail.end };
  }

  function readVariableLensAt(start) {
    if (src[start] !== '$') return null;

    let j = start + 1;
    if (!/[A-Za-z_]/.test(src[j] || '')) return null;
    j += 1;
    while (j < src.length && /[\w.-]/.test(src[j])) j += 1;

    let k = j;
    while (k < src.length && /\s/.test(src[k])) k += 1;

    const tail = readLookupTail(k);
    if (!tail) {
      return { raw: src.slice(start, j), end: j, name: src.slice(start + 1, j), tail: '' };
    }

    return {
      raw: src.slice(start, tail.end),
      end: tail.end,
      name: src.slice(start + 1, j),
      tail: src.slice(k, tail.end),
    };
  }

  function resolveVariableLens(rawVarExpr) {
    const items = _evaluateVariableExpr(rawVarExpr, context);
    return _jsonTypedFromResolved(items.length === 1 ? items[0] : items);
  }

  function resolveRelativeLookup(rawLookupExpr) {
    const resolved = _resolveSimpleLookupToJsonNode(rawLookupExpr, currentJsonNode, context);
    return _jsonTypedFromResolved(resolved);
  }

  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];

    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      out += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      out += ch;
      continue;
    }

    if (!inSingle && !inDouble) {
      // 1) instance('x')?foo?bar
      const instLens = readInstanceLensAt(i);
      if (instLens && _looksLikeLookupExpr(instLens.raw) && _isSimpleLookupExpr(instLens.raw)) {
        const vname = `__fxp${varCount++}`;
        const resolved = _resolveSimpleLookupToJsonNode(instLens.raw, currentJsonNode, context);
        extraVars[vname] = _jsonTypedFromResolved(resolved);
        out += `$${vname}`;
        i = instLens.end - 1;
        continue;
      }

      // 2) $default?ui?query (or plain $var)
      const varLens = readVariableLensAt(i);
      if (varLens) {
        const vname = `__fxp${varCount++}`;
        extraVars[vname] = resolveVariableLens(varLens.raw);
        out += `$${vname}`;
        i = varLens.end - 1;
        continue;
      }

      // 3) relative lookup like ?title / .?title
      const relLens = readLookupTail(i);
      if (relLens && _looksLikeLookupExpr(relLens.raw) && _isSimpleLookupExpr(relLens.raw)) {
        const vname = `__fxp${varCount++}`;
        extraVars[vname] = resolveRelativeLookup(relLens.raw);
        out += `$${vname}`;
        i = relLens.end - 1;
        continue;
      }
    }

    out += ch;
  }

  return { expr: out.trim(), extraVars };
}

function _filterJsonNodesByPredicate(nodes, predicateExpr, context, variables = {}) {
  const pred = String(predicateExpr ?? '').trim();

  if (pred === 'true()' || pred === 'true') return (nodes || []).filter(_isJsonNode);
  if (pred === 'false()' || pred === 'false') return [];

  // Keep the existing special fast-paths (they’re fine as an optimization)
  const containsDot = pred.match(/^contains\s*\(\s*\.\s*,\s*([\s\S]+)\s*\)\s*$/);
  if (containsDot) {
    const rhs = containsDot[1].trim();
    const toPlain = v => {
      if (v == null) return v;
      if (_isJsonNode(v)) return toPlain(v.value);
      if (Array.isArray(v)) return v.map(toPlain);
      if (v instanceof Map) {
        const o = Object.create(null);
        for (const [k, vv] of v.entries()) o[String(k)] = toPlain(vv);
        return o;
      }
      if (typeof v === 'object' && !v.nodeType) {
        const o = Object.create(null);
        for (const [k, vv] of Object.entries(v)) o[k] = toPlain(vv);
        return o;
      }
      return v;
    };

    const toStringSafe = v => {
      const vv = toPlain(v);
      if (vv === null || vv === undefined) return '';
      if (typeof vv === 'string' || typeof vv === 'number' || typeof vv === 'boolean')
        return String(vv);
      try {
        return JSON.stringify(vv);
      } catch (_e) {
        return String(vv);
      }
    };

    const resolveExprToString = (rawExpr, itemNode) => {
      const expr = String(rawExpr ?? '').trim();

      const quoted = expr.match(/^(['"])([\s\S]*)\1$/);
      if (quoted) return String(quoted[2] ?? '');

      if (expr.startsWith('$')) {
        const items = _evaluateVariableExpr(expr, context, variables);
        return toStringSafe(_jsonAtomicFromResolved(items));
      }

      if (expr === '.') {
        const v = typeof itemNode.getValue === 'function' ? itemNode.getValue() : itemNode.value;
        return toStringSafe(v);
      }

      if (_looksLikeLookupExpr(expr)) {
        const resolved = _resolveSimpleLookupToJsonNode(expr, itemNode, context);
        return toStringSafe(_jsonAtomicFromResolved(resolved));
      }

      return expr;
    };

    return (nodes || []).filter(n => {
      if (!_isJsonNode(n)) return false;
      const needle = resolveExprToString(rhs, n);
      if (needle === '') return true;

      const raw = typeof n.getValue === 'function' ? n.getValue() : n.value;
      const haystack = toStringSafe(raw);
      return String(haystack || '').includes(String(needle));
    });
  }

  // --- GENERAL CASE (the important fix) ---
  const inScope = context.variables();

  const out = [];
  for (const n of nodes || []) {
    if (!_isJsonNode(n)) continue;

    try {
      const { expr: predExpr, extraVars } = _materializeInstanceLookupsInPredicate(
        pred,
        n,
        context,
      );
      const mergedVars = { ...inScope, ...variables, ...extraVars };

      // Evaluate the predicate in the RAW context, like the instance() variant.
      const rawContext = typeof n.getValue === 'function' ? n.getValue() : n.value;

      const ok = fxEvaluateXPathToBoolean(predExpr, rawContext, null, mergedVars, {
        currentContext: { context, formElement: context.element, jsonMode: 'raw' },
        moduleImports: { xf: XFORMS_NAMESPACE_URI },
        functionNameResolver,
        namespaceResolver: null,
        language: Language.XPATH_3_1_LANGUAGE,
        xmlSerializer: context.xmlSerializer,
      });

      if (ok) out.push(n);
    } catch (e) {
      // IMPORTANT: don't swallow silently — but keep it non-fatal.
      // This will immediately show you if variable resolution or predicate rewriting is still wrong.
      console.warn('[Fore] JSON predicate failed:', pred, '=>', e);
    }
  }

  return out;
}

// ------------------------------------------------------------

// Exported evaluation helpers
// ------------------------------------------------------------

/**
 * The JSON lens nodes `$name` stands for, so that a lookup on it stays bound to the instance data.
 *
 * @returns {Array|null} null if the variable does not (only) hold lens nodes
 */
function _getVariableLensNodes(name, context, variables) {
  const source = context.variableSource(name, variables);
  if (source.isInstance) {
    const instance = context.instance(name);
    const root = _isJsonInstance(instance) ? _getJsonRootNode(instance) : null;
    return root ? [root] : null;
  }

  const { value } = source;
  const items = Array.isArray(value) ? value : [value];
  return items.length && items.every(_isJsonNode) ? items : null;
}

/**
 * Lookups that start at a variable, eg. `$default?ui?query` or `$person?name`.
 *
 * If the variable stands for JSON instance data, plain navigation is resolved on the lens nodes.
 * Everything else - XPath maps and arrays, computed values, operators and functions - is left to
 * FontoXPath.
 *
 * @returns {null|{nodes: Array}|{native: true}} null if `expr` is neither a variable holding lens
 * nodes nor a lookup on a variable
 */
function _resolveVariableLookup(expr, context, variables = {}) {
  const match = expr.match(/^\$([A-Za-z_][\w.-]*)([\s\S]*)$/);
  if (!match) return null;

  const [, name, rest] = match;
  const lookup = rest.trim();
  if (!lookup) {
    // the variable itself, eg. to repeat over it
    const nodes = _getVariableLensNodes(name, context, variables);
    return nodes ? { nodes } : null;
  }
  if (!_looksLikeLookupExpr(expr)) return null;
  if (!/^\.?\?/.test(lookup)) return { native: true };

  const predicate = _splitStarPredicate(lookup);
  const path = predicate ? predicate.base : lookup;
  if (!_isSimpleLookupExpr(path)) return { native: true };

  const bases = _getVariableLensNodes(name, context, variables);
  if (!bases) return { native: true };

  const resolved = bases.flatMap(base => _resolveSimpleLookupToJsonNode(path, base, context) ?? []);
  return {
    nodes: predicate
      ? _filterJsonNodesByPredicate(resolved, predicate.predicate, context, variables)
      : resolved,
  };
}

/**
 * Evaluates an expression starting with a variable, eg. `$person?name`.
 *
 * @returns {Array} JSON lens nodes or the items FontoXPath returns
 */
function _evaluateVariableExpr(expr, context, variables = {}) {
  const lookup = _resolveVariableLookup(expr, context, variables);
  if (lookup?.nodes) return lookup.nodes;
  return fxEvaluateXPath(
    expr,
    null,
    null,
    { ...context.variables(), ...variables },
    fxEvaluateXPath.ALL_RESULTS_TYPE,
    {
      currentContext: { context, formElement: context.element, jsonMode: 'raw' },
      moduleImports: { xf: XFORMS_NAMESPACE_URI },
      functionNameResolver,
      namespaceResolver: null,
      language: Language.XPATH_3_1_LANGUAGE,
      xmlSerializer: context.xmlSerializer,
    },
  );
}

export function evaluateXPath(
  xpath,
  contextNode,
  scope,
  variables = {},
  options = {},
  domFacade = null,
) {
  const context = contextOf(scope);
  // `onError` is ours, the engine gets the rest
  const { onError, debug = context.xpathDebug ?? false, ...engineOptions } = options;
  const expr0 = String(xpath ?? '').trim();

  try {
    const idx = _resolveIndexExpr(expr0, context);
    if (idx !== null) return [idx];

    if (_isJsonNode(contextNode) && expr0 === '.') {
      return [contextNode];
    }

    const variableLookup = _resolveVariableLookup(expr0, context, variables);
    if (variableLookup?.nodes) return variableLookup.nodes;

    if (!variableLookup && _isJsonNode(contextNode) && !_looksLikeLookupExpr(expr0)) {
      const axisNodes = _resolveJsonAxisPath(expr0, contextNode);
      if (axisNodes !== null) return axisNodes;
      const variablesInScope = context.variables();
      return fxEvaluateXPath(
        expr0,
        _rawJsonContext(contextNode),
        domFacade,
        { ...variablesInScope, ...variables },
        fxEvaluateXPath.ALL_RESULTS_TYPE,
        {
          debug,
          currentContext: { context, formElement: context.element, variables, jsonMode: 'raw' },
          moduleImports: { xf: XFORMS_NAMESPACE_URI },
          functionNameResolver,
          namespaceResolver: null,
          language: Language.XPATH_3_1_LANGUAGE,
          xmlSerializer: context.xmlSerializer,
          ...engineOptions,
        },
      );
    }

    if (!variableLookup && _looksLikeLookupExpr(expr0)) {
      const relativeJson = _isRelativeJsonLookup(expr0, contextNode);

      const instanceId = relativeJson ? null : _getInstanceIdForLookupExpr(expr0, context);
      const instance = relativeJson ? null : context.instance(instanceId);

      if (!relativeJson && !instance) {
        context.reportError(
          expr0,
          `Instance with id '${instanceId}' not found for expression '${expr0}'`,
        );
      }

      if (relativeJson || _isJsonInstance(instance)) {
        const sp = _splitStarPredicate(expr0);
        if (sp) {
          const baseResolved = _resolveSimpleLookupToJsonNode(sp.base, contextNode, context);
          const baseNodes = Array.isArray(baseResolved)
            ? baseResolved
            : baseResolved
              ? [baseResolved]
              : [];
          return _filterJsonNodesByPredicate(baseNodes, sp.predicate, context, variables);
        }

        if (_isSimpleLookupExpr(expr0)) {
          const resolved = _resolveSimpleLookupToJsonNode(expr0, contextNode, context);
          if (resolved === null) return [];
          if (Array.isArray(resolved)) return resolved;
          return [resolved];
        }

        // Complex expression containing a lookup (eg. `instance('data')?count + 1`): the engine only
        // understands map/array items, so evaluate against the RAW value of the context node.
        return fxEvaluateXPath(
          expr0,
          _rawJsonContext(contextNode),
          domFacade,
          { ...context.variables(), ...variables },
          fxEvaluateXPath.ALL_RESULTS_TYPE,
          {
            debug,
            currentContext: { context, formElement: context.element, variables, jsonMode: 'raw' },
            moduleImports: { xf: XFORMS_NAMESPACE_URI },
            functionNameResolver,
            namespaceResolver: null,
            language: Language.XPATH_3_1_LANGUAGE,
            xmlSerializer: context.xmlSerializer,
            ...engineOptions,
          },
        );
      }
    }

    const namespaceResolver = context.namespaceResolver(expr0, contextNode);
    // a lens that got this far (eg. `?` in a string literal) must not reach the engine as context item
    const evalContext = _isJsonNode(contextNode) ? _rawJsonContext(contextNode) : contextNode;
    const variablesInScope = context.variables();

    return fxEvaluateXPath(
      expr0,
      evalContext,
      domFacade,
      { ...variablesInScope, ...variables },
      fxEvaluateXPath.ALL_RESULTS_TYPE,
      {
        debug,
        currentContext: { context, formElement: context.element, variables },
        moduleImports: { xf: XFORMS_NAMESPACE_URI },
        functionNameResolver,
        namespaceResolver,
        language: Language.XPATH_3_1_LANGUAGE,
        xmlSerializer: context.xmlSerializer,
        ...engineOptions,
      },
    );
  } catch (e) {
    onError?.();
    context.reportError(xpath, `Expression '${xpath}' failed: ${e}`);
    return [];
  }
}

export function evaluateXPathToFirstNode(xpath, contextNode, scope) {
  const context = contextOf(scope);
  const expr0 = String(xpath ?? '').trim();

  try {
    if (_isJsonNode(contextNode) && expr0 === '.') {
      return contextNode;
    }
    const variableLookup = _resolveVariableLookup(expr0, context);
    if (variableLookup?.nodes) return variableLookup.nodes[0] ?? null;

    if (!variableLookup && _isJsonNode(contextNode) && !_looksLikeLookupExpr(expr0)) {
      const resolved = _resolveJsonAxisPath(expr0, contextNode);
      if (resolved === null) {
        _unsupportedJsonExpression(expr0, context);
        return null;
      }
      return resolved[0] || null;
    }

    if (!variableLookup && _looksLikeLookupExpr(expr0)) {
      const relativeJson = _isRelativeJsonLookup(expr0, contextNode);
      const instanceId = relativeJson ? null : _getInstanceIdForLookupExpr(expr0, context);
      const instance = relativeJson ? null : context.instance(instanceId);

      if (relativeJson || _isJsonInstance(instance)) {
        const sp = _splitStarPredicate(expr0);
        if (sp) {
          const baseResolved = _resolveSimpleLookupToJsonNode(sp.base, contextNode, context);
          const baseNodes = Array.isArray(baseResolved)
            ? baseResolved
            : baseResolved
              ? [baseResolved]
              : [];
          const filtered = _filterJsonNodesByPredicate(baseNodes, sp.predicate, context);
          return filtered[0] || null;
        }

        if (_isSimpleLookupExpr(expr0)) {
          const resolved = _resolveSimpleLookupToJsonNode(expr0, contextNode, context);
          if (!resolved) return null;
          if (Array.isArray(resolved)) return resolved[0] || null;
          return resolved;
        }

        return null;
      }
    }

    const namespaceResolver = context.namespaceResolver(expr0, contextNode);
    const variablesInScope = context.variables();

    const evalContext = _isJsonNode(contextNode) ? _rawJsonContext(contextNode) : contextNode;

    return fxEvaluateXPathToFirstNode(expr0, evalContext, null, variablesInScope, {
      currentContext: { context, formElement: context.element },
      functionNameResolver,
      moduleImports: { xf: XFORMS_NAMESPACE_URI },
      namespaceResolver,
      language: Language.XPATH_3_1_LANGUAGE,
      xmlSerializer: context.xmlSerializer,
    });
  } catch (e) {
    context.reportError(xpath, `Expression '${xpath}' failed: ${e}`);
    return null;
  }
}

export function evaluateXPathToNodes(xpath, contextNode, scope) {
  const context = contextOf(scope);
  const expr0 = String(xpath ?? '').trim();

  try {
    if (_isJsonNode(contextNode) && expr0 === '.') {
      return [contextNode];
    }
    const variableLookup = _resolveVariableLookup(expr0, context);
    if (variableLookup?.nodes) return variableLookup.nodes;

    if (!variableLookup && _isJsonNode(contextNode) && !_looksLikeLookupExpr(expr0)) {
      const resolved = _resolveJsonAxisPath(expr0, contextNode);
      if (resolved === null) {
        _unsupportedJsonExpression(expr0, context);
        return [];
      }
      return resolved;
    }

    if (!variableLookup && _looksLikeLookupExpr(expr0)) {
      const relativeJson = _isRelativeJsonLookup(expr0, contextNode);
      const instanceId = relativeJson ? null : _getInstanceIdForLookupExpr(expr0, context);
      const instance = relativeJson ? null : context.instance(instanceId);

      if (relativeJson || _isJsonInstance(instance)) {
        const sp = _splitStarPredicate(expr0);
        if (sp) {
          const baseResolved = _resolveSimpleLookupToJsonNode(sp.base, contextNode, context);
          const baseNodes = Array.isArray(baseResolved)
            ? baseResolved
            : baseResolved
              ? [baseResolved]
              : [];
          return _filterJsonNodesByPredicate(baseNodes, sp.predicate, context);
        }

        if (_isSimpleLookupExpr(expr0)) {
          const resolved = _resolveSimpleLookupToJsonNode(expr0, contextNode, context);
          if (!resolved) return [];
          if (Array.isArray(resolved)) return resolved;
          return [resolved];
        }

        return [];
      }
    }

    const namespaceResolver = context.namespaceResolver(expr0, contextNode);
    const variablesInScope = context.variables();

    const evalContext = _isJsonNode(contextNode) ? _rawJsonContext(contextNode) : contextNode;

    return fxEvaluateXPathToNodes(expr0, evalContext, null, variablesInScope, {
      currentContext: { context, formElement: context.element },
      functionNameResolver,
      moduleImports: { xf: XFORMS_NAMESPACE_URI },
      namespaceResolver,
      language: Language.XPATH_3_1_LANGUAGE,
      xmlSerializer: context.xmlSerializer,
    });
  } catch (e) {
    context.reportError(xpath, `Expression '${xpath}' failed: ${e}`);
    return [];
  }
}

export function evaluateXPathToBoolean(
  xpath,
  contextNode,
  scope,
  { domFacade = null, onError } = {},
) {
  const context = contextOf(scope);
  const expr0 = String(xpath ?? '').trim();

  try {
    const idx = _resolveIndexExpr(expr0, context);
    if (idx !== null) return Boolean(idx);

    if (_isJsonNode(contextNode) && expr0 === '.') {
      return true;
    }

    const variableLookup = _resolveVariableLookup(expr0, context);
    if (variableLookup?.nodes) {
      const [node] = variableLookup.nodes;
      return Boolean(node?.value);
    }

    // ------------------------------------------------------------
    // JSON CONTEXT
    // ------------------------------------------------------------
    if (!variableLookup && _isJsonNode(contextNode)) {
      // 1) Star predicate (repeat filtering style): ?movies?*[ ... ]
      if (_looksLikeLookupExpr(expr0)) {
        const sp = _splitStarPredicate(expr0);
        if (sp) {
          const baseResolved = _resolveSimpleLookupToJsonNode(sp.base, contextNode, context);
          const baseNodes = Array.isArray(baseResolved)
            ? baseResolved
            : baseResolved
              ? [baseResolved]
              : [];
          return _filterJsonNodesByPredicate(baseNodes, sp.predicate, context).length > 0;
        }

        // 2) Simple navigation lookup: ?title, instance('data')?ui?query, etc.
        if (_isSimpleLookupExpr(expr0)) {
          const resolved = _resolveSimpleLookupToJsonNode(expr0, contextNode, context);
          if (!resolved) return false;
          const node = Array.isArray(resolved) ? resolved[0] : resolved;
          return Boolean(_isJsonNode(node) ? node.value : node);
        }

        // 3) ✅ Complex expressions containing lookup operator, e.g.
        //    contains(?title, instance('data')?ui?query)
        //
        // Important: XPath 3.1 lookup operator works on map(*) / array(*) items.
        // A JSON lens node is not a map(*) to the XPath engine.
        // So evaluate against the RAW JS value of the current JSON node.
        // Also enable jsonMode:'raw' so instance('data') returns raw JS root without recursion.
        const rawContext =
          typeof contextNode.getValue === 'function' ? contextNode.getValue() : contextNode.value;

        const variablesInScope = context.variables();

        return fxEvaluateXPathToBoolean(expr0, rawContext, null, variablesInScope, {
          currentContext: { context, formElement: context.element, jsonMode: 'raw' },
          functionNameResolver,
          moduleImports: { xf: XFORMS_NAMESPACE_URI },
          namespaceResolver: null,
          language: Language.XPATH_3_1_LANGUAGE,
          xmlSerializer: context.xmlSerializer,
        });
      }

      // 4) Non-lookup XPath in JSON context: axis paths via the lens, everything else against the raw value
      const axisNodes = _resolveJsonAxisPath(expr0, contextNode);
      if (axisNodes !== null) return axisNodes.length > 0;
      const variablesInScope = context.variables();
      return fxEvaluateXPathToBoolean(expr0, _rawJsonContext(contextNode), null, variablesInScope, {
        currentContext: { context, formElement: context.element, jsonMode: 'raw' },
        functionNameResolver,
        moduleImports: { xf: XFORMS_NAMESPACE_URI },
        namespaceResolver: null,
        language: Language.XPATH_3_1_LANGUAGE,
        xmlSerializer: context.xmlSerializer,
      });
    }

    // ------------------------------------------------------------
    // XML / normal evaluation
    // ------------------------------------------------------------
    const namespaceResolver = context.namespaceResolver(expr0, contextNode);
    const variablesInScope = context.variables();

    const evalContext = _isJsonNode(contextNode) ? _rawJsonContext(contextNode) : contextNode;

    return fxEvaluateXPathToBoolean(expr0, evalContext, domFacade, variablesInScope, {
      currentContext: { context, formElement: context.element },
      functionNameResolver,
      moduleImports: { xf: XFORMS_NAMESPACE_URI },
      namespaceResolver,
      language: Language.XPATH_3_1_LANGUAGE,
      xmlSerializer: context.xmlSerializer,
    });
  } catch (e) {
    onError?.();
    context.reportError(xpath, `Expression '${xpath}' failed: ${e}`);
    return false;
  }
}

/**
 * Evaluates an XPath expression to a string. Failures are reported by an 'error' event on the form
 * element.
 *
 * @param {string} xpath
 * @param {Node} contextNode
 * @param {Object} context an evaluation context or whatever the page turns into one
 * @param {object} [domFacade]
 * @param {string} [fallback] returned if the expression cannot be evaluated
 * @returns {string}
 */
export function evaluateXPathToString(
  xpath,
  contextNode,
  scope,
  domFacade = null,
  fallback = '',
  { silent = false } = {},
) {
  const context = contextOf(scope);
  const expr0 = String(xpath ?? '').trim();

  const stringify = v => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (v?.nodeType) {
      if (v.nodeType === ATTRIBUTE_NODE) return String(v.nodeValue ?? '');
      return String(v.textContent ?? '');
    }
    if (_isJsonNode(v)) {
      const vv = v.value;
      if (vv === null || vv === undefined) return '';
      if (typeof vv === 'string' || typeof vv === 'number' || typeof vv === 'boolean')
        return String(vv);
      try {
        return JSON.stringify(vv);
      } catch (_e) {
        return '';
      }
    }
    try {
      return JSON.stringify(v);
    } catch (_e) {
      return '';
    }
  };

  try {
    const idx = _resolveIndexExpr(expr0, context);
    if (idx !== null) return String(idx);

    if (_isJsonNode(contextNode) && expr0 === '.') {
      return stringify(contextNode);
    }

    const variableLookup = _resolveVariableLookup(expr0, context);
    if (variableLookup?.nodes) return stringify(variableLookup.nodes[0]);

    // JSON context, non-lookup => evaluate via JSON facade
    if (!variableLookup && _isJsonNode(contextNode) && !_looksLikeLookupExpr(expr0)) {
      const axisNodes = _resolveJsonAxisPath(expr0, contextNode);
      if (axisNodes !== null) return axisNodes.length ? stringify(axisNodes[0]) : '';
      const variablesInScope = context.variables();
      const res = fxEvaluateXPathToString(
        expr0,
        _rawJsonContext(contextNode),
        domFacade,
        variablesInScope,
        {
          currentContext: { context, formElement: context.element, jsonMode: 'raw' },
          functionNameResolver,
          moduleImports: { xf: XFORMS_NAMESPACE_URI },
          namespaceResolver: null,
          language: Language.XPATH_3_1_LANGUAGE,
          xmlSerializer: context.xmlSerializer,
        },
      );
      return stringify(res);
    }

    // ✅ Lookup expressions (JSON lens / XQuery map lookups)
    if (!variableLookup && _looksLikeLookupExpr(expr0)) {
      const relativeJson = _isRelativeJsonLookup(expr0, contextNode);
      const instanceId = relativeJson ? null : _getInstanceIdForLookupExpr(expr0, context);
      const instance = relativeJson ? null : context.instance(instanceId);

      if (relativeJson || _isJsonInstance(instance)) {
        if (_isSimpleLookupExpr(expr0)) {
          const resolved = _resolveSimpleLookupToJsonNode(expr0, contextNode, context);
          if (!resolved) return '';
          const node = Array.isArray(resolved) ? resolved[0] : resolved;
          return stringify(node);
        }
        // Complex expression containing a lookup: evaluate against the RAW value of the context node.
        return stringify(
          fxEvaluateXPathToString(
            expr0,
            _rawJsonContext(contextNode),
            domFacade,
            context.variables(),
            {
              currentContext: { context, formElement: context.element, jsonMode: 'raw' },
              functionNameResolver,
              moduleImports: { xf: XFORMS_NAMESPACE_URI },
              namespaceResolver: null,
              language: Language.XPATH_3_1_LANGUAGE,
              xmlSerializer: context.xmlSerializer,
            },
          ),
        );
      }
    }

    // Normal XPath path
    const namespaceResolver = context.namespaceResolver(expr0, contextNode);
    // a lens that got this far (eg. `?` in a string literal) must not reach the engine as context item
    const evalContext = _isJsonNode(contextNode) ? _rawJsonContext(contextNode) : contextNode;
    const variablesInScope = context.variables();

    const res = fxEvaluateXPathToString(expr0, evalContext, domFacade, variablesInScope, {
      currentContext: { context, formElement: context.element },
      functionNameResolver,
      moduleImports: { xf: XFORMS_NAMESPACE_URI },
      namespaceResolver,
      language: Language.XPATH_3_1_LANGUAGE,
      xmlSerializer: context.xmlSerializer,
    });

    return stringify(res);
  } catch (e) {
    if (silent) return fallback;
    context.reportError(xpath, `Expression '${xpath}' failed: ${e}`);
    return fallback;
  }
}

export function evaluateXPathToStrings(xpath, contextNode, scope, domFacade = null) {
  const context = contextOf(scope);
  const expr0 = String(xpath ?? '').trim();

  const stringify = v => {
    if (v === null || v === undefined) return '';
    if (
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'boolean' ||
      typeof v === 'bigint'
    )
      return String(v);
    if (v?.nodeType) {
      if (v.nodeType === ATTRIBUTE_NODE) return String(v.nodeValue ?? '');
      return String(v.textContent ?? '');
    }
    if (_isJsonNode(v)) return stringify(v.value);
    try {
      return JSON.stringify(v);
    } catch (_e) {
      return '';
    }
  };

  try {
    const idx = _resolveIndexExpr(expr0, context);
    if (idx !== null) return [String(idx)];

    if (_isJsonNode(contextNode) && expr0 === '.') {
      return [stringify(contextNode)];
    }

    const variableLookup = _resolveVariableLookup(expr0, context);
    if (variableLookup?.nodes) return variableLookup.nodes.map(stringify);

    if (!variableLookup && _isJsonNode(contextNode) && !_looksLikeLookupExpr(expr0)) {
      const axisNodes = _resolveJsonAxisPath(expr0, contextNode);
      if (axisNodes !== null) return axisNodes.map(stringify);
      const res = fxEvaluateXPathToStrings(
        expr0,
        _rawJsonContext(contextNode),
        domFacade,
        context.variables(),
        {
          currentContext: { context, formElement: context.element, jsonMode: 'raw' },
          functionNameResolver,
          moduleImports: { xf: XFORMS_NAMESPACE_URI },
          namespaceResolver: null,
          language: Language.XPATH_3_1_LANGUAGE,
          xmlSerializer: context.xmlSerializer,
        },
      );
      return Array.isArray(res) ? res.map(stringify) : [stringify(res)];
    }

    if (!variableLookup && _looksLikeLookupExpr(expr0)) {
      const relativeJson = _isRelativeJsonLookup(expr0, contextNode);
      const instanceId = relativeJson ? null : _getInstanceIdForLookupExpr(expr0, context);
      const instance = relativeJson ? null : context.instance(instanceId);

      if (relativeJson || _isJsonInstance(instance)) {
        if (_isSimpleLookupExpr(expr0)) {
          const resolved = _resolveSimpleLookupToJsonNode(expr0, contextNode, context);
          if (!resolved) return [];
          const arr = Array.isArray(resolved) ? resolved : [resolved];
          return arr.map(stringify);
        }
        // Complex expression containing a lookup: evaluate against the RAW value of the context node.
        const rawRes = fxEvaluateXPathToStrings(
          expr0,
          _rawJsonContext(contextNode),
          domFacade,
          context.variables(),
          {
            currentContext: { context, formElement: context.element, jsonMode: 'raw' },
            functionNameResolver,
            moduleImports: { xf: XFORMS_NAMESPACE_URI },
            namespaceResolver: null,
            language: Language.XPATH_3_1_LANGUAGE,
            xmlSerializer: context.xmlSerializer,
          },
        );
        return Array.isArray(rawRes) ? rawRes.map(stringify) : [stringify(rawRes)];
      }
    }

    const namespaceResolver = context.namespaceResolver(expr0, contextNode);
    // a lens that got this far (eg. `?` in a string literal) must not reach the engine as context item
    const evalContext = _isJsonNode(contextNode) ? _rawJsonContext(contextNode) : contextNode;

    const res = fxEvaluateXPathToStrings(expr0, evalContext, domFacade, context.variables(), {
      currentContext: { context, formElement: context.element },
      functionNameResolver,
      moduleImports: { xf: XFORMS_NAMESPACE_URI },
      namespaceResolver,
      language: Language.XPATH_3_1_LANGUAGE,
      xmlSerializer: context.xmlSerializer,
    });

    return Array.isArray(res) ? res.map(stringify) : [stringify(res)];
  } catch (e) {
    context.reportError(xpath, `Expression '${xpath}' failed: ${e}`);
    return [];
  }
}

export function evaluateXPathToNumber(xpath, contextNode, scope, domFacade = null) {
  const context = contextOf(scope);
  const expr0 = String(xpath ?? '').trim();

  try {
    const idx = _resolveIndexExpr(expr0, context);
    if (idx !== null) return idx;

    if (_isJsonNode(contextNode) && expr0 === '.') {
      const s = String(contextNode?.value ?? '');
      const n = Number(s);
      return Number.isFinite(n) ? n : NaN;
    }

    const variableLookup = _resolveVariableLookup(expr0, context);
    if (variableLookup?.nodes) {
      const [node] = variableLookup.nodes;
      return node ? Number(node.value) : NaN;
    }

    if (!variableLookup && _isJsonNode(contextNode) && !_looksLikeLookupExpr(expr0)) {
      const axisNodes = _resolveJsonAxisPath(expr0, contextNode);
      if (axisNodes !== null) return axisNodes.length ? Number(axisNodes[0].value) : NaN;
      const variablesInScope = context.variables();
      return fxEvaluateXPathToNumber(
        expr0,
        _rawJsonContext(contextNode),
        domFacade,
        variablesInScope,
        {
          currentContext: { context, formElement: context.element, jsonMode: 'raw' },
          functionNameResolver,
          moduleImports: { xf: XFORMS_NAMESPACE_URI },
          namespaceResolver: null,
          language: Language.XPATH_3_1_LANGUAGE,
          xmlSerializer: context.xmlSerializer,
        },
      );
    }

    if (!variableLookup && _looksLikeLookupExpr(expr0)) {
      const relativeJson = _isRelativeJsonLookup(expr0, contextNode);
      const instanceId = relativeJson ? null : _getInstanceIdForLookupExpr(expr0, context);
      const instance = relativeJson ? null : context.instance(instanceId);

      if (relativeJson || _isJsonInstance(instance)) {
        // Evaluate against the RAW value of the context node (see _rawJsonContext)
        return fxEvaluateXPathToNumber(
          expr0,
          _rawJsonContext(contextNode),
          domFacade,
          context.variables(),
          {
            currentContext: { context, formElement: context.element, jsonMode: 'raw' },
            functionNameResolver,
            moduleImports: { xf: XFORMS_NAMESPACE_URI },
            namespaceResolver: null,
            language: Language.XPATH_3_1_LANGUAGE,
            xmlSerializer: context.xmlSerializer,
          },
        );
      }
    }

    const namespaceResolver = context.namespaceResolver(expr0, contextNode);
    // a lens that got this far (eg. `?` in a string literal) must not reach the engine as context item
    const evalContext = _isJsonNode(contextNode) ? _rawJsonContext(contextNode) : contextNode;
    const variablesInScope = context.variables();

    return fxEvaluateXPathToNumber(expr0, evalContext, domFacade, variablesInScope, {
      currentContext: { context, formElement: context.element },
      functionNameResolver,
      moduleImports: { xf: XFORMS_NAMESPACE_URI },
      namespaceResolver,
      language: Language.XPATH_3_1_LANGUAGE,
      xmlSerializer: context.xmlSerializer,
    });
  } catch (e) {
    context.reportError(xpath, `Expression '${xpath}' failed: ${e}`);
    return NaN;
  }
}

export function _getInstanceDefaultContextNoSideEffects(instEl) {
  if (!instEl) return null;

  const type =
    (typeof instEl.getAttribute === 'function' && instEl.getAttribute('type')) || instEl.type || '';
  const isJson = type === 'json';

  if (isJson) {
    // Prefer already-built lens root
    if (instEl.nodeset && instEl.nodeset.__jsonlens__ === true) return instEl.nodeset;
    // As a fallback, try to wrap raw if present (should be rare here)
    return instEl.nodeset || null;
  }

  // XML/HTML: prefer backing document without calling getters
  const doc = instEl._instanceData || instEl.nodeset || null;
  if (doc && doc.nodeType === DOCUMENT_NODE) return doc.firstElementChild;
  if (doc && doc.nodeType === ELEMENT_NODE) return doc;

  return null;
}

// current() - todo
const currentFunction = (_dynamicContext, _string) => null;

/** the evaluation context of the running expression, null if FontoXPath was called directly */
const contextOfCall = dynamicContext => dynamicContext?.currentContext?.context ?? null;

// context()
const contextFunction = (dynamicContext, id) => contextOfCall(dynamicContext)?.contextItem(id);

// instance() — supports RAW JSON mode for predicates/filters
const instanceFunction = (dynamicContext, string) => {
  const context = contextOfCall(dynamicContext);
  if (!context) return null;

  const id =
    string === null || string === undefined || String(string).trim() === ''
      ? 'default'
      : String(string);

  const instance = context.instanceForFunction(id);
  if (!instance) return null;

  // RAW JSON mode: return raw JS root (maps/arrays)
  if (dynamicContext.currentContext.jsonMode === 'raw' && _isJsonInstance(instance)) {
    return _getRawJsonRootValue(instance);
  }

  // Normal mode (side-effect free): do NOT call getDefaultContext() here.
  // FxInstance getters may rebuild lenses / dispatch events that re-enter evaluation.
  return _getInstanceDefaultContextNoSideEffects(instance);
};

const xf = localName => ({ namespaceURI: XFORMS_NAMESPACE_URI, localName });

// fn:format-number() is missing from FontoXPath, so it's provided here in the F&O namespace
registerCustomXPathFunction(
  { namespaceURI: 'http://www.w3.org/2005/xpath-functions', localName: 'format-number' },
  ['xs:numeric?', 'xs:string'],
  'xs:string',
  (_dynamicContext, value, picture) => formatNumber(value === null ? NaN : Number(value), picture),
);

registerCustomXPathFunction(xf('context'), [], 'item()?', contextFunction);
registerCustomXPathFunction(xf('context'), ['xs:string'], 'item()?', contextFunction);
registerCustomXPathFunction(xf('current'), ['xs:string'], 'item()?', currentFunction);

registerCustomXPathFunction(
  xf('parse'),
  ['xs:string?'],
  'element()?',
  (dynamicContext, string) => contextOfCall(dynamicContext).parseXml(string).documentElement,
);

registerCustomXPathFunction(xf('index'), ['xs:string?'], 'xs:integer?', (dynamicContext, string) =>
  string === null ? 1 : contextOfCall(dynamicContext).indexOfRepeat(string),
);

registerCustomXPathFunction(xf('instance'), [], 'item()?', dynamicContext =>
  instanceFunction(dynamicContext, null),
);
registerCustomXPathFunction(xf('instance'), ['xs:string?'], 'item()?', instanceFunction);

registerCustomXPathFunction(
  xf('depends'),
  ['node()*'],
  'item()?',
  (_dynamicContext, nodes) => nodes[0],
);

registerXQueryModule(`
  module namespace xf="${XFORMS_NAMESPACE_URI}";

  declare %public function xf:boolean-from-string($str as xs:string) as xs:boolean {
      lower-case($str) = "true" or $str = "1"
  };
`);

registerCustomXPathFunction(
  xf('base64encode'),
  ['xs:string?'],
  'xs:string?',
  (_dynamicContext, string) => btoa(string),
);

// the clock and the address belong to the surroundings

registerCustomXPathFunction(xf('local-date'), [], 'xs:string?', dynamicContext =>
  contextOfCall(dynamicContext).now().toLocaleDateString(),
);
registerCustomXPathFunction(xf('local-dateTime'), [], 'xs:string?', dynamicContext =>
  contextOfCall(dynamicContext).now().toLocaleString(),
);

/** registers `uri…()` functions reading a part of the address, empty if there is none */
const uriFunction = (localName, part) =>
  registerCustomXPathFunction(xf(localName), [], 'xs:string?', dynamicContext => {
    const href = contextOfCall(dynamicContext).location();
    return href ? part(new URL(href)) : null;
  });

uriFunction('uri', url => url.href);
uriFunction('uri-fragment', url => url.hash);
uriFunction('uri-host', url => url.host);
uriFunction('uri-query', url => url.search);
uriFunction('uri-relpath', url => url.pathname.substring(0, url.pathname.lastIndexOf('/') + 1));
uriFunction('uri-path', url => url.pathname);
uriFunction('uri-port', url => url.port);
uriFunction('uri-scheme', url => url.protocol);
uriFunction('uri-scheme-specific-part', url => url.href.substring(url.href.indexOf(':') + 1));

registerCustomXPathFunction(
  xf('uri-param'),
  ['xs:string?'],
  'xs:string?',
  (dynamicContext, name) => {
    const href = contextOfCall(dynamicContext).location();
    if (!name || !href) return null;
    return new URL(href).searchParams.get(name) || '';
  },
);
