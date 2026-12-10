import * as fx from 'fontoxpath';
import {
  ATTRIBUTE_NODE,
  CDATA_SECTION_NODE,
  COMMENT_NODE,
  DOCUMENT_NODE,
  ELEMENT_NODE,
  PROCESSING_INSTRUCTION_NODE,
  TEXT_NODE,
} from './model/node-types.js';

/**
 * @param {string} path
 * @returns string
 */
function shortenPath(path) {
  const tmp = path.replaceAll(/(Q{(.*?)\})/g, '');
  if (tmp === 'root()') return tmp;
  // cut off leading slash
  const tmp1 = tmp.substring(1, tmp.length);
  // ### cut-off root node ref
  return tmp1.substring(tmp1.indexOf('/'), tmp.length);
}

// --- fast native path computation -------------------------------------------------
//
// fontoxpath's `path()` function is correct but calling it once per node has real fixed
// overhead (compiling/interpreting the query, building a dynamic context, walking the
// domFacade) that dominates in practice over the tree walk itself. getPath()/getDocPath()
// are called once per node during bind-graph construction (fx-bind.js's _buildBindGraph())
// AND once per node inside any `iterate` action (fx-setattribute.js, fx-setvalue.js) - so a
// large sibling list (eg. an 800-row genericode codelist) previously meant 800+ separate
// fontoxpath `path()` evaluations, each re-scanning preceding siblings to compute the index
// -- measured at several seconds for UNTDID 1001 (802 Row elements) in
// demo/codelists/codelist-editor.html.
//
// nativeDocPath() below replicates the exact string format `path()` produces (post
// shortenPath) using plain DOM traversal - same asymptotic sibling-counting cost as
// fontoxpath's own implementation, but without the XPath-engine overhead per call. It
// returns `null` for anything it isn't confident matches fontoxpath's behavior exactly (eg.
// exotic node types); callers fall back to the original fontoxpath-based path in that case,
// so correctness never depends on this function handling every possible node shape.

/**
 * Identity used to count preceding siblings the way fn:path() does: same element name
 * *and* namespace, or same text()/comment()/processing-instruction(target) kind. Two
 * same-localName elements in different namespaces are (correctly) not siblings of the
 * same "kind" here, matching fontoxpath indexing same-namespace elements independently.
 * @param {Node} node
 * @returns {string|null}
 */
function segmentKey(node) {
  switch (node.nodeType) {
    case ELEMENT_NODE:
      return `E|${node.namespaceURI || ''}|${node.localName || node.nodeName}`;
    case TEXT_NODE:
    case CDATA_SECTION_NODE:
      return 'T';
    case COMMENT_NODE:
      return 'C';
    case PROCESSING_INSTRUCTION_NODE:
      return `P|${node.target}`;
    default:
      return null;
  }
}

/**
 * @param {Node} node
 * @returns {string|null}
 */
function segmentLabel(node) {
  switch (node.nodeType) {
    case ELEMENT_NODE:
      return node.localName || node.nodeName;
    case TEXT_NODE:
    case CDATA_SECTION_NODE:
      return 'text()';
    case COMMENT_NODE:
      return 'comment()';
    case PROCESSING_INSTRUCTION_NODE:
      return `processing-instruction(${node.target})`;
    default:
      return null;
  }
}

/** the positions among their siblings, by parent, while withCachedPositions() runs */
let positions = null;

/** the doc paths of the nodes asked for, while withCachedPositions() runs */
let docPaths = null;

/**
 * Runs something which asks for the paths of many nodes without adding, removing or moving any:
 * the position of a node among its siblings is then counted once per parent, not once per node.
 *
 * @template T
 * @param {() => T} work
 * @returns {T}
 */
export function withCachedPositions(work) {
  if (positions) return work();
  positions = new Map();
  docPaths = new Map();
  try {
    return work();
  } finally {
    positions = null;
    docPaths = null;
  }
}

/** the positions of all children of a node, as siblingIndex() counts them */
function childPositions(parent) {
  let found = positions.get(parent);
  if (!found) {
    found = new Map();
    const counts = new Map();
    for (let child = parent.firstChild; child; child = child.nextSibling) {
      const key = segmentKey(child);
      const position = (counts.get(key) ?? 0) + 1;
      counts.set(key, position);
      found.set(child, position);
    }
    positions.set(parent, found);
  }
  return found;
}

/**
 * 1-based index among preceding siblings sharing the same `segmentKey`.
 * @param {Node} node
 * @param {string} key
 * @returns {number}
 */
