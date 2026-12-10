import { ATTRIBUTE_NODE } from './node-types.js';

const isRelevantNode = (model, node, { attributesEmpty }) => {
  // empty attributes are left out, as most XML languages do not expect them
  if (node.nodeType === ATTRIBUTE_NODE && node.nodeValue === '' && !attributesEmpty) return false;
  const item = model.getModelItem(node);
  return !item || !!item.relevant;
};

/**
 * The data to send without the nodes which are not relevant, null if none is.
 *
 * @param {{getModelItem: Function}} model
 * @param {Node} node
 * @param {'remove'|'keep'|'empty'} nonrelevant what happens to the nodes which are not relevant
 * @returns {Node|null}
 */
export function relevantCopy(model, node, nonrelevant) {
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
