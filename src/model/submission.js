/**
 * Submissions of a model without a page: serialize the relevant data, hand it to an injected
 * adapter, apply the answer.
 *
 * @typedef {Object} SubmissionDefinition
 * @property {string} [ref] selects the data to send, default: the root of the default instance
 * @property {string} resource the address, `{expr}` parts are replaced by their value. `#echo` answers
 *   with what was sent, `localStore:key` uses `storage`
 * @property {string} [method] `get`, `post`, `put`, `delete`, `head`, `urlencoded-post`; default `get`
 * @property {string} [serialization] `none`: nothing is sent
 * @property {'remove'|'keep'|'empty'} [nonrelevant] what happens to nonrelevant nodes, default `remove`
 * @property {'true'|'false'} [validate] default `true`: only the data sent has to be valid, but not for `get`
 * @property {Object<string, string>} [headers] header names with expressions yielding their value
 * @property {'instance'|'none'|'redirect'} [replace] what the answer does, default `none`. Other
 *   kinds change the page, which there is none of
 * @property {string} [instance] the instance `replace: 'instance'` replaces, default: the default
 * @property {string} [targetref] replace the node it selects in that instance by the answer's root
 * @property {string} [into] append the answer's root to the node it selects
 * @property {import('./actions.js').ActionDefinition[]} [done] actions run after an answer
 * @property {import('./actions.js').ActionDefinition[]} [error] actions run if the submission failed,
 *   with `status` and `message` as variables
 *
 * The adapters are options of `createModel()`:
 * - `http({url, method, headers, body})` answers `{status, headers, body}` with lower-case header
 *   names and a string body. `httpFromFetch(fetch)` makes one of those.
 * - `storage` has `getItem`, `setItem` and `removeItem`, as `localStorage`.
 * - `xmlDom.parseXml(text)` and `xmlDom.serialize(node)`; a browser needs neither.
 */
import { evaluateXPath, evaluateXPathToString } from './xpath.js';
import { ATTRIBUTE_NODE, DOCUMENT_NODE, ELEMENT_NODE } from './node-types.js';

const METHODS = ['get', 'put', 'post', 'delete', 'head', 'urlencoded-post', 'consume'];

/**
 * An `http` adapter from a function like `fetch`.
 *
 * @param {typeof fetch} fetchFunction
 */
export function httpFromFetch(fetchFunction) {
  return async ({ url, method, headers, body }) => {
    const response = await fetchFunction(url, { method, headers, body });
    return {
      status: response.status,
      headers: Object.fromEntries(Array.from(response.headers, ([k, v]) => [k.toLowerCase(), v])),
      body: await response.text(),
    };
  };
}

const failed = (status, message) => ({
  ok: false,
  replaced: false,
  detail: { status, message },
});

function xmlTools(model) {
  const { xmlDom = {} } = model._options;
  return {
    parse(text) {
      if (xmlDom.parseXml) return xmlDom.parseXml(text);
      if (typeof DOMParser !== 'undefined')
        return new DOMParser().parseFromString(text, 'application/xml');
      throw new Error('xmlDom.parseXml() is missing');
    },
    serialize(node) {
      if (xmlDom.serialize) return xmlDom.serialize(node);
      if (typeof XMLSerializer !== 'undefined') return new XMLSerializer().serializeToString(node);
      throw new Error('xmlDom.serialize() is missing');
    },
  };
}

const isRelevantNode = (model, node, { attributesEmpty }) => {
  // empty attributes are left out, as most XML languages do not expect them
  if (node.nodeType === ATTRIBUTE_NODE && node.nodeValue === '' && !attributesEmpty) return false;
  const item = model.getModelItem(node);
  return !item || !!item.relevant;
};

/** the data to send without the nodes which are not relevant, null if none is */
function relevantCopy(model, node, nonrelevant) {
  if (nonrelevant === 'keep') return node;
  if (!isRelevantNode(model, node, { attributesEmpty: true })) return null;
  const filter = (from, into) => {
    Array.from(from.childNodes).forEach(child => {
      if (!isRelevantNode(model, child, { attributesEmpty: true })) return;
      const copy = child.cloneNode(false);
      into.appendChild(copy);
      Array.from(child.attributes ?? []).forEach(attr => {
        if (isRelevantNode(model, attr, {})) copy.setAttribute(attr.nodeName, attr.value);
        else if (nonrelevant === 'empty') copy.setAttribute(attr.nodeName, '');
        else copy.removeAttribute(attr.nodeName);
      });
      filter(child, copy);
    });
    return into;
  };
  if (node.children.length === 0 && node.attributes.length === 0) return node;
  const root = node.cloneNode(false);
  // of the root's own attributes only those which are not relevant are touched
  Array.from(node.attributes).forEach(attr => {
    if (model.getModelItem(attr)?.relevant !== false) return;
    const copy = root.getAttributeNodeNS(attr.namespaceURI, attr.localName);
    if (nonrelevant === 'empty') copy.value = '';
    else root.removeAttributeNode(copy);
  });
  return filter(node, root);
}

function urlencoded(node) {
  const params = new URLSearchParams();
  if (node?.nodeType === ELEMENT_NODE) {
    Array.from(node.children).forEach(child => params.append(child.localName, child.textContent));
  } else if (node?.__jsonlens__ && node.value && typeof node.value === 'object') {
    Object.entries(node.value).forEach(([name, value]) =>
      params.append(name, value === null || value === undefined ? '' : String(value)),
    );
  }
  return params.toString();
}

function contentTypeOf(instance, method) {
  if (method === 'urlencoded-post') return 'application/x-www-form-urlencoded; charset=UTF-8';
  return instance.type === 'json' ? 'application/json' : 'application/xml; charset=UTF-8';
}

