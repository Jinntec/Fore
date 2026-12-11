import { evaluateXPathToNodes, evaluateXPathToString } from 'fontoxpath';
import * as slimdom from 'slimdom';

import { DepGraph } from '../src/dep_graph.js';
import { addBindToGraph, readsDependOnValues, rewireFacet } from '../src/model/bind-graph.js';
import { jsonLookups, xmlReferences } from '../src/model/references.js';

function setup(xml) {
  const root = slimdom.parseXmlDocument(xml).documentElement;
  const context = {
    bindType: 'xml',
    instanceId: 'default',
    pathOf: node => node.localName ?? 'text()[1]',
    references: (expr, node) => xmlReferences(facade => evaluateXPathToString(expr, node, facade)),
  };
  const graph = new DepGraph(false);
  const bind = (ref, definition) =>
    addBindToGraph(graph, definition, evaluateXPathToNodes(ref, root), context);
  const node = ref => evaluateXPathToNodes(ref, root)[0];
  return { graph, bind, node, context };
}

const before = (order, first, second) =>
  expect(order.indexOf(first)).toBeLessThan(order.indexOf(second));

describe('dependency graph of a model', () => {
  it('orders calculations after what they read', () => {
    const { graph, bind } = setup('<d><q>2</q><p>5</p><total/><tax/></d>');
    bind('tax', { calculate: '../total * 0.2' });
    bind('total', { calculate: '../q * ../p' });

    const order = graph.overallOrder();
    before(order, 'total:calculate', 'total');
    before(order, 'total', 'tax:calculate');
    expect(graph.dependantsOf('q')).toEqual(expect.arrayContaining(['total:calculate', 'tax']));
  });

  it('never lets a calculation depend on its own node', () => {
    const { graph, bind } = setup('<d><item><n>1</n></item><item><n>2</n></item><sum/></d>');
    bind('sum', { calculate: 'sum(../item/n)' });
    expect(() => graph.overallOrder()).not.toThrow();
    expect(graph.directDependenciesOf('sum:calculate')).not.toContain('sum');
  });

  it('ignores readonly on a calculated node', () => {
    const { graph, bind } = setup('<d><a>1</a><b/></d>');
    bind('b', { calculate: '../a', readonly: '../a = 1' });
    expect(graph.hasNode('b:readonly')).toBe(false);
  });

  it('enters a facet that reads nothing', () => {
    const { graph, bind } = setup('<d><a/></d>');
    bind('a', { required: 'true()', constraint: 'true()' });
    expect(graph.directDependenciesOf('a:required')).toEqual([]);
    // nothing about the node depends on its constraint: such an edge could close a cycle
    expect(graph.directDependenciesOf('a')).toEqual([]);
  });

  it('reports a cycle without a page', () => {
    const { graph, bind } = setup('<d><a/><b/></d>');
    bind('a', { calculate: '../b' });
    bind('b', { calculate: '../a' });
    expect(() => graph.overallOrder()).toThrow(/Cyclic/);
  });

  it('replaces the dependencies of a facet when another branch is taken', () => {
    const { graph, bind, node, context } = setup('<d><m>no</m><b>1</b><c>2</c><r/></d>');
    const definition = { calculate: "if (../m = 'yes') then string(../b) else string(../c)" };
    bind('r', definition);
    expect(graph.directDependenciesOf('r:calculate').sort()).toEqual(['c', 'm']);

    node('m').textContent = 'yes';
    const dependent = { node: node('r'), facetPath: 'r:calculate' };
    expect(rewireFacet(graph, dependent, [{ definition, context }])).toBe(true);
    expect(graph.directDependenciesOf('r:calculate').sort()).toEqual(['b', 'm']);
    expect(rewireFacet(graph, dependent, [{ definition, context }])).toBe(false);
  });

  it('knows which expressions have to be rewired', () => {
    expect(readsDependOnValues('if (../a) then 1 else 2')).toBe(true);
    expect(readsDependOnValues('../a > 1 and ../b')).toBe(true);
    expect(readsDependOnValues('../item[p]/n')).toBe(true);
    expect(readsDependOnValues('../q * ../p')).toBe(false);
  });

  it('finds the lookups of JSON expressions', () => {
    expect(jsonLookups("contains(?title, instance('data')?ui?query)")).toEqual([
      '?title',
      "instance('data')?ui?query",
    ]);
    expect(jsonLookups("?items?*[?n > instance('d')?min]?name")).toEqual([
      '?items?*?name',
      '?items?*?n',
      "instance('d')?min",
    ]);
  });
});
