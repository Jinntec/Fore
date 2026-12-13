/**
 * The dependency graph of a model: which computed facet reads which node.
 *
 * Graph nodes are the canonical paths of instance nodes and, for every computed facet,
 * `<path>:<facet>`. An edge goes from a node to what it depends on.
 *
 * Nothing in here knows about the page. What a bind says is a plain definition, and everything that
 * needs to evaluate expressions or name nodes is handed in as a context.
 *
 * @typedef {Object} BindDefinition
 * @property {string} [calculate]
 * @property {string} [readonly]
 * @property {string} [required]
 * @property {string} [relevant]
 * @property {string} [constraint]
 *
 * @typedef {Object} GraphContext
 * @property {'xml'|'json'} bindType
 * @property {string} instanceId the instance the bound nodes belong to
 * @property {(node: *, instanceId: string) => string} pathOf the canonical path of a node
 * @property {(node: *) => string|undefined} [instanceIdOf] the instance a referenced node belongs to
 * @property {(expr: string, node: *) => *[]} references the nodes an expression reads
 */

/** the order in which the facets of a bound node enter the graph */
const FACETS = ['calculate', 'readonly', 'required', 'relevant', 'constraint'];

/**
 * Records what one facet of a node depends on.
 *
 * @param {import('../dep_graph.js').DepGraph} graph
 * @param {{node: *, path: string, facet: string, refs: *[]}} dependent
 * @param {GraphContext} context
 */
export function addFacetDependencies(graph, { node, path, facet, refs }, context) {
  const facetPath = `${path}:${facet}`;
  noteFacet(graph, { node, facetPath, refs }, context);
  facetDependencyPaths({ node, facet, refs }, context).forEach((ref, otherPath) => {
    graph.addNode(otherPath, ref);
    graph.addDependency(facetPath, otherPath);
  });
}

/** Enters the facet into the graph, with what is known about its reads */
function noteFacet(graph, { node, facetPath, refs }, context) {
  graph.addNode(facetPath, node);
  if (refs.incomplete) incompleteFacets(graph).add(facetPath);
  noteListedReads(graph, facetPath, refs, context);
}

/**
 * The paths of the nodes a facet depends on, with the nodes.
 *
 * @returns {Map<string, *>}
 */
function facetDependencyPaths({ node, facet, refs }, context) {
  const paths = new Map();
  refs.forEach(ref => {
    // The XPath engine touches all siblings when it has to sort several matches in document order
    // (eg. `../item/amount`), which includes the context node itself. A calculated node can never
    // depend on itself - that would be reported as a cycle and break every full recalculation.
    // (Other facets may legitimately read the node's own value.)
    if (facet === 'calculate' && ref === node) return;

    // `ref` may live in a different instance than the bound node (eg. a `relevant` expression that
    // reads `instance('other')/...`). Its path has to be built with ITS OWN instance id, or the walk
    // over changed nodes in recalculate() never finds it again.
    const instanceId = context.instanceIdOf?.(ref) ?? context.instanceId;
    const otherPath = context.pathOf(ref, instanceId);

    // text nodes of XML instances are not tracked on their own
    if (context.bindType === 'xml' && otherPath.endsWith('text()[1]')) return;
    paths.set(otherPath, ref);
  });
  return paths;
}

/**
 * Enters the nodes a bind selects, with their computed facets, into the graph.
 *
 * @param {import('../dep_graph.js').DepGraph} graph
 * @param {BindDefinition} definition
 * @param {*[]} nodes what the `ref` of the bind selects
 * @param {GraphContext} context
 */
export function addBindToGraph(graph, definition, nodes, context) {
  nodes.forEach(node => {
    const path = context.pathOf(node, context.instanceId);
    graph.addNode(path, node);

    FACETS.forEach(facet => {
      const expr = definition[facet];
      // a calculated node is always readonly, whatever `readonly` says
      if (!expr || (facet === 'readonly' && definition.calculate)) return;

      const facetPath = `${path}:${facet}`;
      if (readsDependOnValues(expr) || readsBeyondData(expr)) {
        unpredictableFacets(graph).add(facetPath);
      }
      if (facet === 'calculate') {
        graph.addNode(facetPath, node);
        graph.addDependency(path, facetPath);
      }

      // one context node at a time: evaluating against all nodes of the bind would be quadratic and
      // would leak the dependencies of the other nodes into this one
      const refs = context.references(expr, node);
      if (refs.length !== 0) {
        addFacetDependencies(graph, { node, path, facet, refs }, context);
        return;
      }

      graph.addNode(facetPath, node);
      if (refs.incomplete) incompleteFacets(graph).add(facetPath);
      noteListedReads(graph, facetPath, refs, context);
    });
  });
}

/**
 * Notes which facets read the children of which node, see `structureReaders()`. For all facets
 * with expressions whose reads depend on values (see readsDependOnValues()) the answer is not
 * known, so they count as reading everything.
 */
