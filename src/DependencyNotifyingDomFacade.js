import { getBucketsForNode } from 'fontoxpath';

// the DOM's number, spelled out: the facade also has to work where there is no global `Node`
const ATTRIBUTE_NODE = 2;

/**
 * The attributes of an element with a local name, whatever their prefix or namespace: the bucket of
 * the XPath engine does not say which one is meant, it tells them apart itself.
 */
function attributesNamed(element, localName) {
  // a DOM without getAttributeNames(), eg. slimdom under a model without a page
  if (!element.getAttributeNames) {
    return Array.from(element.attributes).filter(attribute => attribute.localName === localName);
  }
  const suffix = `:${localName}`;
  const names = element
    .getAttributeNames()
    .filter(name => name === localName || name.endsWith(suffix));
  // two namespaces can share a qualified name, by which only the first of them is found
  if (new Set(names).size !== names.length) return Array.from(element.attributes);
  return names.map(name => element.getAttributeNode(name));
}

/**
 * A DomFacade that will intercept any and all accesses to _nodes_ from an XPath. Basically the same
 * as the `depends` function, but less explicit and will automatically be called for any node that
 * will be touched in the XPath.
 *
 * It reads from the live DOM. JSON data is evaluated by the lookup code in xpath-evaluation.js,
 * which does not go through a facade.
 *
 * Maybe some more granularity is better. Maybe only notify a node's attributes are touched?
 *
 */
export class DependencyNotifyingDomFacade {
  /**
   * @param  onNodeTouched - onNodeTouched A function what will be executed whenever a node is 'touched' by the XPath
   * @param  {{touchOrigin?: boolean}} [options] `touchOrigin`: also report the node a step starts from, not just what it
   * returns. A first child, a sibling, the list of children or an attribute that is not there yet depend on the node
   * they are read from; without it, adding one is not noticed by a read that returned something else (or nothing).
   * Off by default: ref bindings resolve a ModelItem for every touched node, so this creates ModelItems for the
   * parents of everything they read. Meant for consumers that only compare nodes (template expressions).
   * `onChildrenRead`: called with every node whose list of children (or attributes) the expression
   * reads, whether it returned something or not. Adding or removing a child changes what is read.
   * `touchEmpty`: report a node without children whose children are asked for. Its value is empty, and nothing else
   * says that this was read from it - eg. if it is the context node of the expression.
   */
  constructor(onNodeTouched, options = {}) {
    this._onNodeTouched = onNodeTouched;
    this._touchOrigin = !!options.touchOrigin;
    this._touchEmpty = !!options.touchEmpty;
    this._onChildrenRead = options.onChildrenRead;
  }

  _readsChildrenOf(node) {
    this._onChildrenRead?.(node);
    if (this._touchOrigin || (this._touchEmpty && !node.firstChild)) this._onNodeTouched(node);
  }

  /**
   * Node identity/shape reads. Not treated as data dependencies — no notification.
   */
  getNodeType(node) {
    return node.nodeType;
  }

  getNodeName(node) {
    return node.nodeName;
  }

  getNodeValue(node) {
    this._onNodeTouched(node);
    return node.nodeValue;
  }

  getChildren(node) {
    return this.getChildNodes(node);
  }

  getChildNodeCount(node) {
    this._onChildrenRead?.(node);
    return node.childNodes.length;
  }

  /**
   * Get all attributes of this element.
   * The bucket can be used to narrow down which attributes should be retrieved.
   *
   * The XPath engine asks for an attribute step by name with the bucket `name-<local name>`. Handing
   * out only those spares copying all attributes, which is slow on the browser's DOM.
   *
   * @param  node -
   * @param  {string} [bucket]
   */
  getAllAttributes(node, bucket) {
    this._onChildrenRead?.(node);
    this._onNodeTouched(node); // <== Important!
    if (bucket?.startsWith('name-')) return attributesNamed(node, bucket.slice('name-'.length));
    return Array.from(node.attributes);
  }

  /**
   * Get the value of specified attribute of this element.
   *
   * @param  node -
   * @param  attributeName -
   */
  getAttribute(node, attributeName) {
    this._onChildrenRead?.(node);
    const attr = node.getAttributeNode(attributeName);
    // without the attribute, depend on the element: the attribute may be added
    if (attr || this._touchOrigin) this._onNodeTouched(attr ?? node);
    return attr?.value ?? null;
  }

