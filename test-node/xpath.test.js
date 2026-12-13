// XPath as a model without a page sees it: no browser, no DOM globals, the XML DOM is slimdom.
import * as slimdom from 'slimdom';

import { createEvaluationContext } from '../src/model/evaluation-context.js';
import {
  evaluateXPath,
  evaluateXPathToBoolean,
  evaluateXPathToFirstNode,
  evaluateXPathToNodes,
  evaluateXPathToString,
  evaluateXPathToStrings,
  evaluateXPathToNumber,
} from '../src/model/xpath.js';

const xmlDom = {
  createDocument: () => slimdom.parseXmlDocument('<xml/>'),
  parseXml: source => slimdom.parseXmlDocument(source),
  xmlSerializer: new slimdom.XMLSerializer(),
};

function setup(options = {}) {
  const order = slimdom.parseXmlDocument(
    '<order><item price="2"><qty>3</qty></item><item price="5"><qty>1</qty></item></order>',
  );
  const context = createEvaluationContext({
    instances: {
      default: { xml: order },
      rates: { xml: slimdom.parseXmlDocument('<r><vat>0.2</vat></r>') },
      ui: { json: { title: 'Shop', tags: ['a', 'b'], limit: 4 } },
    },
    xmlDom,
    ...options,
  });
  return { context, root: order.documentElement };
}

describe('XPath without a page', () => {
  it('has no page globals to lean on', () => {
    expect(globalThis.window).toBeUndefined();
    expect(globalThis.document).toBeUndefined();
    expect(globalThis.DOMParser).toBeUndefined();
  });

  it('reads the context node, other instances and their variables', () => {
    const { context, root } = setup();
    expect(evaluateXPathToNumber('sum(item ! (@price * qty))', root, context)).toBe(11);
    expect(evaluateXPathToString("instance('rates')/vat", root, context)).toBe('0.2');
    expect(evaluateXPathToString('$rates/vat * 10', root, context)).toBe('2');
    expect(evaluateXPathToString('count(instance()/item)', root, context)).toBe('2');
    expect(evaluateXPathToNodes('item', root, context)).toHaveLength(2);
    expect(evaluateXPathToFirstNode('item[2]/qty', root, context).textContent).toBe('1');
    expect(evaluateXPathToBoolean('item/qty > 2', root, context)).toBe(true);
    expect(evaluateXPathToStrings('item/@price', root, context)).toEqual(['2', '5']);
    expect(context.errors).toEqual([]);
  });

  it('navigates JSON instances', () => {
    const { context, root } = setup();
    expect(evaluateXPathToString("instance('ui')?title", root, context)).toBe('Shop');
    expect(evaluateXPathToString('$ui?title', root, context)).toBe('Shop');
    expect(evaluateXPathToNodes("instance('ui')?tags?*", root, context)).toHaveLength(2);
    const [lens] = evaluateXPathToNodes('$ui?limit', root, context);
    expect(lens.getPath()).toContain('limit');
    expect(evaluateXPathToNumber("instance('ui')?limit + 1", root, context)).toBe(5);
    expect(context.errors).toEqual([]);
  });

  it('takes variables, repeat indexes and namespaces from the context', () => {
    const { context, root } = setup({
      variables: { factor: 3 },
      repeatIndexes: { items: 2 },
      namespaces: { m: 'urn:m' },
    });
    expect(evaluateXPathToNumber('$factor * 2', root, context)).toBe(6);
    expect(evaluateXPathToString("item[index('items')]/@price", root, context)).toBe('5');
    expect(evaluateXPathToNumber("index('items')", root, context)).toBe(2);
    const other = slimdom.parseXmlDocument('<a xmlns="urn:m"><b>x</b></a>').documentElement;
    expect(evaluateXPathToString('m:b', other, context)).toBe('x');
  });

  it('honours the default namespace of an instance', () => {
    const xml = slimdom.parseXmlDocument('<a xmlns="urn:a"><b>y</b></a>');
    const context = createEvaluationContext({
      instances: { default: { xml, xpathDefaultNamespace: 'urn:a' } },
      xmlDom,
    });
    expect(evaluateXPathToString('b', xml.documentElement, context)).toBe('y');
    expect(evaluateXPathToString("instance('default')/b", xml.documentElement, context)).toBe('y');
  });

  it('takes address and clock from the caller', () => {
    const { context, root } = setup({
      location: 'https://example.org/app/form.html?id=7#top',
      now: () => new Date(2030, 0, 2),
    });
    expect(evaluateXPathToString("uri-param('id')", root, context)).toBe('7');
    expect(evaluateXPathToString('uri-relpath()', root, context)).toBe('/app/');
    expect(evaluateXPathToString('uri-fragment()', root, context)).toBe('#top');
    expect(evaluateXPathToString('local-date()', root, context)).toContain('2030');
  });

  it('parses and serializes with the injected XML DOM', () => {
    const { context, root } = setup();
    expect(evaluateXPathToString("parse('<p>hi</p>')", root, context)).toBe('hi');
    expect(evaluateXPathToString('serialize(item[1]/qty)', root, context)).toBe('<qty>3</qty>');
    expect(context.errors).toEqual([]);
  });

  it('keeps error reporting active and lets each call override the context trace setting', () => {
    for (const xpathDebug of [false, true]) {
      const { context, root } = setup({ xpathDebug });
      for (const options of [{}, { debug: !xpathDebug }]) {
        expect(evaluateXPath('1 idiv 0', root, context, {}, options)).toEqual([]);
        const { message } = context.errors.pop();
        expect(message).toContain('FOAR0001');
        expect(message.includes('at <idivOp>')).toBe(options.debug ?? xpathDebug);
      }
    }
  });

  it('collects errors instead of dispatching events', () => {
    const reported = [];
    const { context, root } = setup({ onError: error => reported.push(error.expr) });
    expect(evaluateXPath('1 +', root, context)).toEqual([]);
    expect(evaluateXPathToString('nope()', root, context)).toBe('');
    expect(reported).toEqual(['1 +', 'nope()']);
    expect(context.errors).toHaveLength(2);
  });

  it('asks for a context where there is no page', () => {
    const { root } = setup();
    expect(() => evaluateXPathToString('.', root, root)).toThrow(/createEvaluationContext/);
  });
});
