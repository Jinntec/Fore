/**
 * XPath evaluation on a page: turns the element an expression belongs to into the evaluation context
 * the core (./model/xpath.js) works with, and adds the functions that only make sense on a page.
 */
import {
  evaluateXPathToBoolean as fxEvaluateXPathToBoolean,
  evaluateXPathToFirstNode as fxEvaluateXPathToFirstNode,
  evaluateXPathToNodes as fxEvaluateXPathToNodes,
  evaluateXPathToString as fxEvaluateXPathToString,
  registerCustomXPathFunction,
} from 'fontoxpath';

import {
  XFORMS_NAMESPACE_URI,
  _getInstanceDefaultContextNoSideEffects,
  _getRawJsonRootValue,
  _isJsonInstance,
} from './model/xpath.js';
import { findInstanceReferences, registerPageAdapter } from './model/evaluation-context.js';
import { XPathUtil } from './xpath-util.js';
import { prettifyXml } from './functions/common-function.js';

export {
  evaluateXPath,
  evaluateXPathToBoolean,
  evaluateXPathToFirstNode,
  evaluateXPathToNodes,
  evaluateXPathToNumber,
  evaluateXPathToString,
  evaluateXPathToStrings,
  globallyDeclaredFunctionLocalNames,
} from './model/xpath.js';

const createdNamespaceResolversByXPathQueryAndNode = new Map();

// ------------------------------------------------------------
// Helpers: Fore/model/instance
// ------------------------------------------------------------

function _getOwningFore(node) {
  let n = node;
  if (!n) return null;

  // Prefer ForeElementMixin API when available (handles shadow/slot traversal correctly)
  if (typeof n.getOwnerForm === 'function') {
    try {
      const fore = n.getOwnerForm();
      if (fore) return fore;
    } catch (_e) {
      // ignore
    }
  }

  if (n.nodeType === Node.ATTRIBUTE_NODE) n = n.ownerElement;
  if (n.nodeType === Node.TEXT_NODE) n = n.parentNode;

  // cross shadow
  if (n?.parentNode?.nodeType === Node.DOCUMENT_FRAGMENT_NODE) n = n.parentNode.host;

  // Element.closest works across light DOM; for shadow, we normalized to host above
  return n?.closest ? n.closest('fx-fore') : null;
}

function _getModelFromFormElement(formElement) {
  if (!formElement) return null;

  if (typeof formElement.getModel === 'function') {
    try {
      return formElement.getModel();
    } catch (_e) {}
  }

  const fore = _getOwningFore(formElement);
  if (fore && typeof fore.getModel === 'function') {
    try {
      return fore.getModel();
    } catch (_e) {
      return null;
    }
  }

  return null;
}

function _getInstanceFromFormElement(formElement, instanceId) {
  const model = _getModelFromFormElement(formElement);
  if (!model || typeof model.getInstance !== 'function') return null;
  try {
    return model.getInstance(instanceId);
  } catch (_e) {
    return null;
  }
}