  /**
   * Get all child nodes of this element.
   * The bucket can be used to narrow down which child nodes should be retrieved.
   *
   * @param  node -
   * @param  bucket - The bucket that matches the attribute that will be used.
   */
  getChildNodes(node, bucket) {
    // the list of children changes when one is added, moved or removed
    this._readsChildrenOf(node);
    const matchingNodes = Array.from(node.childNodes).filter(
      childNode => !bucket || getBucketsForNode(childNode).includes(bucket),
    );
    matchingNodes.forEach(matchingNode => this._onNodeTouched(matchingNode));
    return matchingNodes;
  }

  /**
   * Get the data of this node.
   *
   * @param  node -
   */
  getData(node) {
    if (node.nodeType === ATTRIBUTE_NODE) {
      this._onNodeTouched(node);
      return node.value;
    }
    // Text node (a detached one has no parent to depend on)
    if (node.parentNode) this._onNodeTouched(node.parentNode);
    return node.data;
  }

  /**
   * Get the first child of this element.
   * An implementation of IDomFacade is free to interpret the bucket to skip returning nodes that do not match the bucket, or use this information to its advantage.
   *
   * @param  node -
   * @param  bucket - The bucket that matches the attribute that will be used.
   */
  getFirstChild(node, bucket) {
    this._readsChildrenOf(node);
    for (const child of node.childNodes) {
      if (!bucket || getBucketsForNode(child).includes(bucket)) {
        this._onNodeTouched(child);
        return child;
      }
    }
    return null;
  }

  /**
   * Get the last child of this element.
   * An implementation of IDomFacade is free to interpret the bucket to skip returning nodes that do not match the bucket, or use this information to its advantage.
   *
   * @param  node -
   * @param  bucket - The bucket that matches the attribute that will be used.
   */
  getLastChild(node, bucket) {
    this._onChildrenRead?.(node);
    if (this._touchOrigin) this._onNodeTouched(node);
    const children = Array.from(node.childNodes).filter(
      child => !bucket || getBucketsForNode(child).includes(bucket),
    );
    const last = children[children.length - 1];
    if (last) this._onNodeTouched(last);
    return last || null;
  }

  /**
   * Get the next sibling of this node
   * An implementation of IDomFacade is free to interpret the bucket to skip returning nodes that do not match the bucket, or use this information to its advantage.
   *
   * @param  node -
   * @param  bucket - The bucket that matches the nextSibling that is requested.
   */
  getNextSibling(node, bucket) {
    // siblings are the children of the parent
    if (node.parentNode) this._onChildrenRead?.(node.parentNode);
    if (this._touchOrigin && node.parentNode) this._onNodeTouched(node.parentNode);
    for (let sibling = node.nextSibling; sibling; sibling = sibling.nextSibling) {
      if (bucket && !getBucketsForNode(sibling).includes(bucket)) {
        // eslint-disable-next-line no-continue
        continue;
      }
      this._onNodeTouched(sibling);
      return sibling;
    }
    return null;
  }

  /**
   * Get the parent of this element.
   * An implementation of IDomFacade is free to interpret the bucket to skip returning nodes that do not match the bucket, or use this information to its advantage.
   *
   * @param  node - the starting node
   */
  getParentNode(node) {
    // Deliberately not notifying: navigating up must not register a dependency on the parent.
    // an attribute has no parentNode: its parent is the element it belongs to
    return node.nodeType === ATTRIBUTE_NODE ? node.ownerElement : node.parentNode;
  }

  /**
   * Get the previous sibling of this element.
   * An implementation of IDomFacade is free to interpret the bucket to skip returning nodes that do not match the bucket, or use this information to its advantage.
   *
   * @param  node -
   * @param  bucket - The bucket that matches the attribute that will be used.
   */
  getPreviousSibling(node, bucket) {
    if (node.parentNode) this._onChildrenRead?.(node.parentNode);
    if (this._touchOrigin && node.parentNode) this._onNodeTouched(node.parentNode);
    for (let sibling = node.previousSibling; sibling; sibling = sibling.previousSibling) {
      // eslint-disable-next-line no-continue
      if (bucket && !getBucketsForNode(sibling).includes(bucket)) continue;
      this._onNodeTouched(sibling);
      return sibling;
    }
    return null;
  }
}