function siblingIndex(node, key) {
  const cached = positions && node.parentNode && childPositions(node.parentNode).get(node);
  if (cached) return cached;
  let index = 1;
  let sib = node.previousSibling;
  while (sib) {
    if (segmentKey(sib) === key) index += 1;
    sib = sib.previousSibling;
  }
  return index;
}

/**
 * @param {Node} node
 * @returns {string|null} the fontoxpath-`path()`-equivalent doc path (eg. `/a[1]/b[2]`,
 *   always starting with `/`), or `null` if this node shape isn't one this function is
 *   confident about - the caller should fall back to the fontoxpath-based computation.
 */
function nativeDocPath(node) {
  if (!node || node.nodeType === undefined) return null;
  if (!docPaths) return computeDocPath(node);
  // the same node is asked for by every facet reading it
  if (docPaths.has(node)) return docPaths.get(node);
  const path = computeDocPath(node);
  docPaths.set(node, path);
  return path;
}

function computeDocPath(node) {
  if (node.nodeType === ATTRIBUTE_NODE) {
    const owner = node.ownerElement;
    if (!owner) return null;
    const ownerPath = nativeDocPath(owner);
    if (ownerPath === null) return null;
    return `${ownerPath}/@${node.localName || node.name}`;
  }

  if (node.nodeType === DOCUMENT_NODE) return '/';

  // The path of an element is the path of its parent and its own step. The outermost element is cut
  // off (matching the "cut-off root node ref" behavior of the original fontoxpath-based
  // shortenPath()), unless it is the node itself.
  const key = segmentKey(node);
  const label = segmentLabel(node);
  if (key === null || label === null) return null;
  const step = `${label}[${siblingIndex(node, key)}]`;
  const parent = node.parentNode;
  if (!parent || parent.nodeType === DOCUMENT_NODE) return `/${step}`;
  const grandparent = parent.parentNode;
  if (!grandparent || grandparent.nodeType === DOCUMENT_NODE) return `/${step}`;
  const parentPath = nativeDocPath(parent);
  return parentPath === null ? null : `${parentPath}/${step}`;
}

/**
 * @param {Node} node
 * @returns string
 */
export function getDocPath(node) {
  const native = nativeDocPath(node);
  if (native !== null) return native;

  const path = fx.evaluateXPathToString('path()', node);
  // Path is like `$default/x[1]/y[1]`
  const shortened = shortenPath(path);
  return shortened.startsWith('/') ? `${shortened}` : `/${shortened}`;
}

/**
 * @param {Node} node
 * @param {string} instanceId
 * @returns string
 */
/**
 * @param {Node} node
 * @param {string} instanceId
 * @returns string
 */
/**
 * Compute a stable Fore path for a node.
 *
 * The path follows from the node alone: XML nodes live in instance documents, and a page may hold
 * several forms with instances of the same id, so no `fx-instance` element is looked up.
 *
 * @param {Node|any} node
 * @param {string} instanceId
 * @returns {string}
 */
export function getPath(node, instanceId = 'default') {
  const wantedId = (instanceId ?? 'default').trim() || 'default';

  // JSON lens nodes carry their own path – no need to resolve <fx-instance type="html">
  if (node && node.__jsonlens__ === true) {
    return getJsonPath(node);
  }

  // XML nodes: compute path purely from the XML tree
  if (node && node.nodeType !== undefined) {
    return getXmlPath(node, wantedId);
  }

  throw new Error('Unsupported node type for getPath');
}

function getXmlPath(node, instanceId) {
  const native = nativeDocPath(node);
  if (native !== null) return `$${instanceId}${native}`;

  const path = fx.evaluateXPathToString('path()', node);
  // Path is like `$default/x[1]/y[1]`
  const shortened = shortenPath(path);
  return shortened.startsWith('/') ? `$${instanceId}${shortened}` : `$${instanceId}/${shortened}`;
}

export function getJsonPath(node) {
  if (!node || !node.__jsonlens__) {
    throw new Error('getJsonPath called on non-JSONLens node');
  }

  const pathSegments = [];
  let current = node;
  const instanceId = node.instanceId || 'default';

  while (current && current.parent) {
    const { keyOrIndex, parent } = current;
    if (typeof keyOrIndex === 'number') {
      pathSegments.unshift(`[${keyOrIndex + 1}]`); // XPath is 1-based
    } else {
      pathSegments.unshift(`/${keyOrIndex}`);
    }
    current = parent;
  }

  return pathSegments.length > 0 ? `$${instanceId}${pathSegments.join('')}` : `$${instanceId}/`;
}

