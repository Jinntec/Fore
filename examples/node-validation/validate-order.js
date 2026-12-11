// Second-level validation on a server: the rules of an order form, run on the data a client sent.
// The model is the same one the form's page uses, without the page.
import * as slimdom from 'slimdom';

import { createModel } from '../../src/model/index.js';

const xmlDom = {
  createDocument: () => slimdom.parseXmlDocument('<xml/>'),
  parseXml: text => slimdom.parseXmlDocument(text),
  serialize: node => slimdom.serializeToWellFormedString(node),
};

/** the rules: what `fx-bind` would declare on the page */
const binds = [
  { ref: 'customer', required: 'true()', alert: 'A customer is required' },
  {
    ref: 'line',
    binds: [
      {
        ref: 'qty',
        constraint: '. castable as xs:integer and . > 0',
        alert: 'Quantity must be a positive number',
      },
      {
        ref: 'price',
        constraint: '. castable as xs:decimal and . >= 0',
        alert: 'Price must be a number',
      },
      { ref: 'sum', calculate: '../qty * ../price' },
    ],
  },
  { ref: 'total', calculate: 'sum(../line/sum)' },
  {
    ref: 'coupon',
    constraint: '. = "" or matches(., "^[A-Z]{4}[0-9]{2}$")',
    alert: 'Coupon looks like ABCD12',
  },
];

/**
 * @param {string} xml the order as a client sent it
 * @returns {{valid: boolean, invalid: {path: string, reason: string, alerts: string[]}[], total: string}}
 */
export function validateOrder(xml) {
  let document;
  try {
    document = slimdom.parseXmlDocument(xml);
  } catch (error) {
    return {
      valid: false,
      invalid: [{ path: '/', reason: 'not well-formed', alerts: [error.message] }],
      total: '',
    };
  }
  const model = createModel({ instances: { default: { xml: document } }, binds }, { xmlDom });
  const { valid, invalid } = model.validate();
  return { valid, invalid, total: model.item('total')?.value ?? '' };
}
