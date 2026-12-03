/**
 * Indents the children of `element`, recursively. Mixed content is left as it is, as any added
 * whitespace would become part of the text.
 *
 * @param {Element} element
 * @param {number} depth nesting level of `element`
 */
function indent(element, depth) {
  const children = Array.from(element.childNodes);
  const isText = node =>
    node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE;
  const content = children.filter(node => !isText(node) || node.data.trim() !== '');

  if (content.every(isText)) {
    content
      .filter(node => node.nodeType === Node.TEXT_NODE)
      .forEach(node => {
        node.data = node.data.trim().replace(/\s+/g, ' ');
      });
    return;
  }
  if (content.some(isText)) return;

  const doc = element.ownerDocument;
  const lineBreak = level => doc.createTextNode(`\n${'  '.repeat(level)}`);
  children.filter(isText).forEach(node => node.remove());
  content.forEach(node => {
    element.insertBefore(lineBreak(depth + 1), node);
    if (node.nodeType === Node.ELEMENT_NODE) indent(node, depth + 1);
  });
  element.appendChild(lineBreak(depth));
}

/**
 * Pretty-prints serialized XML. Returns the input unchanged if it cannot be parsed.
 *
 * @param {string} source
 * @returns {string}
 */
export function prettifyXml(source) {
  const doc = new DOMParser().parseFromString(source, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return source;
  indent(doc.documentElement, 0);
  return new XMLSerializer().serializeToString(doc.documentElement);
}
