/**
 * What goes wrong when an action is refused, in words. The model without a page reports these in its
 * `errors`, a page in its `error` events: the same action says the same on both.
 */

/** @param {string} expr the expression the data was selected with */
export const readonlyMessage = (expr, change = 'written to') =>
  `'${expr}' is readonly and cannot be ${change}`;

export const nothingToInsert = ref => `nothing to insert for '${ref}'`;

export const selectsNoArray = ref => `'${ref}' selects no array`;

export const selectsNoPlace = ref => `'${ref}' selects no place to insert at`;

export const NEXT_TO_ATTRIBUTE = 'nodes cannot be inserted next to an attribute';
export const NOT_AN_ELEMENT = 'referenced item is not an element';
export const parentNotAnElement = parent => `parent '${parent}' does not select an element`;
export const invalidElementName = name => `'${name}' is not a valid element name`;
export const INTO_TEMPLATE =
  'cannot insert into a <template> element; its content is not addressable by XPath';
