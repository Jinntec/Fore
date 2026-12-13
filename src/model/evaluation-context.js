/**
 * What an XPath expression needs from its surroundings.
 *
 * @typedef {Object} EvaluationContext
 * @property {true} isEvaluationContext
 * @property {*} element the page element behind the context, undefined without a page
 * @property {(id: string) => Object|null} instance the instance a lookup like `instance('id')?a` starts at
 * @property {(id: string) => Object|null} instanceForFunction the instance `instance('id')` returns
 * @property {(expr: string) => string|null} instanceIdOf the instance an expression refers to
 * @property {() => Object} variables the variables in scope, by name
 * @property {(name: string, variables: Object) => {isInstance: boolean, value?: *}} variableSource
 *   where `$name` comes from: an instance of the same name, or a value
 * @property {(expr: string, contextNode: *) => Function|null} namespaceResolver
 * @property {(repeatId: string) => number|null} repeatIndex for expressions that are just `index('id')`
 * @property {(repeatId: string) => number} indexOfRepeat for `index('id')` within an expression
 * @property {(id?: string) => *} contextItem what `context()` returns
 * @property {boolean} [xpathDebug] Enable detailed FontoXPath traces in evaluateXPath.
 * @property {(expr: string, message: string) => void} reportError
 * @property {Object} [xmlSerializer] for `serialize()`
 * @property {(source: string) => Document} parseXml
 * @property {() => string|null} location the address `uri()` and friends read
 * @property {() => Date} now
 */
import { evaluateXPathToStrings, parseScript } from 'fontoxpath';

import { wrapJson } from '../json/JSONNode.js';

let pageAdapter = null;

/**
 * Lets the page say how a scope that is not an evaluation context (an element, as a rule) is turned
 * into one.
 *
 * @param {(scope: *) => EvaluationContext} adapter
 */
export function registerPageAdapter(adapter) {
  pageAdapter = adapter;
}

/** @returns {EvaluationContext} */
export function contextOf(scope) {
  if (scope?.isEvaluationContext) return scope;
  if (!pageAdapter) {
    throw new Error('Without a page, XPath needs an evaluation context: createEvaluationContext()');
  }
  return pageAdapter(scope);
}

const queryX = prefix => (prefix === 'xqx' ? 'http://www.w3.org/2005/XQueryX' : undefined);
const instanceReferencesByQuery = new Map();
let parserDocument;

/**
 * @param {string} expr
 * @param {() => Document} createDocument an empty XML document, needed once to parse expressions
 * @returns {string[]} the ids the `instance('id')` calls of the expression name
 */
export function findInstanceReferences(expr, createDocument) {
  if (!expr.includes('instance')) return [];
  if (instanceReferencesByQuery.has(expr)) return instanceReferencesByQuery.get(expr);

  parserDocument ??= createDocument();
  const references = evaluateXPathToStrings(
    `descendant::xqx:functionCallExpr
      [xqx:functionName = "instance"]
      /xqx:arguments
      /xqx:stringConstantExpr
      /xqx:value`,
    parseScript(expr, {}, parserDocument),
    null,
    {},
    { namespaceResolver: queryX },
  );

  instanceReferencesByQuery.set(expr, references);
  return references;
}

const XHTML = 'http://www.w3.org/1999/xhtml';

/**
 * A context in which further variables are in scope.
 *
 * @param {EvaluationContext} context
 * @param {Object} variables by name
 * @returns {EvaluationContext}
 */
export function withVariables(context, variables) {
  return Object.assign(Object.create(context), {
    variables: () => ({ ...context.variables(), ...variables }),
    variableSource: (name, explicit) => context.variableSource(name, { ...variables, ...explicit }),
  });
}

/**
 * The data of one instance without a page, as far as evaluating and computing need it.
 *
 * @param {string} id
 * @param {{xml?: Node, json?: *, type?: string, xpathDefaultNamespace?: string}} definition
 */
export function instanceRecord(id, definition) {
  if (definition.isInstanceRecord) return definition;
  const isJson = definition.json !== undefined;
  const data = isJson ? definition.json : definition.xml;
  const record = {
    isInstanceRecord: true,
    id,
    type: isJson ? 'json' : (definition.type ?? 'xml'),
    xpathDefaultNamespace: definition.xpathDefaultNamespace,
    _instanceData: data,
    nodeset: isJson ? wrapJson(data, null, null, id) : data,
    getInstanceData: () => record._instanceData,
    /** the root element or lens */
    getDefaultContext: () =>
      isJson ? record.nodeset : (record._instanceData.documentElement ?? record._instanceData),
    /** swaps the data for new data of the same kind: an XML document, or JSON */
    replaceData(next) {
      record._instanceData = next;
      record.nodeset = isJson ? wrapJson(next, null, null, id) : next;
    },
  };
  return record;
}