function noteListedReads(graph, facetPath, refs, context) {
  if (!refs.listed) {
    // JSON lenses are not read through a facade
    graph.listedReadsUnknown = true;
    return;
  }
  const readers = structureReaders(graph);
  refs.listed.forEach(node => {
    try {
      const path = context.pathOf(node, context.instanceIdOf?.(node) ?? context.instanceId);
      if (!readers.has(path)) readers.set(path, new Set());
      readers.get(path).add(facetPath);
    } catch (_e) {
      graph.listedReadsUnknown = true;
    }
  });
}

/**
 * For every node the facets which read its list of children, by path: they are the ones that can be
 * different when a child is added or removed. Not for JSON.
 *
 * @param {import('../dep_graph.js').DepGraph} graph
 * @returns {Map<string, Set<string>>}
 */
export function structureReaders(graph) {
  graph.listedReads ??= new Map();
  return graph.listedReads;
}

/**
 * The facets whose reads are not known from the graph: what they read depends on values.
 *
 * @param {import('../dep_graph.js').DepGraph} graph
 * @returns {Set<string>}
 */
export function unpredictableFacets(graph) {
  graph.unpredictable ??= new Set();
  return graph.unpredictable;
}

/**
 * Which nodes an expression reads can depend on their values (`if`, `and`, `or`, predicates). The
 * graph is first built from what is read at that time, so for such expressions the dependencies of a
 * facet have to be collected again whenever it is computed.
 *
 * @param {string} expr
 * @returns {boolean}
 */
export function readsDependOnValues(expr) {
  return /\b(if|and|or|some|every|switch|typeswitch|otherwise)\b|\[|\?|\|\||!/.test(expr);
}

/**
 * What an expression yields can change without a node it reads changing: it asks for a repeat index
 * or the time, or calls a function of the page's own, whose reads nobody sees. Variables are not
 * meant: what is read through them is seen, and a model variable which changes has everything
 * computed again.
 *
 * @param {string} expr
 * @returns {boolean}
 */
export function readsBeyondData(expr) {
  return /(?<![\w:.-])(index|depends|event|now|random)\s*\(|(?<![\w.-])(?!(?:fn|xs|math|map|array):)[A-Za-z_][\w.-]*:[A-Za-z_][\w.-]*\s*\(/.test(
    expr,
  );
}

/**
 * The facets whose expression failed when their dependencies were collected: there may be more of
 * those once it succeeds.
 *
 * @param {import('../dep_graph.js').DepGraph & {incomplete?: Set<string>}} graph
 * @returns {Set<string>}
 */
export function incompleteFacets(graph) {
  graph.incomplete ??= new Set();
  return graph.incomplete;
}

/**
 * Whether the nodes the `ref` of a bind selects may change with values in the data, eg. through a
 * predicate. Such a bind has to be asked after changes whether it still selects the same nodes.
 *
 * @param {string} ref
 * @param {'xml'|'json'} bindType
 * @returns {boolean}
 */
export function selectionDependsOnValues(ref, bindType) {
  // `?` is the ordinary step on JSON instances
  return bindType === 'json' ? String(ref).includes('[') : readsDependOnValues(String(ref));
}

/**
 * Replaces the dependencies of a facet by the ones it has now.
 *
 * @param {import('../dep_graph.js').DepGraph} graph
 * @param {{node: *, facetPath: string}} dependent `facetPath` is `<path>:<facet>`
 * @param {{definition: BindDefinition, context: GraphContext}[]} declarations every bind declaring
 *   this facet for the node
 * @returns {boolean} whether the facet depends on something it did not depend on before
 */
export function rewireFacet(graph, { node, facetPath }, declarations) {
  const separator = facetPath.lastIndexOf(':');
  const facet = facetPath.slice(separator + 1);

  const before = new Set(graph.directDependenciesOf(facetPath));
  incompleteFacets(graph).delete(facetPath);
  // only the difference is changed: the graph keeps its edges as lists, so replacing all of the
  // dependencies of a facet which reads many nodes (`sum(item[...]/price)`) would be quadratic
  const wanted = new Map();
  declarations.forEach(({ definition, context }) => {
    const refs = context.references(definition[facet], node);
    noteFacet(graph, { node, facetPath, refs }, context);
    facetDependencyPaths({ node, facet, refs }, context).forEach((ref, otherPath) =>
      wanted.set(otherPath, ref),
    );
  });
  before.forEach(dependency => {
    if (!wanted.has(dependency)) graph.removeDependency(facetPath, dependency);
  });
  let gained = false;
  wanted.forEach((ref, otherPath) => {
    if (before.has(otherPath)) return;
    graph.addNode(otherPath, ref);
    graph.addDependency(facetPath, otherPath);
    gained = true;
  });
  return gained;
}