export function resolveId(id, sourceObject, nodeName = null) {
  const query =
    'outermost(ancestor-or-self::fx-fore[1]/(descendant::fx-fore|descendant::*[@id = $id]))[not(self::fx-fore)]';

  if (sourceObject.nodeType === Node.TEXT_NODE) {
    sourceObject = sourceObject.parentNode;
  }
  if (sourceObject.nodeType === Node.ATTRIBUTE_NODE) {
    sourceObject = sourceObject.ownerElement;
  }
  if (sourceObject.parentNode?.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
    sourceObject = sourceObject.parentNode.host;
  }

  const ownerForm =
    sourceObject.localName === 'fx-fore' ? sourceObject : sourceObject.closest('fx-fore');

  const elementsWithId = ownerForm.querySelectorAll(`[id='${id}']`);
  if (elementsWithId.length === 1) {
    const targetObject = elementsWithId[0];
    if (nodeName && targetObject.localName !== nodeName) return null;
    return targetObject;
  }

  const allMatchingTargetObjects = fxEvaluateXPathToNodes(
    query,
    sourceObject,
    null,
    { id },
    { namespaceResolver: xhtmlNamespaceResolver },
  );
  if (allMatchingTargetObjects.length === 0) return null;

  if (
    allMatchingTargetObjects.length === 1 &&
    fxEvaluateXPathToBoolean(
      '(ancestor::fx-fore | ancestor::fx-repeat)[last()]/self::fx-fore',
      allMatchingTargetObjects[0],
      null,
      null,
      { namespaceResolver: xhtmlNamespaceResolver },
    )
  ) {
    const targetObject = allMatchingTargetObjects[0];
    if (nodeName && targetObject.localName !== nodeName) return null;
    return targetObject;
  }

  for (const ancestorRepeatItem of fxEvaluateXPathToNodes(
    'ancestor::fx-repeatitem => reverse()',
    sourceObject,
    null,
    null,
    { namespaceResolver: xhtmlNamespaceResolver },
  )) {
    const foundTargetObjects = allMatchingTargetObjects.filter(to =>
      XPathUtil.contains(ancestorRepeatItem, to),
    );
    switch (foundTargetObjects.length) {
      case 0:
        break;
      case 1: {
        const targetObject = foundTargetObjects[0];
        if (nodeName && targetObject.localName !== nodeName) return null;
        return targetObject;
      }
      default: {
        const targetObject = foundTargetObjects.find(to =>
          fxEvaluateXPathToNodes(
            'every $ancestor of ancestor::fx-repeatitem satisfies $ancestor is $ancestor/../child::fx-repeatitem[../@repeat-index]',
            to,
            null,
            {},
          ),
        );
        if (!targetObject) return null;
        if (nodeName && targetObject.localName !== nodeName) return null;
        return targetObject;
      }
    }
  }

  return null;
}

/**
 * The index of a repeat, without evaluating XPath (prevents recursion). Used for expressions that are
 * just `index('repeatId')`.
 *
 * @returns {number|null} defaults to 1, null if it cannot be determined
 */
function resolveRepeatIndex(repeatId, formElementOrNode) {
  try {
    const source = formElementOrNode?.nodeType
      ? formElementOrNode
      : _getOwningFore(formElementOrNode);

    const repeat =
      (source && resolveId(repeatId, source, 'fx-repeat')) ||
      _getOwningFore(source)?.querySelector?.(`#${CSS.escape(repeatId)}`);

    if (!repeat) return 1;

    const attr = repeat.getAttribute('index') ?? repeat.getAttribute('repeat-index');
    let idx = Number(attr);

    if (!Number.isFinite(idx) || idx < 1) {
      if (typeof repeat.getIndex === 'function') idx = Number(repeat.getIndex());
      else idx = Number(repeat.index);
    }

    return Number.isFinite(idx) && idx >= 1 ? idx : 1;
  } catch (_e) {
    return null;
  }
}

// ------------------------------------------------------------
// RAW JSON evaluation helpers (FontoXPath over JS values)
// ------------------------------------------------------------