/**
 * Parses a JSON-style binding expression like `?automobiles?1?maker`
 * into a list of steps: ['automobiles', 0, 'maker']
 *
 * @param {string} ref
 * @returns {Array<string|number>}
 */
// returns null if it's not a JSON-lens style ref
// otherwise returns { instanceId: string, steps: Array<string|number> }
export function parseJsonRef(ref, defaultInstanceId = 'default') {
  if (!ref) return null;

  const s = String(ref).trim();

  // Optional leading instance('id') / instance("id")
  const instMatch = s.match(/^instance\s*\(\s*(['"])(.*?)\1\s*\)\s*(\?.*)?$/);

  let instanceId;
  let lensPart;

  if (instMatch) {
    instanceId = instMatch[2];
    lensPart = instMatch[3] || '';
  } else {
    // No instance(...): must be a lens ref starting with '?'
    if (!s.startsWith('?')) return null;
    instanceId = defaultInstanceId;
    lensPart = s;
  }

  const steps = lensPart
    .split('?')
    .filter(Boolean)
    .map(part => {
      if (part === '*') return '*';
      if (/^\d+$/.test(part)) return Number(part) - 1; // 1-based -> 0-based
      return part;
    });

  return { instanceId, steps };
}

/**
 * Checks if a template expression is dynamic, i.e. refers to data (via XPath) or functions.
 * Used to determine whether to set up data observers or evaluate on every refresh.
 *
 * @param {string} expr - The raw XPath expression (from inside `{}`)
 * @returns {boolean} - True if the expression is dynamic (data/function dependent)
 */
export function isDynamic(expr) {
  const s = String(expr ?? '').trim();
  if (s === '') return false;

  const isLiteral = token => {
    const t = token.trim();
    // string literal or number literal
    return /^(['"]).*\1$/.test(t) || /^-?\d+(\.\d+)?$/.test(t);
  };

  const splitArgsTopLevel = argsStr => {
    const args = [];
    let cur = '';
    let depth = 0;
    let quote = null;

    for (let i = 0; i < argsStr.length; i++) {
      const ch = argsStr[i];

      if (quote) {
        cur += ch;
        if (ch === quote) quote = null;
        continue;
      }

      if (ch === '"' || ch === "'") {
        quote = ch;
        cur += ch;
        continue;
      }

      if (ch === '(') {
        depth++;
        cur += ch;
        continue;
      }
      if (ch === ')') {
        depth = Math.max(0, depth - 1);
        cur += ch;
        continue;
      }

      if (ch === ',' && depth === 0) {
        args.push(cur.trim());
        cur = '';
        continue;
      }

      cur += ch;
    }

    if (cur.trim() !== '') args.push(cur.trim());
    return args;
  };

  // 1) variables and predicates => dynamic
  {
    let quote = null;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (quote) {
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        continue;
      }
      if (ch === '$') return true;
      if (ch === '[') return true;
    }
  }

  // 2) function calls
  // Only treat a small set of known pure string functions as static when all args are literals.
  const staticIfLiteral = new Set(['concat', 'string-length']);

  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];

    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (ch !== '(') continue;

    // find function name just before '('
    let j = i - 1;
    while (j >= 0 && /\s/.test(s[j])) j--;

    const end = j;
    while (j >= 0 && /[\w:-]/.test(s[j])) j--;

    const fnName = s.slice(j + 1, end + 1);
    if (!fnName) continue;

    // parse argument substring until matching ')'
    let k = i + 1;
    let depth = 1;
    let q2 = null;

    while (k < s.length && depth > 0) {
      const c = s[k];
      if (q2) {
        if (c === q2) q2 = null;
        k++;
        continue;
      }
      if (c === '"' || c === "'") {
        q2 = c;
        k++;
        continue;
      }
      if (c === '(') depth++;
      else if (c === ')') depth--;
      k++;
    }

    const argsStr = s.slice(i + 1, k - 1);
    const fnLower = fnName.toLowerCase();

    // Anything not explicitly “static-if-literal” is dynamic (matches your tests for myfunc(), instance(), index(), etc.)
    if (!staticIfLiteral.has(fnLower)) return true;

    const args = splitArgsTopLevel(argsStr);

    // concat("a","b") is static; concat(foo,"b") is dynamic
    if (fnLower === 'concat') {
      return !args.every(isLiteral);
    }

    // string-length("x") is static; string-length(foo) is dynamic
    if (fnLower === 'string-length') {
      return !(args.length === 1 && isLiteral(args[0]));
    }

    // fallback: be safe
    return true;
  }

  // If none of the dynamic markers matched, it's static
  return false;
}