/** the answer as data: a document, JSON or text */
function parseAnswer(model, body, contentType) {
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  if (type.endsWith('/xml') || type.endsWith('+xml')) return xmlTools(model).parse(body);
  if (type.endsWith('/json') || type.endsWith('+json')) return JSON.parse(body);
  return body;
}

function replaceBy(model, definition, data, context) {
  const kind = definition.replace ?? 'none';
  if (kind === 'none') return false;
  if (kind === 'redirect') {
    model._effects.push({ type: 'load', url: String(data) });
    return false;
  }
  if (kind !== 'instance') {
    throw new Error(`replace="${kind}" changes a page: there is none`);
  }
  const id = definition.instance ?? 'default';
  const instance = model.getInstance(id);
  if (!instance) throw new Error(`target instance not found: ${id}`);
  if (definition.targetref || definition.into) {
    if (instance.type === 'json') throw new Error('targetref and into are not supported for JSON');
    if (data?.nodeType !== DOCUMENT_NODE) throw new Error('the answer is no XML');
    const root = instance.getDefaultContext();
    const expr = definition.targetref ?? definition.into;
    const { scope } = model._resolve(expr, context);
    const [target] = evaluateXPath(expr, root, scope);
    if (!target) throw new Error(`'${expr}' selects nothing`);
    const copy = target.ownerDocument.importNode(data.documentElement, true);
    if (definition.targetref) target.parentNode.replaceChild(copy, target);
    else target.appendChild(copy);
    model.structureChanged();
    return true;
  }
  const fits =
    instance.type === 'json'
      ? data?.nodeType === undefined && typeof data === 'object'
      : data?.nodeType === DOCUMENT_NODE;
  if (!fits) throw new Error(`the answer does not fit instance '${id}'`);
  model._replaceInstance(id, data);
  return true;
}

/**
 * Sends a submission and applies the answer to the data; the model is not updated.
 *
 * @param {Object} model
 * @param {SubmissionDefinition} definition
 * @param {{context?: Node|object, detail?: Object, resource?: string}} [call]
 * @returns {Promise<{ok: boolean, replaced: boolean, detail: Object}>} `replaced`: the data changed
 */
export async function submitData(model, definition, { context = null, resource } = {}) {
  try {
    const method = (definition.method ?? 'get').toLowerCase();
    if (!METHODS.includes(method)) return failed(0, `Unknown method ${method}`);

    const ref = definition.ref ?? '.';
    const [data] = model.select(ref, context);
    if (!data) return failed(0, `'${ref}' selects nothing`);
    const { instance } = model._resolve(ref, context);

    if ((definition.validate ?? 'true') !== 'false' && method !== 'get') {
      // only the data sent has to be valid, JSON is validated as a whole
      if (!model.validateItems(data.nodeType ? data : null)) {
        return failed(0, 'validation failed');
      }
    }

    const template = resource ?? definition.resource ?? definition.url;
    if (!template) return failed(0, 'the submission has no resource');
    const url = String(template).replace(/\{([^}]*)\}/g, (_match, expr) => {
      const { context: start, scope } = model._resolve(expr, context);
      return evaluateXPathToString(expr, start, scope);
    });

    let body;
    if (definition.serialization !== 'none' && method !== 'get') {
      if (data.__jsonlens__) {
        body = method === 'urlencoded-post' ? urlencoded(data) : JSON.stringify(data.value);
      } else {
        const sent = relevantCopy(model, data, definition.nonrelevant ?? 'remove');
        if (!sent) return failed(0, 'nothing relevant to submit');
        body = method === 'urlencoded-post' ? urlencoded(sent) : xmlTools(model).serialize(sent);
      }
    }

    const headers = { 'content-type': contentTypeOf(instance, method) };
    Object.entries(definition.headers ?? {}).forEach(([name, expr]) => {
      const { context: start, scope } = model._resolve(expr, context);
      headers[name.toLowerCase()] = evaluateXPathToString(expr, start, scope);
    });

    let answer;
    if (url.startsWith('#echo')) {
      answer = {
        status: 200,
        headers: { 'content-type': headers['content-type'] },
        body: body ?? '',
      };
    } else if (url.startsWith('localStore:')) {
      const { storage } = model._options;
      if (!storage) return failed(500, 'no storage given');
      const key = url.slice('localStore:'.length);
      if (method === 'get' || method === 'consume') {
        const stored = storage.getItem(key);
        if (stored === null || stored === undefined) {
          return failed(400, `Error reading key ${key} from storage`);
        }
        if (method === 'consume') storage.removeItem(key);
        answer = {
          status: 200,
          headers: { 'content-type': contentTypeOf(instance, 'get') },
          body: stored,
        };
      } else if (method === 'delete') {
        storage.removeItem(key);
        answer = { status: 200, headers: {}, body: '' };
      } else {
        storage.setItem(key, body ?? '');
        answer = { status: 200, headers: {}, body: '' };
      }
    } else {
      const { http } = model._options;
      if (!http) return failed(500, 'no http adapter given');
      answer = await http({
        url,
        method: method === 'urlencoded-post' ? 'POST' : method.toUpperCase(),
        headers,
        body,
      });
    }

    if (answer.status >= 400 || answer.status < 200) {
      return failed(answer.status, `Error during submit ${definition.id ?? ''}`.trim());
    }
    let replaced = false;
    if ((definition.replace ?? 'none') !== 'none') {
      const parsed = parseAnswer(model, answer.body ?? '', answer.headers?.['content-type']);
      replaced = replaceBy(model, definition, parsed, context);
    }
    return { ok: true, replaced, detail: { status: answer.status, message: '' } };
  } catch (error) {
    return failed(500, error.message);
  }
}