/**
 * An evaluation context for a model that runs without a page.
 *
 * @param {Object} options
 * @param {Object<string, {xml?: Node, json?: *, type?: string, xpathDefaultNamespace?: string}>}
 *   options.instances by id. The XML DOM is the caller's choice.
 * @param {string} [options.instanceId] the instance relative expressions belong to
 * @param {Object} [options.variables] in addition to `$default` and `$<instance id>`
 * @param {Object<string, string>} [options.namespaces] by prefix
 * @param {string} [options.defaultNamespace] of unprefixed element names
 * @param {Object<string, number>} [options.repeatIndexes] by repeat id
 * @param {*} [options.contextItem] what `context()` returns
 * @param {{parseXml?: (source: string) => Document, createDocument?: () => Document,
 *   xmlSerializer?: Object}} [options.xmlDom] needed for `parse()`, `serialize()` and for
 *   expressions naming instances
 * @param {string} [options.location] the address `uri()` and friends read
 * @param {() => Date} [options.now]
 * @param {boolean} [options.xpathDebug] Enable detailed XPath error traces.
 * @param {(error: {expr: string, message: string}) => void} [options.onError]
 * @returns {EvaluationContext & {errors: {expr: string, message: string}[]}}
 */
export function createEvaluationContext({
  instances = {},
  instanceId = 'default',
  variables = {},
  namespaces = {},
  defaultNamespace = '',
  repeatIndexes = {},
  contextItem = null,
  xmlDom = {},
  location = null,
  now = () => new Date(),
  xpathDebug = false,
  onError,
} = {}) {
  const records = new Map(
    Object.entries(instances).map(([id, definition]) => [id, instanceRecord(id, definition)]),
  );
  // as on a page, the first instance is the default instance, whatever its id
  const [first] = records.values();
  if (first && !records.has('default')) records.set('default', first);
  const instance = id => records.get(id) ?? null;
  const index = id => repeatIndexes[id] ?? 1;
  const createDocument = () => {
    if (!xmlDom.createDocument) throw new Error('xmlDom.createDocument() is missing');
    return xmlDom.createDocument();
  };

  /** the root element or lens of each instance, as `$default` and `$<id>` see it */
  const instanceVariables = () =>
    Object.fromEntries(
      [...records].map(([id, record]) => [
        id,
        record.type === 'json' ? record.getInstanceData() : record.getDefaultContext(),
      ]),
    );

  const context = {
    isEvaluationContext: true,
    element: undefined,
    xpathDebug,
    errors: [],
    instance,
    instanceForFunction: instance,
    instanceIdOf(expr) {
      const named = String(expr ?? '').match(/^(?:instance\(\s*(['"])(.*?)\1\s*\)|\$([\w.-]+))/);
      const id = named?.[2] ?? named?.[3];
      return id && records.has(id) ? id : instanceId;
    },
    variables: () => ({ ...instanceVariables(), ...variables }),
    variableSource(name, explicit) {
      if (Object.hasOwn(explicit, name)) return { isInstance: false, value: explicit[name] };
      if (Object.hasOwn(variables, name)) return { isInstance: false, value: variables[name] };
      return { isInstance: true };
    },
    namespaceResolver(expr) {
      const referenced = expr.includes('instance(')
        ? findInstanceReferences(expr, createDocument)
        : [];
      const ids = referenced.length ? referenced : [instanceId];
      const only = ids.length === 1 ? instance(ids[0]) : null;
      const unprefixed =
        only?.xpathDefaultNamespace ?? (only?.type === 'html' ? XHTML : defaultNamespace);
      return prefix => (prefix ? namespaces[prefix] : unprefixed);
    },
    repeatIndex: index,
    indexOfRepeat: index,
    contextItem: () => contextItem,
    reportError(expr, message) {
      const error = { expr, message };
      context.errors.push(error);
      onError?.(error);
    },
    xmlSerializer: xmlDom.xmlSerializer,
    parseXml(source) {
      if (!xmlDom.parseXml) throw new Error('xmlDom.parseXml() is missing');
      return xmlDom.parseXml(source);
    },
    location: () => location,
    now,
  };
  return context;
}