function getVariablesInScope(formElement) {
  let closestActualFormElement = formElement;
  while (closestActualFormElement && !('inScopeVariables' in closestActualFormElement)) {
    closestActualFormElement =
      closestActualFormElement.nodeType === Node.ATTRIBUTE_NODE
        ? closestActualFormElement.ownerElement
        : closestActualFormElement.parentNode;
  }

  const scopeNode = closestActualFormElement || formElement;
  const fore =
    (scopeNode && typeof scopeNode.getOwnerForm === 'function' && scopeNode.getOwnerForm()) ||
    _getOwningFore(scopeNode);

  const variables = {};

  // Helper: get :scope > fx-instance list from a fore's model without triggering instance getters
  const getLocalInstances = aFore => {
    if (!aFore) return [];
    const model =
      (typeof aFore.getModel === 'function' && aFore.getModel()) ||
      aFore.shadowRoot?.querySelector?.('fx-model') ||
      aFore.querySelector?.('fx-model') ||
      null;
    if (!model) return [];
    return Array.from(model.querySelectorAll(':scope > fx-instance'));
  };

  const buildBindingsFromInstances = instEls => {
    if (!instEls || !instEls.length) return null;
    const b = Object.create(null);

    // default = first instance in doc order
    const first = instEls[0];
    const firstIsJson = _isJsonInstance(first);
    b.default = firstIsJson
      ? _getRawJsonRootValue(first)
      : _getInstanceDefaultContextNoSideEffects(first);

    // $<id> for explicitly id'ed instances
    for (const inst of instEls) {
      const id = (inst.getAttribute && inst.getAttribute('id')) || '';
      if (!id) continue;
      if (id === 'default') continue;

      b[id] = _isJsonInstance(inst)
        ? _getRawJsonRootValue(inst)
        : _getInstanceDefaultContextNoSideEffects(inst);
    }
    return b;
  };

  // 1) Implicit instance vars: $default and $<id>
  let instanceBindings = fore && fore._instanceVarBindings;

  // Ensure we have at least a `default` binding; if not, build it.
  if (fore && (!instanceBindings || !('default' in instanceBindings))) {
    try {
      const localInst = getLocalInstances(fore);
      const built = buildBindingsFromInstances(localInst);

      if (built && built.default !== undefined && built.default !== null) {
        fore._instanceVarBindings = built;
        instanceBindings = built;
      } else {
        // NEW: fallback to nearest ancestor fore that has a SHARED instance as default
        let p =
          fore.parentNode?.nodeType === Node.DOCUMENT_FRAGMENT_NODE
            ? fore.parentNode.host
            : fore.parentNode;
        while (p) {
          const parentFore = p.closest ? p.closest('fx-fore') : null;
          if (!parentFore) break;

          const parentInst = getLocalInstances(parentFore).filter(
            i => i.hasAttribute && i.hasAttribute('shared'),
          );
          const parentBuilt = buildBindingsFromInstances(parentInst);

          if (parentBuilt && parentBuilt.default !== undefined && parentBuilt.default !== null) {
            // Do NOT cache this onto the child fore; it’s a fallback view, not ownership.
            instanceBindings = parentBuilt;
            break;
          }

          p =
            parentFore.parentNode?.nodeType === Node.DOCUMENT_FRAGMENT_NODE
              ? parentFore.parentNode.host
              : parentFore.parentNode;
        }
      }
    } catch (_e) {
      // ignore
    }
  }

  if (instanceBindings) {
    for (const [k, v] of Object.entries(instanceBindings)) {
      // FontoXPath turns plain JS objects into maps by itself (a JS `Map` would arrive empty)
      variables[k] = v;
    }
  }

  // 2) Explicit in-scope variables (fx-var or other injectors) override implicit ones
  const scope = XPathUtil.getVariableScope(formElement);
  if (scope) {
    for (const key of scope.keys()) {
      const varElementOrValue = scope.get(key);
      if (!varElementOrValue) continue;

      if (varElementOrValue.nodeType) {
        const el = varElementOrValue;

        // Preserve implicit binding for $default when fx-var simply re-declares default instance
        if (
          el.nodeName === 'FX-VAR' &&
          fore &&
          fore._instanceVarBindings &&
          key in fore._instanceVarBindings
        ) {
          const vexpr = String(el.getAttribute('value') || '').trim();
          const isDefaultInstanceExpr =
            /^instance\s*\(\s*\)\s*$/.test(vexpr) ||
            /^instance\s*\(\s*(['"])default\1\s*\)\s*$/.test(vexpr);
          if (isDefaultInstanceExpr) continue;
        }

        if (el.nodeName === 'FX-VAR') {
          if (el._isRefreshing) continue;
          if ('_value' in el) {
            variables[key] = el._value;
            continue;
          }
          if ('_computedValue' in el) {
            variables[key] = el._computedValue;
            continue;
          }
        }

        variables[key] = el.value;
      } else {
        variables[key] = varElementOrValue;
      }
    }
  }

  // Prevent self-recursive fx-var evaluation
  if (formElement && formElement.nodeName === 'FX-VAR') {
    const selfName = (formElement.getAttribute('name') || '').trim();
    if (selfName) delete variables[selfName];
  }

  return variables;
}

// ------------------------------------------------------------
// Namespace resolver infra (XML only)
// ------------------------------------------------------------

const xhtmlNamespaceResolver = prefix => {
  if (!prefix) return 'http://www.w3.org/1999/xhtml';
  return undefined;
};

/**
 * Namespace resolver for XPaths evaluated against an HTML instance (or the page itself):
 * defaults the *unprefixed* namespace to HTML, unless an ancestor declares an explicit
 * `xpath-default-namespace`, and still honours explicit xmlns:prefix declarations in scope for
 * prefixed names, instead of leaving every prefixed name unresolved.
 *
 * @param {Element} formElement
 */
function createHtmlAwareNamespaceResolver(formElement) {
  return prefix => {
    if (!prefix) {
      const xpathDefaultNamespace = fxEvaluateXPathToString(
        'ancestor-or-self::*/@xpath-default-namespace[last()]',
        formElement,
      );
      return xpathDefaultNamespace || 'http://www.w3.org/1999/xhtml';
    }
    return fxEvaluateXPathToString(
      'ancestor-or-self::*/@*[name() = "xmlns:" || $prefix][last()]',
      formElement,
      null,
      { prefix },
    );
  };
}

export function isInShadow(node) {
  return node.getRootNode() instanceof ShadowRoot;
}

/**
 * Finds the anonymous `<fx-instance data-src="...">` (created by
 * `fx-control._ensureDataSrcInstance`) backing a `$src`/`$<data-id>` variable
 * referenced in `xpathQuery`, if any. Used so the namespace resolver can pick up
 * that instance's `xpath-default-namespace` instead of inheriting it from the
 * form's default instance.
 */
function findDataSrcInstance(xpathQuery, formElement) {
  if (!formElement || typeof formElement.querySelectorAll !== 'function') return null;

  const varNames = [...xpathQuery.matchAll(/\$([A-Za-z_][\w.-]*)/g)].map(m => m[1]);
  if (varNames.length === 0) return null;

  const widgets = Array.from(formElement.querySelectorAll('[data-src]')).filter(
    widget => widget.closest('fx-control') === formElement,
  );
  if (widgets.length === 0) return null;

  const model = typeof formElement.getModel === 'function' ? formElement.getModel() : null;
  if (!model) return null;

  for (const varName of varNames) {
    const widget = widgets.find(w => (w.getAttribute('data-id') || 'src') === varName);
    if (!widget) continue;

    const url = widget.getAttribute('data-src');
    const instance = Array.from(model.children).find(
      el => el.localName === 'fx-instance' && el.getAttribute('data-src') === url,
    );
    if (instance) return instance;
  }

  return null;
}

function getCachedNamespaceResolver(xpath, node) {
  if (!createdNamespaceResolversByXPathQueryAndNode.has(xpath)) return null;
  return createdNamespaceResolversByXPathQueryAndNode.get(xpath).get(node) || null;
}

function setCachedNamespaceResolver(xpath, node, resolver) {
  if (!createdNamespaceResolversByXPathQueryAndNode.has(xpath)) {
    createdNamespaceResolversByXPathQueryAndNode.set(xpath, new Map());
  }
  createdNamespaceResolversByXPathQueryAndNode.get(xpath).set(node, resolver);
}

const instanceReferences = query =>
  findInstanceReferences(query, () => new DOMParser().parseFromString('<xml />', 'text/xml'));

export function createNamespaceResolver(xpathQuery, formElement) {
  const cachedResolver = getCachedNamespaceResolver(xpathQuery, formElement);
  if (cachedResolver) return cachedResolver;

  const provisionalResolver = prefix => (prefix ? undefined : '');
  setCachedNamespaceResolver(xpathQuery, formElement, provisionalResolver);

  let referenced = instanceReferences(xpathQuery);

  const closestRefExcludingSelf = el => {
    if (!el) return null;

    let n = el;
    if (n.nodeType === Node.ATTRIBUTE_NODE) n = n.ownerElement;
    if (n?.parentNode?.nodeType === Node.DOCUMENT_FRAGMENT_NODE) n = n.parentNode.host;

    let start = n?.parentNode;
    if (start?.nodeType === Node.DOCUMENT_FRAGMENT_NODE) start = start.host;

    return start?.closest ? start.closest('[ref]') : null;
  };

  if (referenced.length === 0) {
    const dataSrcInstance = findDataSrcInstance(xpathQuery, formElement);
    if (dataSrcInstance && dataSrcInstance.hasAttribute('xpath-default-namespace')) {
      const xpathDefaultNamespace = dataSrcInstance.getAttribute('xpath-default-namespace');
      const resolveNamespacePrefix = prefix => (!prefix ? xpathDefaultNamespace : undefined);
      setCachedNamespaceResolver(xpathQuery, formElement, resolveNamespacePrefix);
      return resolveNamespacePrefix;
    }

    const ancestorComponent = closestRefExcludingSelf(formElement);

    if (ancestorComponent && ancestorComponent !== formElement) {
      const ancestorRef = ancestorComponent.getAttribute('ref');
      if (ancestorRef && ancestorRef !== xpathQuery) {
        const resolver = createNamespaceResolver(ancestorRef, ancestorComponent);
        setCachedNamespaceResolver(xpathQuery, formElement, resolver);
        return resolver;
      }
    }

    referenced = ['default'];
  }

  if (referenced.length === 1) {
    let instance;
    if (referenced[0] === 'default') {
      const actualForeElement = fxEvaluateXPathToFirstNode(
        'ancestor-or-self::fx-fore[1]',
        formElement,
        null,
        null,
        { namespaceResolver: xhtmlNamespaceResolver },
      );
      instance = actualForeElement && actualForeElement.querySelector('fx-instance');
    } else {
      instance = resolveId(referenced[0], formElement, 'fx-instance');
    }

    if (instance && instance.hasAttribute('xpath-default-namespace')) {
      const xpathDefaultNamespace = instance.getAttribute('xpath-default-namespace');
      const resolveNamespacePrefix = prefix => (!prefix ? xpathDefaultNamespace : undefined);
      setCachedNamespaceResolver(xpathQuery, formElement, resolveNamespacePrefix);
      return resolveNamespacePrefix;
    }
    if (instance && instance.type === 'html') {
      const resolveNamespacePrefix = createHtmlAwareNamespaceResolver(formElement);
      setCachedNamespaceResolver(xpathQuery, formElement, resolveNamespacePrefix);
      return resolveNamespacePrefix;
    }
  }

  const xpathDefaultNamespace =
    fxEvaluateXPathToString('ancestor-or-self::*/@xpath-default-namespace[last()]', formElement) ||
    '';

  const resolveNamespacePrefix = function resolveNamespacePrefix(prefix) {
    if (prefix === '') return xpathDefaultNamespace;

    return fxEvaluateXPathToString(
      'ancestor-or-self::*/@*[name() = "xmlns:" || $prefix][last()]',
      formElement,
      null,
      { prefix },
    );
  };

  setCachedNamespaceResolver(xpathQuery, formElement, resolveNamespacePrefix);
  return resolveNamespacePrefix;
}

function createNamespaceResolverForNode(query, contextNode, formElement) {
  // An explicit instance('x') reference decides by the type of that instance, not by the
  // context node (which may be an HTML instance node while the query targets an XML instance).
  const [firstRef] = instanceReferences(query);
  if (firstRef && firstRef !== 'default') {
    const instance = resolveId(firstRef, formElement, 'fx-instance');
    if (instance && instance.type && instance.type !== 'html') {
      return createNamespaceResolver(query, formElement);
    }
  }
  if (
    ((contextNode && contextNode.ownerDocument) || contextNode) === window.document ||
    contextNode instanceof HTMLElement
  ) {
    // Context node lives in an HTML document (the page itself, or a parsed HTML instance).
    return createHtmlAwareNamespaceResolver(formElement);
  }
  return createNamespaceResolver(query, formElement);
}

// ------------------------------------------------------------
// Custom functions (XForms/Fore)
// ------------------------------------------------------------

/** what `context()` returns on a page */
function pageContextItem(caller, id) {
  let instanceEl = null;
  if (id) instanceEl = resolveId(id, caller);
  else instanceEl = XPathUtil.getParentBindingElement(caller);

  if (instanceEl) {
    if (instanceEl.nodeName === 'FX-REPEAT') {
      const { nodeset } = instanceEl;
      for (let parent = caller; parent; parent = parent.parentNode) {
        if (parent.parentNode === instanceEl) {
          const offset = Array.from(parent.parentNode.children).indexOf(parent);
          return nodeset[offset];
        }
      }
    }
    return instanceEl.nodeset;
  }

  return caller.getInScopeContext();
}

const elementFunction = (_dynamicContext, string) => document.createElement(string);

registerCustomXPathFunction(
  { namespaceURI: XFORMS_NAMESPACE_URI, localName: 'element' },
  ['xs:string'],
  'item()?',
  elementFunction,
);

registerCustomXPathFunction(
  { namespaceURI: XFORMS_NAMESPACE_URI, localName: 'log' },
  ['xs:string?'],
  'xs:string?',
  (dynamicContext, string) => {
    const { formElement } = dynamicContext.currentContext;
    const instanceEl = resolveId(string, formElement, 'fx-instance');
    if (instanceEl) {
      if (instanceEl.getAttribute('type') === 'json') {
        console.warn('log() does not work for JSON yet');
        return JSON.stringify(instanceEl.getDefaultContext());
      }
      const def = new XMLSerializer().serializeToString(instanceEl.getDefaultContext());
      return prettifyXml(def);
    }
    return null;
  },
);

registerCustomXPathFunction(
  { namespaceURI: XFORMS_NAMESPACE_URI, localName: 'fore-attr' },
  ['xs:string?'],
  'xs:string?',
  (dynamicContext, string) => {
    const { formElement } = dynamicContext.currentContext;

    let parent = formElement;
    if (formElement.nodeType === Node.TEXT_NODE) parent = formElement.parentNode;

    const foreElement = parent.closest('fx-fore');
    if (foreElement.hasAttribute(string)) return foreElement.getAttribute(string);
    return null;
  },
);

function buildTree(tree, data) {
  if (!data) return;
  if (data.nodeType !== Node.ELEMENT_NODE) return;

  const details = document.createElement('details');
  details.setAttribute('data-path', data.nodeName);
  const summary = document.createElement('summary');

  let display = ` <${data.nodeName}`;
  Array.from(data.attributes).forEach(attr => {
    display += ` ${attr.nodeName}="${attr.nodeValue}"`;
  });

  if (
    data.firstChild &&
    data.firstChild.nodeType === Node.TEXT_NODE &&
    data.firstChild.data.trim() !== ''
  ) {
    const contents = data.firstChild.nodeValue;
    display += `>${contents}</${data.nodeName}>`;
  } else {
    display += '>';
  }

  summary.textContent = display;
  details.appendChild(summary);

  if (data.childElementCount !== 0) {
    details.setAttribute('open', 'open');
    Array.from(data.children).forEach(child => buildTree(details, child));
  } else {
    summary.setAttribute('style', 'list-style:none;');
  }

  tree.appendChild(details);
}

registerCustomXPathFunction(
  { namespaceURI: XFORMS_NAMESPACE_URI, localName: 'logtree' },
  ['xs:string?'],
  'element()?',
  (dynamicContext, string) => {
    const { formElement } = dynamicContext.currentContext;
    const instanceEl = resolveId(string, formElement, 'fx-instance');
    if (!instanceEl) return null;

    const treeDiv = document.createElement('div');
    treeDiv.setAttribute('class', 'logtree');

    const form = dynamicContext.currentContext.formElement;
    const logtree = form.querySelector('.logtree');
    if (logtree) logtree.parentNode.removeChild(logtree);

    buildTree(treeDiv, instanceEl.getDefaultContext());
    form.appendChild(treeDiv);

    return null;
  },
);

/** the instance element `instance(id)` stands for on a page */
function pageInstance(formElement, id) {
  let caller = formElement || null;
  if (caller && caller.nodeType === Node.TEXT_NODE) caller = caller.parentNode;

  const fore =
    (caller && typeof caller.getOwnerForm === 'function' && caller.getOwnerForm()) ||
    _getOwningFore(caller) ||
    null;

  if (!fore) return null;

  const modelEl =
    (typeof fore.getModel === 'function' && fore.getModel()) ||
    fore.shadowRoot?.querySelector?.('fx-model') ||
    fore.querySelector?.('fx-model') ||
    null;

  if (!modelEl) return null;

  let instEl = typeof modelEl.getInstance === 'function' ? modelEl.getInstance(id) : null;

  if (!instEl) {
    if (id === 'default') {
      instEl =
        modelEl.querySelector?.('fx-instance:not([id])') ||
        modelEl.querySelector?.("fx-instance[id='default']") ||
        modelEl.querySelector?.('fx-instance') ||
        null;
    } else {
      instEl =
        resolveId(id, caller, 'fx-instance') ||
        modelEl.querySelector?.(`#${CSS.escape(id)}`) ||
        modelEl.querySelector?.(`fx-instance[id="${id}"]`) ||
        null;
    }
  }

  return instEl;
}

registerCustomXPathFunction(
  { namespaceURI: XFORMS_NAMESPACE_URI, localName: 'event' },
  ['xs:string?'],
  'item()?',
  (dynamicContext, arg) => {
    if (!arg) return null;

    for (
      let ancestor = dynamicContext.currentContext.formElement;
      ancestor;
      ancestor = ancestor.parentNode
    ) {
      if (!ancestor.currentEvent) continue;

      if (
        ancestor.currentEvent.detail &&
        typeof ancestor.currentEvent.detail === 'object' &&
        arg in ancestor.currentEvent.detail
      ) {
        return ancestor.currentEvent.detail[arg];
      }

      if (arg.includes('.')) return _propertyLookup(ancestor.currentEvent, arg);

      return ancestor.currentEvent[arg] || null;
    }

    return null;
  },
);

function _propertyLookup(obj, path) {
  const parts = path.split('.');
  if (parts.length === 1) return obj[parts[0]];
  return _propertyLookup(obj[parts[0]], parts.slice(1).join('.'));
}

/** `index(id)` within an expression */
function pageIndexOfRepeat(formElement, id) {
  const repeat = resolveId(id, formElement, 'fx-repeat');
  if (!repeat) return 1;

  const attr = repeat.getAttribute('index');
  const attrNum = Number(attr);
  if (Number.isFinite(attrNum) && attrNum > 0) return attrNum;

  const propNum = Number(repeat.index);
  if (Number.isFinite(propNum) && propNum > 0) return propNum;

  return 1;
}

/** where `$name` comes from: an instance of that name or an `fx-var` (or injected value) */
function pageVariableSource(formElement, name, variables) {
  const scoped = XPathUtil.getVariableScope(formElement)?.get(name);
  const variable = scoped?.nodeName === 'FX-VAR' ? scoped : null;
  const explicit = Object.prototype.hasOwnProperty.call(variables, name);

  // $default and $<instance-id>: implicit, or the fx-var Fore generates for them
  const isInstance =
    !explicit &&
    (!scoped ||
      variable?.getAttribute('data-generated') === 'instance-var' ||
      (name === 'default' &&
        /^instance\s*\(\s*(?:(['"])default\1)?\s*\)$/.test(variable?.getAttribute('value') ?? '')));
  if (isInstance) return { isInstance };

  let value = explicit ? variables[name] : scoped;
  // an fx-var passes its converted value around, the lens nodes are in the raw result
  if (variable && (!explicit || value === variable._value)) value = variable._rawValues;
  return { isInstance, value };
}

/**
 * The evaluation context of an element of a page.
 *
 * @param {*} formElement the element (or attribute or text node) the expression belongs to
 * @returns {import('./model/evaluation-context.js').EvaluationContext}
 */
function pageEvaluationContext(formElement) {
  return {
    isEvaluationContext: true,
    element: formElement,
    get xpathDebug() {
      return _getOwningFore(formElement)?.hasAttribute?.('xpath-debug') ?? false;
    },
    instance: id => _getInstanceFromFormElement(formElement, id),
    instanceForFunction: id => pageInstance(formElement, id),
    instanceIdOf: expr => XPathUtil.getInstanceId(expr, formElement),
    variables: () => getVariablesInScope(formElement),
    variableSource: (name, variables) => pageVariableSource(formElement, name, variables),
    namespaceResolver: (expr, contextNode) =>
      createNamespaceResolverForNode(expr, contextNode, formElement),
    repeatIndex: id => resolveRepeatIndex(id, formElement),
    indexOfRepeat: id => pageIndexOfRepeat(formElement, id),
    contextItem: id => pageContextItem(formElement, id),
    reportError(expr, message) {
      formElement?.dispatchEvent?.(
        new CustomEvent('error', {
          composed: false,
          bubbles: true,
          detail: { origin: formElement, message, expr, level: 'Error' },
        }),
      );
    },
    get xmlSerializer() {
      return new XMLSerializer();
    },
    parseXml: source => new DOMParser().parseFromString(source, 'application/xml'),
    location: () => window.location.href,
    now: () => new Date(),
  };
}

registerPageAdapter(pageEvaluationContext);
