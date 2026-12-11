import { CDATA_SECTION_NODE, ELEMENT_NODE, TEXT_NODE } from './node-types.js';

/**
 * Clears a node in place to get a 'clean' template: the structure is kept, text and attribute
 * values are gone. Namespace declarations are left alone.
 *
 * @param {Node} node
 * @returns {Node} the same node
 */
export function emptied(node) {
  if (node.nodeType !== ELEMENT_NODE) return node;
  Array.from(node.attributes)
    .filter(attr => attr.namespaceURI !== 'http://www.w3.org/2000/xmlns/')
    .forEach(attr => {
      attr.value = '';
    });
  Array.from(node.childNodes).forEach(child => {
    if (child.nodeType === TEXT_NODE || child.nodeType === CDATA_SECTION_NODE) child.remove();
    else emptied(child);
  });
  return node;
}

/**
 * The same shape of JSON with an empty string for every value.
 *
 * @param {*} value
 * @returns {*}
 */
export function emptiedJson(value) {
  if (Array.isArray(value)) return value.map(emptiedJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, member]) => [key, emptiedJson(member)]),
    );
  }
  return '';
}
