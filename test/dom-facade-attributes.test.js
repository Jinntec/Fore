import { describe, it, expect } from 'vitest';

import '../index.js';
import { evaluateXPathToStrings } from 'fontoxpath';
import { DependencyNotifyingDomFacade } from '../src/DependencyNotifyingDomFacade.js';

const XML_NS = 'http://www.w3.org/XML/1998/namespace';
const NAMESPACES = { x: 'urn:x', y: 'urn:y', xml: XML_NS };

const parse = source => new DOMParser().parseFromString(source, 'application/xml').documentElement;

const element = () =>
  parse(
    '<a xmlns:x="urn:x" xmlns:y="urn:y" href="plain" x:href="ex" y:href="why" id="i" xml:id="j" ahref="other" y:only="o"/>',
  );

function select(expression, node, touched = []) {
  return evaluateXPathToStrings(
    `for $value in ${expression} return string($value)`,
    node,
    new DependencyNotifyingDomFacade(n => touched.push(n)),
    {},
    { namespaceResolver: prefix => NAMESPACES[prefix] ?? '' },
  );
}

describe('DependencyNotifyingDomFacade: attributes by name', () => {
  it.each([
    ['@href', ['plain']],
    ['@x:href', ['ex']],
    ['@y:href', ['why']],
    ['@Q{urn:y}href', ['why']],
    ['attribute::x:href', ['ex']],
    ['@xml:id', ['j']],
    ['@id', ['i']],
    ['@y:only', ['o']],
    ['@only', []],
    ['@x:only', []],
    ['@nope', []],
    ['@xmlns', []],
  ])('%s', (expression, expected) => {
    expect(select(expression, element())).to.deep.equal(expected);
  });

  it('selects a local name in every namespace', () => {
    expect(select('@*:href', element())).to.have.members(['plain', 'ex', 'why']);
  });

  it('selects every attribute of a namespace, and every attribute', () => {
    expect(select('@y:*', element())).to.have.members(['why', 'o']);
    expect(select('@*', element())).to.have.members(['plain', 'ex', 'why', 'i', 'j', 'other', 'o']);
  });

  it('tells attributes with the same qualified name apart', () => {
    const node = parse('<a/>');
    node.setAttributeNS('urn:x', 'p:href', 'ex');
    node.setAttributeNS('urn:y', 'p:href', 'why');

    expect(select('@x:href', node)).to.deep.equal(['ex']);
    expect(select('@y:href', node)).to.deep.equal(['why']);
  });

  it('keeps the case of names outside HTML', () => {
    const node = parse('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');

    expect(select('@viewBox', node)).to.deep.equal(['0 0 1 1']);
  });

  it('reports the element, so that adding the attribute is noticed', () => {
    const node = element();
    const touched = [];

    expect(select('@nope', node, touched)).to.deep.equal([]);
    expect(touched).to.include(node);
  });

  it('hands out only the attributes asked for', () => {
    const facade = new DependencyNotifyingDomFacade(() => {});

    const names = facade.getAllAttributes(element(), 'name-href').map(attribute => attribute.name);

    expect(names).to.have.members(['href', 'x:href', 'y:href']);
  });
});
