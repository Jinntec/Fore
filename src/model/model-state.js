/**
 * The behaviour of a model: its model items, and rebuild, recalculate and revalidate on them.
 *
 * `fx-model` and the model without a page (./create-model.js) share it. Whoever uses it provides
 * `instances` and `getInstance(id)`, and collects the binds, which have to offer the facets as
 * properties, `bindType`, `graphContext()`, possibly `getAlert()`, and, if registered in
 * `predicateBinds`, `selectsOtherNodes()`. It also provides `rebuild()`. A bind with inner binds on
 * the same nodes offers them as `selfBinds()`, and `getAttribute(facet)` for what it declares
 * itself.
 */
import { readonlyMessage } from './messages.js';
import { DepGraph } from '../dep_graph.js';
import { getPath, withCachedPositions } from '../xpath-path.js';
import {
  incompleteFacets,
  readsDependOnValues,
  rewireFacet,
  structureReaders,
  unpredictableFacets,
} from './bind-graph.js';
import { ChangeRecorder } from './changeset.js';
import { ModelItem } from './model-item.js';
import {
  ATTRIBUTE_NODE,
  DOCUMENT_FRAGMENT_NODE,
  DOCUMENT_NODE,
  ELEMENT_NODE,
} from './node-types.js';
import { xmlReferences } from './references.js';
import { evaluateXPath, evaluateXPathToBoolean, evaluateXPathToString } from './xpath.js';

/** whether a node or JSON lens still is part of its instance */
export function isAttached(node) {
  if (node.__jsonlens__) {
    let lens = node;
    while (lens.parent) {
      if (!lens.parent.children.includes(lens)) return false;
      lens = lens.parent;
    }
    return true;
  }
  if (typeof node.isConnected === 'boolean') return node.isConnected;
  let current = node.nodeType === ATTRIBUTE_NODE ? node.ownerElement : node;
  while (current && current.nodeType !== DOCUMENT_NODE) current = current.parentNode;
  return !!current;
}

/** the document, fragment or root lens a node or JSON lens belongs to */
function rootOf(node) {
  let current = node;
  if (current.__jsonlens__) {
    while (current.parent) current = current.parent;
    return current;
  }
  if (current.nodeType === ATTRIBUTE_NODE) current = current.ownerElement ?? current;
  while (current.parentNode) current = current.parentNode;
  return current;
}

/** the node or JSON lens a model item stands for, null if it stands for neither */
const targetOf = item => (item.node?.nodeType ? item.node : item.lens) || null;

/** how often one recalculation selects anew because calculated values changed what binds select */
const MAX_RESELECTIONS = 10;

/** whether two selections are the same nodes in the same order */
export function sameNodes(first, second) {
  const a = [].concat(first ?? []);
  const b = [].concat(second ?? []);
  return a.length === b.length && a.every((node, index) => node === b[index]);
}

/** the states of a model item a bind computes */
const STATES = ['_readonly', '_relevant', 'required', 'constraint', 'type', 'valid', 'enabled'];

/**
 * Whether evaluating a calculation has read all its value is made of. Of a node it selects, the
 * value is only read afterwards, eg. the text of the descendants of an element.
 */
const readInFull = result =>
  [].concat(result).every(value => ['string', 'number', 'boolean'].includes(typeof value));

export const withModelState = Base =>
  class extends Base {
    constructor(...args) {
      super(...args);
      /** @type {ModelItem[]} */
      this.modelItems = [];
      /** @type {Map<string, ModelItem>} path -> ModelItem index, kept in sync with modelItems */
      this._modelItemsByPath = new Map();
      /** @type {Map<Node|object, ModelItem>} node/lens -> ModelItem index, kept in sync with modelItems */
      this._modelItemsByKey = new Map();
      this.binds = [];
      this.changed = [];
      /** whether the next computation covers everything, as the model was built anew */
      this._computeAll = false;
      /** whether nodes were inserted or removed since the last rebuild, see structureChanged() */
      this.needsRebuild = false;
      /** the nodes inserted into or removed from, `null` if not known, see structureChanged() */
      this._structureParents = new Set();
      /** the facets a structural change can change, to be computed by the next computation */
      this._structureSeeds = [];
      /** what facets read, by node and expression, see cachedReferences() */
      this._refsNow = new Map();
      this._refsBefore = new Map();
      /** what the facet being computed read, by expression, see _evaluateFacet() */
      this._readsOfFacet = { node: null, byExpression: new Map() };
      this._keepReferences = false;
      /** the contexts below which nodes came or went in a rebuild; null: select everything anew */
      this._reusableSelections = null;
      /** the items of the model before the running rebuild, see startRebuild() */
      this._previousModelItems = [];
      /** whether the next computation is of `_structureSeeds` and `changed` only, also if empty */
      this._selective = false;
      /** @type {Set<string>} facets that gained a dependency while being computed */
      this._rewired = new Set();
      /** everything that happened to model items since the last `takeChanges()` */
      this.changes = new ChangeRecorder();
      /** true if any bind of the current rebuild has an `initial` expression */
      this._hasInitial = false;
      this._hasWhitespace = false;
      /** @type {WeakSet<ModelItem>} model items whose `initial` was already applied */
      this._initialDone = new WeakSet();
      this.inited = false;
      this.computes = 0;
    }

    /**
     * What expressions of a model item are evaluated against, see ./evaluation-context.js. On a
     * page it is the model element itself.
     *
     * @param {ModelItem} _item
     */
    evaluationScope(_item) {
      return this;
    }

    /** a point at which model variables are evaluated, see FxModel */
    _refreshModelVariables() {}

    /**
     * Forgets the dependency graph, the binds and the model items. The items stay available to
     * registerModelItem(), which reuses them by path, until finishRebuild().
     */
    startRebuild() {
      // the items to reuse: by their node, which keeps them with it wherever it moved to, and by
      // path for nodes which took the place of others, eg. in replaced instance data
      this._prevModelItemsByPath = new Map();
      this._prevModelItemsByKey = new Map();
      this.modelItems.forEach(mi => {
        if (mi && mi.path) this._prevModelItemsByPath.set(mi.path, mi);
        const target = mi && targetOf(mi);
        if (target) this._prevModelItemsByKey.set(target, mi);
      });
      const previous = [...this.modelItems];
      this._previousModelItems = previous;

      this._refsBefore = this._keepReferences ? this._refsNow : new Map();
      this._refsNow = new Map();
      this.needsRebuild = false;
      this.mainGraph = new DepGraph(false);
      this.modelItems = [];
      this._modelItemsByPath = new Map();
      this._modelItemsByKey = new Map();
      this.binds = [];
      this._hasInitial = false;
      this._hasWhitespace = false;
      // the subset of `binds` whose selection depends on values, see selectionDependsOnValues().
      // They are asked on every recalculation, which should stay proportional to this (presumably
      // rare) subset, not every bind.
      this.predicateBinds = [];
    }

    /** to be called when all binds have created their model items */
    finishRebuild() {
      // XForms 2.0 `initial`: one-time value assignment, before any calculate runs.
      if (this._hasInitial) this._applyInitial();

      // Lazily created ModelItems (eg. an fx-control/fx-output whose `ref` has no
      // <fx-bind> of its own) never go through bind.init() above, so without this they'd
      // be silently dropped from modelItems on every rebuild. Since UI elements keep a
      // direct reference to their ModelItem, they wouldn't error - they'd just stop being
      // recalculated/notified forever (see fx-update-orphans-control.html). Reclaim any
      // such item whose backing node is still part of its instance.
      this._previousModelItems.forEach(mi => {
        if (!mi.isSynthetic || !this._isUnclaimed(mi)) return;
        // XML items need their node. JSON items are backed by a lens (no node): without this they
        // were dropped on every rebuild, leaving controls on a JSON instance (eg. the language
        // switch) with a model item that is no longer registered.
        const target = targetOf(mi);
        if (!target || !this._isInData(target, mi.instanceId)) return;
        // its parent may be another item now
        mi._parentModelItem = undefined;
        // a bind of an earlier rebuild selected it, none does now: its facets are gone
        if (mi._boundByRebuild) this._unbind(mi);
        this._reclaim(mi, target);
      });

      // An item of a bind which no longer selects its node stays, without facets: controls hold it
      this._previousModelItems.forEach(mi => {
        if (mi.isSynthetic || !this._isUnclaimed(mi)) return;
        const target = targetOf(mi);
        if (!target || !this._isInData(target, mi.instanceId)) return;
        this._unbind(mi);
        this._reclaim(mi, target);
        this.changes.touch(mi);
      });

      // Drop remaining unused previous ModelItems (not re-registered this rebuild)
      this._prevModelItemsByPath = null;
      this._prevModelItemsByKey = null;
      this._previousModelItems = [];
    }

    /** whether a previous item has not been taken over, and no other one stands for its node */
    _isUnclaimed(mi) {
      const target = targetOf(mi);
      return !this._modelItemsByKey.has(target) && !this.modelItems.includes(mi);
    }

    /** whether a node or JSON lens still is part of the data of an instance */
    _isInData(target, instanceId) {
      if (!isAttached(target)) return false;
      const context = this.getInstance(instanceId)?.getDefaultContext?.();
      return !context || rootOf(target) === rootOf(context);
    }

    /** registers a previous item again, under the path its node has now */
    _reclaim(mi, target) {
      mi.path = getPath(target, mi.instanceId);
      this._indexModelItem(mi);
    }

    /**
     * The item of the previous rebuild a new one takes over: the one of the same node, otherwise
     * one of the same path whose node is gone.
     */
    _takePrevious({ node, lens, path }) {
      if (!this._prevModelItemsByPath) return null;
      const key = node?.nodeType ? node : lens;
      let previous = key ? this._prevModelItemsByKey.get(key) : null;
      if (!previous && path) {
        const candidate = this._prevModelItemsByPath.get(path);
        const target = candidate && targetOf(candidate);
        if (candidate && !(target && this._isInData(target, candidate.instanceId))) {
          previous = candidate;
        }
      }
      if (!previous) return null;
      const target = targetOf(previous);
      if (target) this._prevModelItemsByKey.delete(target);
      if (this._prevModelItemsByPath.get(previous.path) === previous) {
        this._prevModelItemsByPath.delete(previous.path);
      }
      return previous;
    }

    /** takes all facets from a model item no bind selects (any more) */
    _unbind(mi) {
      mi.bind = null;
      mi.binds = [];
      mi.isSynthetic = true;
      mi._boundByRebuild = false;
      mi._parentModelItem = undefined;
      mi.readonly = ModelItem.READONLY_DEFAULT;
      mi.relevant = ModelItem.RELEVANT_DEFAULT;
      mi.required = ModelItem.REQUIRED_DEFAULT;
      mi.constraint = ModelItem.CONSTRAINT_DEFAULT;
      mi.type = ModelItem.TYPE_DEFAULT;
      mi.cleanAlerts();
    }

    /**
     * A new model item. It still has to be registered.
     *
     * @param {Object} spec
     * @param {*} spec.target the node or JSON lens the item stands for
     * @param {string} spec.instanceId
     * @param {string} spec.ref the expression that led to the target
     * @param {string|null} [spec.path] defaults to the canonical path of the target
     * @param {Object|null} [spec.bind]
     * @param {Object|null} [spec.fore] the form on the page, if any
     * @param {*} [spec.alert]
     * @returns {ModelItem}
     */
    createModelItem({ target, instanceId, ref, path, bind = null, fore = null, alert = null }) {
      const itemPath = path === undefined ? getPath(target, instanceId) : path;
      const item = new ModelItem(itemPath, ref, target, bind, instanceId, fore);
      if (alert) item.addAlert(alert);
      return item;
    }

    /**
     * The model item of a node no bind has named: an existing one for the same path is pointed at
     * the node, otherwise one is created and registered.
     *
     * @param {Object} spec as for createModelItem(), with `bind` as a function called when needed
     * @returns {ModelItem}
     */
    adoptNode({ target, instanceId, ref, bind = () => null, fore = null }) {
      const path = target?.nodeType || target?.__jsonlens__ ? getPath(target, instanceId) : null;
      const existing = this._itemAtPath(path, target);
      if (existing) return existing;
      const item = this.createModelItem({ target, instanceId, ref, path, bind: bind(), fore });
      item.isSynthetic = true;
      this.registerModelItem(item);
      return item;
    }

    /**
     * The item registered under the canonical path of a node or JSON lens, which is the item of the
     * node that has been at that path before, now following `target`.
     *
     * @param {Node|object} target
     * @param {string} instanceId
     * @returns {ModelItem|null}
     */
    itemAtPathOf(target, instanceId) {
      if (!target?.nodeType && !target?.__jsonlens__) return null;
      return this._itemAtPath(getPath(target, instanceId), target);
    }

    _itemAtPath(path, target) {
      const existing = path ? this._modelItemsByPath.get(path) : null;
      if (!existing) return null;
      const isLens = typeof target?.get === 'function' && typeof target?.set === 'function';
      this._setModelItemTarget(existing, isLens ? { lens: target } : { node: target });
      return existing;
    }

    /**
     * Computes the calculated facets, see computeValues(). Binds whose selection depends on values
     * select anew, by a rebuild, if a written or calculated value changed what they select.
     *
     * @returns {{graph: DepGraph, computes: number}|null} null before the first rebuild
     */
    recalculateValues() {
      if (!this.mainGraph) return null;

      if (this.needsRebuild) this._rebuildStructure();
      else if (this.refPredicateNeedsRebuild()) this._reselect();
      let result = this.computeValues();
      let rounds = MAX_RESELECTIONS;
      while (this._selectionOutdated()) {
        if (rounds === 0) {
          this.reportUnsettledSelection(
            'What the binds select did not settle: it depends on values they calculate',
          );
          break;
        }
        rounds -= 1;
        this._reselect();
        result = this.computeValues();
      }
      return result;
    }

    /** @param {string} message */
    reportUnsettledSelection(message) {
      console.warn(message);
    }

    _selectionOutdated() {
      return !!this.predicateBinds.some(bind => bind.selectsOtherNodes());
    }

    /**
     * To be called after nodes were inserted into or removed from instance data. The paths of the
     * model items follow their nodes at once. What the binds select, and with it the facets of new
     * nodes, follows with the rebuild of the next recalculation: so once for a block of actions.
     *
     * @param {(Node|object|null|undefined)[]} [parents] the nodes (or JSON objects) that nodes were
     *   inserted into or removed from. Without any, every facet is checked again.
     * @param {(Node|object|null|undefined)[]} [changedNodes] the nodes that were inserted or removed
     */
    structureChanged(parents = [], changedNodes = []) {
      withCachedPositions(() => this._renumber());
      this.changes.restructure(
        [...parents, ...changedNodes].map(node => node?.localName).filter(Boolean),
      );
      if (this.binds.length === 0) return;
      this.needsRebuild = true;
      // Which facets can be different is known if the callers tell where nodes came or went
      const known = parents.filter(Boolean);
      if (known.length === 0 || this._structureParents === null) this._structureParents = null;
      else known.forEach(parent => this._structureParents.add(parent));
    }

    _renumber() {
      const moved = [];
      this.modelItems.forEach(mi => {
        const target = targetOf(mi);
        if (!target || !mi.path || !this._isInData(target, mi.instanceId)) return;
        const path = getPath(target, mi.instanceId);
        if (path !== mi.path) moved.push([mi, path]);
      });
      // all old paths go first: one item may move to where another one was
      moved.forEach(([mi]) => {
        if (this._modelItemsByPath.get(mi.path) === mi) this._modelItemsByPath.delete(mi.path);
      });
      moved.forEach(([mi, path]) => {
        this.changes.move(mi, mi.path);
        mi.path = path;
        this._modelItemsByPath.set(path, mi);
      });
    }

    _rebuildStructure() {
      const parents = this._structureParents;
      this._structureParents = new Set();
      // everything is to be computed anyway, eg. because of a selection which followed values
      const everythingPending = this._computeAll;
      const changed = this.changed;
      const bindsBefore = new Map(this.modelItems.map(item => [item, item.binds.slice()]));
      // a rebuild starts the states of the items it selects afresh
      const statesBefore = new Map(
        this.modelItems.map(item => [item, STATES.map(state => item[state])]),
      );
      // missing nodes are not created here: some may just have been deleted
      this._structureOnly = true;
      // what facets read does not change where no node came or went in what they list
      this._keepReferences = !!parents && !everythingPending;
      if (this._keepReferences) {
        this._forgetReferencesListing(parents);
        this._reusableSelections = this._contextsAbove(parents);
      }
      try {
        this._reselect();
      } finally {
        this._structureOnly = false;
        this._keepReferences = false;
        this._reusableSelections = null;
      }
      const seeds = parents && !everythingPending && this._structureSeedsFor(parents, bindsBefore);
      if (seeds) {
        // only what is new or reads what changed is computed again, besides what was written
        this._computeAll = false;
        this._selective = true;
        this.changed = changed;
        this._structureSeeds.push(...seeds);
        // what is not computed again keeps its states
        this.modelItems.forEach(item => {
          const before = statesBefore.get(item);
          if (before && !this._bindsChanged(item, bindsBefore.get(item))) {
            STATES.forEach((state, i) => {
              item[state] = before[i];
            });
          }
        });
      }
    }

    /** whether other binds select the node of an item than before a rebuild */
    _bindsChanged(item, before) {
      // a rebuild may make the binds anew from their definitions
      const same = (a, b) => a === b || (a?.definition && a.definition === b?.definition);
      return (
        !before ||
        before.length !== item.binds.length ||
        before.some((b, i) => !same(b, item.binds[i]))
      );
    }

    /**
     * The nodes an expression reads, evaluated against a node. A rebuild after nodes came or went
     * takes them from the one before unless the expression listed the children of one of those nodes
     * or what it reads depends on values; building the graph evaluated every expression for every
     * node.
     *
     * @param {string} expr
     * @param {*} node the context
     * @param {() => *[]} compute finds out what is read
     * @returns {*[]}
     */
    cachedReferences(expr, node, compute) {
      const read = this._readsOfFacet;
      const recorded = read.node === node ? read.byExpression.get(expr) : undefined;
      const known = recorded ?? this._refsBefore.get(node)?.get(expr);
      const refs = known ?? compute();
      // JSON is not read through a facade, a failing expression reads more once it works
      if (refs.listed && !refs.incomplete && !readsDependOnValues(expr) && !expr.includes('$')) {
        if (!this._refsNow.has(node)) this._refsNow.set(node, new Map());
        this._refsNow.get(node).set(expr, refs);
      }
      return refs;
    }

    /** the nodes and all their ancestors: what a selection which looks downwards can have changed for */
    _contextsAbove(nodes) {
      const above = new Set();
      nodes.forEach(node => {
        let current = node;
        while (current && !above.has(current)) {
          above.add(current);
          current = current.nodeType === ATTRIBUTE_NODE ? current.ownerElement : current.parentNode;
        }
      });
      return above;
    }

    _forgetReferencesListing(parents) {
      this._refsNow.forEach((byExpression, node) => {
        byExpression.forEach((refs, expr) => {
          if (refs.listed.some(listed => parents.has(listed))) byExpression.delete(expr);
        });
        if (byExpression.size === 0) this._refsNow.delete(node);
      });
    }

    /**
     * The facets to compute again after nodes were added to or removed from `parents`: those of model
     * items which are new or got other binds, those reading the children of a parent, and those whose
     * reads depend on values. These and what depends on them are what a new computation from scratch
     * can change, see doc/model-semantics.md.
     *
     * @param {Set<*>} parents
     * @param {Map<ModelItem, *[]>} bindsBefore
     * @returns {string[]|null} null if everything has to be computed
     */
    _structureSeedsFor(parents, bindsBefore) {
      const graph = this.mainGraph;
      // what is not read through a DOM facade, and values not normalised before they are read
      if (graph.listedReadsUnknown || this._hasWhitespace || this.predicateBinds.length !== 0) {
        return null;
      }
      const seeds = new Set(unpredictableFacets(graph));
      const readers = structureReaders(graph);
      for (const parent of parents) {
        if (!this._isInData(parent, this.getInstanceIdForNode(parent))) continue;
        const path = getPath(parent, this.getInstanceIdForNode(parent));
        readers.get(path)?.forEach(facetPath => seeds.add(facetPath));
      }
      this.modelItems.forEach(item => {
        if (!this._bindsChanged(item, bindsBefore.get(item))) return;
        ['calculate', 'readonly', 'required', 'relevant', 'constraint'].forEach(facet => {
          if (graph.hasNode(`${item.path}:${facet}`)) seeds.add(`${item.path}:${facet}`);
        });
      });
      return [...seeds].filter(facetPath => graph.hasNode(facetPath));
    }

    _reselect() {
      this.rebuild();
      // what is new has to be computed whether or not it reads what changed, also if more is written
      // before the next recalculation
      this.changed = [];
      this._computeAll = true;
    }

    /**
     * Computes the calculated facets: those depending on `changed` items, or all of them if nothing
     * is noted as changed.
     *
     * @returns {{graph: DepGraph, computes: number}}
     */
    computeValues() {
      this._refreshModelVariables();
      const seeds = this._structureSeeds;
      this._structureSeeds = [];
      const everything = this._computeAll || (this.changed.length === 0 && !this._selective);
      this._computeAll = false;
      this._selective = false;

      // XForms 2.0 `whitespace`: normalize values before anything is calculated from them
      if (this._hasWhitespace) {
        this._applyWhitespace(everything ? this.modelItems : this.changed);
      }

      this.computes = 0;

      this.subgraph = new DepGraph(false);
      if (everything) {
        this.changed = [];
        this.mainGraph.overallOrder(false).forEach(path => {
          this.compute(this.mainGraph.getNodeData(path), path);
        });
        this._settleRewired();
        return { graph: this.mainGraph, computes: this.computes };
      }

      // ### build the subgraph for all changed modelItems
      this.changed.forEach(modelItem => {
        this.subgraph.addNode(modelItem.path, modelItem.node);
        if (!this.mainGraph.hasNode(modelItem.path)) return;
        const dependents = this.mainGraph.dependantsOf(modelItem.path, false).reverse();
        // the first of the dependents in graph order: the item itself, if it depends on itself
        const firstDependent = dependents[dependents.length - 1];
        dependents.forEach(dep => {
          const val = this.mainGraph.getNodeData(dep);
          this.subgraph.addNode(dep, val);
          if (!dep.includes(':')) return;
          this.subgraph.addNode(dep.substring(0, dep.indexOf(':')), val);
          // if we find the dep to be first in list of dependents we are dependent on ourselves
          // not adding edge to modelItem.path
          if (dep !== firstDependent) {
            this.subgraph.addDependency(dep, modelItem.path);
          }
        });
      });

      // ### facets a change of structure can change, and what depends on them
      seeds.forEach(facetPath => {
        this.subgraph.addNode(facetPath, this.mainGraph.getNodeData(facetPath));
        this.mainGraph.dependantsOf(facetPath, false).forEach(dep => {
          this.subgraph.addNode(dep, this.mainGraph.getNodeData(dep));
        });
      });

      // ### what depends on one changed item may depend on what depends on another: the subgraph
      // has to order them as the main graph does
      const members = new Set();
      this.subgraph.overallOrder(false).forEach(path => members.add(path));
      members.forEach(path => {
        if (!this.mainGraph.hasNode(path)) return;
        this.mainGraph.directDependenciesOf(path).forEach(needed => {
          if (needed !== path && members.has(needed)) this.subgraph.addDependency(path, needed);
        });
      });
      // ### compute the subgraph
      this.subgraph.overallOrder(false).forEach(path => {
        if (this.mainGraph.hasNode(path)) this.compute(this.mainGraph.getNodeData(path), path);
      });
      this._settleRewired();
      this.changed = [];
      return { graph: this.subgraph, computes: this.computes };
    }

    /**
     * Checks `constraint` and `required` of the model items.
     *
     * @param {Node} [scope] if given, only model items for `scope` and its descendants (and
     *   attributes of those) are validated
     * @param {Iterable<[ModelItem, boolean]>} [inputValidity] what the inputs showing items say about
     *   their value, for those that have a say
     * @returns {boolean} whether everything validated is valid
     */
    validateItems(scope = null, inputValidity = []) {
      const inScope = node => {
        if (!scope) return true;
        if (!node) return false;
        if (node === scope) return true;
        // model items of JSON instances are no DOM nodes and can't be inside a DOM scope
        if (typeof node.nodeType !== 'number') return false;
        const element = node.nodeType === ATTRIBUTE_NODE ? node.ownerElement : node;
        return !!element && scope.contains(element);
      };
      // what a bind element declares is read from its attributes, a plain definition has properties
      const declared = (bind, facet) =>
        typeof bind.getAttribute === 'function' ? bind.getAttribute(facet) : bind[facet];

      let valid = true;
      this.modelItems.forEach(modelItem => {
        if (!inScope(modelItem.node)) return;
        // A node may be bound by several binds, also by inner ones without a `ref` of their own: all
        // constraints have to be true, one required is enough.
        const binds = [
          ...new Set(modelItem.binds.filter(Boolean).flatMap(b => [b, ...(b.selfBinds?.() ?? [])])),
        ];
        if (binds.length === 0) return;
        const evaluationScope = this.evaluationScope(modelItem);

        const alertsBefore = modelItem.alerts.join('\n');
        const constraints = binds.map(b => declared(b, 'constraint')).filter(Boolean);
        const context = modelItem.node || modelItem.lens;
        if (constraints.length !== 0 && context) {
          const failing = binds.filter(b => {
            const c = declared(b, 'constraint');
            return c && !evaluateXPathToBoolean(c, context, evaluationScope);
          });
          const compute = failing.length === 0;
          // several binds: alert only for the ones that fail (plus binds without constraint), and
          // for all of them again once none fails
          if (binds.length > 1 && (!compute || modelItem._alertsNarrowed)) {
            modelItem._alertsNarrowed = !compute;
            modelItem.cleanAlerts();
            binds
              .filter(b => compute || failing.includes(b) || !declared(b, 'constraint'))
              .forEach(b => {
                const alert = b.getAlert?.();
                if (alert) modelItem.addAlert(alert);
              });
          }
          if (modelItem.constraint !== compute) {
            modelItem.constraint = compute;
            modelItem.notify(); // Notify observers directly
          }
          // what is not relevant does not count, as in XForms
          if (!compute && modelItem.relevant) valid = false;
        }

        // the alerts a control shows are part of what it is told
        if (modelItem.alerts.join('\n') !== alertsBefore) modelItem.notify();

        const requireds = binds.map(b => declared(b, 'required')).filter(Boolean);
        if (requireds.length !== 0) {
          const compute = requireds.some(r => evaluateXPathToBoolean(r, context, evaluationScope));
          if (modelItem.required !== compute) {
            modelItem.required = compute;
            modelItem.notify(); // Notify observers directly
          }
          const value = modelItem.node ? modelItem.node.textContent : modelItem.value;
          const empty = value === '' || value === null || value === undefined;
          if (compute && empty && modelItem.relevant) valid = false;
        }
      });

      Array.from(inputValidity).forEach(([modelItem, inputValid]) => {
        if (!inScope(modelItem.node)) return;
        if (modelItem.nativeValid !== inputValid) {
          modelItem.nativeValid = inputValid;
          modelItem.notify();
        }
        if (!inputValid) valid = false;
      });

      return valid;
    }

    /**
     * Adds a ModelItem to modelItems (if not already present) and keeps the
     * path/node/lens indexes (_modelItemsByPath, _modelItemsByKey) in sync.
     * Safe to call repeatedly for the same item (idempotent).
     */
    _indexModelItem(mi) {
      mi.changes = this.changes;
      mi.registry = this;
      if (!this.modelItems.includes(mi)) {
        this.modelItems.push(mi);
        // it may inherit states of an ancestor
        this.changes.requestSweep();
      }
      if (mi.path) this._modelItemsByPath.set(mi.path, mi);
      const key = mi.node ?? mi.lens;
      if (key != null) this._modelItemsByKey.set(key, mi);
    }

    /**
     * Reassigns a ModelItem's `path` (eg. the repeat-insert "dewey rewrite" that
     * disambiguates a freshly inserted row's subtree) and keeps _modelItemsByPath
     * in sync. This is the single place that changes modelItem.path after initial
     * registration - a direct `mi.path = ...` assignment would leave the path
     * index stale.
     */
    _setModelItemPath(mi, newPath) {
      if (mi.path === newPath) return;
      if (mi.path) this._modelItemsByPath.delete(mi.path);
      mi.path = newPath;
      if (newPath) this._modelItemsByPath.set(newPath, mi);
    }

    /**
     * Removes a ModelItem from modelItems and its indexes.
     */
    _deindexModelItem(mi) {
      const index = this.modelItems.indexOf(mi);
      if (index !== -1) this.modelItems.splice(index, 1);
      if (mi.path) this._modelItemsByPath.delete(mi.path);
      const key = mi.node ?? mi.lens;
      if (key != null) this._modelItemsByKey.delete(key);
    }

    /**
     * Reassigns a ModelItem's backing node/lens (mutually exclusive) and keeps
     * _modelItemsByKey in sync. This is the single place that changes
     * modelItem.node/modelItem.lens after initial registration - any other
     * assignment would leave the key index stale.
     */
    _setModelItemTarget(modelItem, { node = null, lens = null } = {}) {
      const oldKey = modelItem.node ?? modelItem.lens;
      const newKey = lens ?? node;
      if (oldKey !== newKey) {
        if (oldKey != null) this._modelItemsByKey.delete(oldKey);
        if (newKey != null) this._modelItemsByKey.set(newKey, modelItem);
      }
      modelItem.node = node;
      modelItem.lens = lens;
    }

    registerModelItem(modelItem) {
      if (!modelItem) return null;

      const path = modelItem.path;

      const resetComputedState = mi => {
        // Tabula rasa for computed facets; keep identity (boundControls/observers)
        mi.readonly = ModelItem.READONLY_DEFAULT;
        mi.relevant = ModelItem.RELEVANT_DEFAULT;
        mi._parentModelItem = undefined;
        mi.required = ModelItem.REQUIRED_DEFAULT;
        mi.constraint = ModelItem.CONSTRAINT_DEFAULT;
        mi.type = ModelItem.TYPE_DEFAULT;

        // common extras in Fore's ModelItem
        if ('valid' in mi) mi.valid = true;
        if ('enabled' in mi) mi.enabled = true;
        mi.changed = false;

        // observer/dependency bookkeeping (safe to reset; will be rebuilt)
        if (mi.dependencies && typeof mi.dependencies.clear === 'function') mi.dependencies.clear();
        if (mi.stateExpressions) mi.stateExpressions = {};
        if (mi.state) mi.state = {};
      };

      const retarget = (target, source, merge = false) => {
        // point to current backing node/lens
        if (source.lens) {
          this._setModelItemTarget(target, { lens: source.lens });
        } else if (source.node) {
          this._setModelItemTarget(target, { node: source.node });
        }

        // keep metadata current
        if (source.ref) target.ref = source.ref;
        if (source.bind) {
          target.bind = source.bind;
          // a node bound by several fx-binds collects all of them; the first registration
          // after a rebuild starts the list afresh
          if (merge) {
            if (!target.binds.includes(source.bind)) target.binds.push(source.bind);
          } else {
            target.binds = [source.bind];
          }
        }
        if (source.instanceId) target.instanceId = source.instanceId;
        if (source.fore) target.fore = source.fore;

        // ✅ IMPORTANT: do NOT copy value!
        // For XML nodes, assigning `value` sets `node.textContent` and can delete child elements.

        resetComputedState(target);

        if (!target.boundControls) target.boundControls = [];
      };

      // ---- during a rebuild: take over the item of the previous one ----
      const prev = path && !this._modelItemsByPath.has(path) ? this._takePrevious(modelItem) : null;
      if (prev) {
        if (prev.isSynthetic && modelItem.bind) prev._boundByRebuild = true;
        // the node may have moved
        prev.path = path;
        retarget(prev, modelItem);
        this._indexModelItem(prev);
        return prev;
      }

      // ---- normal path ----
      if (!path) {
        // No path => can't reuse; keep as-is
        this._indexModelItem(modelItem);
        return modelItem;
      }

      const existing = this._modelItemsByPath.get(path);
      if (!existing) {
        // New canonical item
        resetComputedState(modelItem);
        this._indexModelItem(modelItem);
        return modelItem;
      }

      // Re-target canonical item
      retarget(existing, modelItem, true);
      return existing;
    }

    /**
     * (Recursively) remove the model item of a node.
     * @param {Node} node - The node for which to remove the model item
     */
    removeModelItem(node) {
      if (!node) return;

      // Support both XML nodes (mi.node) and JSON lens nodes (mi.lens)
      const mi = this._modelItemsByKey.get(node);

      // The model item is not always there. Might be the case if a node is 'skipped' during rendering.
      // It may still have descendants that can have model items.
      if (mi) {
        // before it is gone: whoever shows this item has to hear about it
        this.changes.remove(mi);
        this._deindexModelItem(mi);
      }

      // what is below: child nodes, attributes, or the members of a JSON lens
      const below = node.__jsonlens__
        ? node.children
        : [...Array.from(node.attributes ?? []), ...Array.from(node.childNodes ?? [])];
      Array.from(below ?? []).forEach(child => this.removeModelItem(child));
    }

    /** points the model items of a JSON lens, and of what is below it, at the lens replacing it */
    _followLens(before, after) {
      const item = this.getModelItem(before);
      if (item) this._setModelItemTarget(item, { lens: after });
      before.children.forEach((child, index) => this._followLens(child, after.children[index]));
    }

    /**
     * Removes nodes or JSON lenses from their instance, and their model items. Document nodes, the
     * root of an instance and readonly data stay as they are.
     *
     * @param {(Node|object)[]} nodes
     * @returns {{removed: (Node|object)[], refused: (Node|object)[]}} what was removed, and what was
     *   not because it is readonly
     */
    deleteNodes(nodes) {
      const removed = [];
      const refused = [];
      const lenses = Array.from(nodes).filter(node => node?.__jsonlens__ && node.parent);
      const parents = [];
      Array.from(nodes)
        .filter(node => node && !node.__jsonlens__)
        .forEach(node => {
          const parent = node.nodeType === ATTRIBUTE_NODE ? node.ownerElement : node.parentNode;
          // never a document, a fragment or the root element
          if (
            !parent ||
            parent.nodeType === DOCUMENT_NODE ||
            parent.nodeType === DOCUMENT_FRAGMENT_NODE
          )
            return;
          if (this.isReadonly(node)) {
            refused.push(node);
            return;
          }
          if (node.nodeType === ATTRIBUTE_NODE) parent.removeAttributeNode(node);
          else parent.removeChild(node);
          this.removeModelItem(node);
          removed.push(node);
          parents.push(parent);
        });

      // one `set` per parent rebuilds its children: no stale rows
      const byParent = new Map();
      lenses.forEach(lens =>
        byParent.set(lens.parent, [...(byParent.get(lens.parent) ?? []), lens]),
      );
      byParent.forEach((children, parent) => {
        const allowed = children.filter(lens => {
          if (!this.isReadonly(lens)) return true;
          refused.push(lens);
          return false;
        });
        const leaving = new Set(allowed.map(lens => lens.keyOrIndex));
        if (leaving.size === 0) return;
        const staying = parent.children.filter(lens => !leaving.has(lens.keyOrIndex));
        if (Array.isArray(parent.value)) {
          parent.set(parent.value.filter((_member, index) => !leaving.has(index)));
        } else if (parent.value && typeof parent.value === 'object') {
          const next = { ...parent.value };
          leaving.forEach(key => delete next[key]);
          parent.set(next);
        } else {
          return;
        }
        allowed.forEach(lens => {
          this.removeModelItem(lens);
          removed.push(lens);
        });
        // `set` made new lenses of the others: their items go with them
        staying.forEach((lens, index) => this._followLens(lens, parent.children[index]));
      });

      if (removed.length !== 0) {
        // JSON members are not read through a facade: everything has to be computed
        if (lenses.length === 0) this.structureChanged(parents, removed);
        else this.structureChanged();
      }
      return { removed, refused };
    }

    /**
     * XForms 2.0 `whitespace` bind property (`preserve` | `remove` | `trim` | `collapse` |
     * `normalize`). Rewrites the string value of simple-content nodes, silently: the items are
     * either in `changed` (and get refreshed anyway) or processed in the initial full pass.
     * Whitespace is any character with Unicode property WSpace=Y.
     *
     * @param {ModelItem[]} items
     */
    _applyWhitespace(items) {
      const WS =
        '[\\t\\n\\v\\f\\r \\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000]';
      const ops = {
        remove: v => v.replace(new RegExp(`${WS}+`, 'g'), ''),
        trim: v => v.replace(new RegExp(`^${WS}+|${WS}+$`, 'g'), ''),
        collapse: v => v.replace(new RegExp(`${WS}+`, 'g'), ' '),
        normalize: v =>
          v.replace(new RegExp(`${WS}+`, 'g'), ' ').replace(new RegExp(`^ | $`, 'g'), ''),
      };
      items.forEach(mi => {
        const mode = mi.binds?.find(b => b.whitespace)?.whitespace;
        const op = ops[mode];
        if (!op) return; // `preserve` or unknown
        const { node } = mi;
        if (node) {
          // simpleContent only
          if (node.nodeType === ELEMENT_NODE && node.children.length !== 0) return;
          const old = node.nodeType === ATTRIBUTE_NODE ? node.nodeValue : node.textContent;
          const value = op(old);
          if (value === old) return;
          if (node.nodeType === ATTRIBUTE_NODE) node.nodeValue = value;
          else node.textContent = value;
          this.changes.touch(mi, { oldValue: old });
        } else if (mi.lens) {
          const old = mi.lens.get();
          if (typeof old !== 'string') return;
          const value = op(old);
          if (value === old) return;
          mi.lens.set(value);
          this.changes.touch(mi, { oldValue: old });
        }
      });
    }

    /**
     * XForms 2.0 `initial` bind property: evaluates the expression once per model item (tracked in
     * `_initialDone`, which survives rebuilds), overwriting any existing value. A failing
     * expression yields the empty string.
     *
     * XML values are written as strings, JSON values keep the type of the result.
     *
     * Values are written silently (no notify/addChanged): this runs inside rebuild(), and a
     * non-empty `changed` list would make the following recalculate() skip the full graph pass.
     * Only called when at least one bind declares `initial`.
     */
    _applyInitial() {
      this.modelItems.forEach(mi => {
        const expr = mi.binds.find(b => b.initial)?.initial;
        if (!expr || !mi.path || this._initialDone.has(mi)) return;
        this._initialDone.add(mi);

        if (!mi.node && !mi.lens) return;
        const context = mi.node || mi.lens;

        let value;
        try {
          if (mi.lens) {
            // JSON values are typed: keep the atomic result (10 stays a number) instead of stringifying
            const first = evaluateXPath(expr, context, this.evaluationScope(mi))[0];
            value = first?.__jsonlens__ ? first.value : first;
            if (value === undefined || value === null) value = '';
          } else {
            value = evaluateXPathToString(expr, context, this.evaluationScope(mi));
          }
        } catch (e) {
          value = '';
        }

        if (mi.lens) {
          mi.lens.set(value);
        } else if (mi.node.nodeType === ATTRIBUTE_NODE) {
          mi.node.nodeValue = value;
        } else {
          mi.node.textContent = value;
        }
      });
    }

    /**
     * Whether something was changed after which a bind selects other nodes, eg. because of a
     * predicate in its `ref` (issue #125). Only a rebuild brings the model items up to date then.
     *
     * @returns {boolean}
     */
    refPredicateNeedsRebuild() {
      return this.changed.length !== 0 && this._selectionOutdated();
    }

    /**
     * (re-) computes a modelItem.
     * @param {Node} node - the node the modelItem is attached to
     * @param {string} path - the canonical XPath of the node
     */
    compute(node, path) {
      // Nodes in dep graphs can be transient during JSON insert/rebuild windows.
      // Preserve depGraph semantics, but avoid crashing when a ModelItem is momentarily missing.

      // Resolve facet property (eg. "$data/movies[3]/title:relevant")
      const isFacetPath = typeof path === 'string' && path.includes(':');
      if (!isFacetPath) return;

      const property = path.split(':')[1];
      if (!property) return;

      // Try to resolve the model item primarily by node, but fall back to canonical path.
      // The depGraph stores node data that may not be the same object identity after lens rebuild.
      let modelItem = this.getModelItem(node);

      if (
        !modelItem &&
        node &&
        (node.__jsonlens__ === true || typeof node.getPath === 'function')
      ) {
        try {
          const instanceId = node.instanceId || 'default';
          const canonical = getPath(node, instanceId);
          modelItem = this.getModelItem(canonical);
        } catch (_e) {
          // ignore
        }
      }

      // If still missing, fall back to the prefix path of the facet node.
      // eg. "$data/movies[3]/title:relevant" => "$data/movies[3]/title"
      if (!modelItem) {
        const basePath = path.substring(0, path.indexOf(':'));
        modelItem = this.getModelItem(basePath);
      }

      // ✅ Minimal fix: don't crash the update cycle if the ModelItem doesn't exist.
      // This can happen during insert/delete when rebuild retargeting is in progress.
      if (!modelItem) {
        return;
      }

      this._readsOfFacet.byExpression.clear();
      this._readsOfFacet.node = modelItem.node;

      if (modelItem && typeof path === 'string') {
        // calculate (and initial) belong to one bind; take the first bind declaring it
        const expr =
          property === 'calculate'
            ? modelItem.binds.find(b => b.calculate)?.calculate
            : modelItem.bind?.[property];
        const context = modelItem.node || modelItem.lens;

        if (property === 'calculate') {
          const scope = this.evaluationScope(modelItem);
          let compute = this._evaluateFacet(
            modelItem,
            { property, facetPath: path, expr },
            (domFacade, onError) =>
              evaluateXPath(expr, context, scope, {}, { onError }, domFacade),
            readInFull,
          );
          // a calculated value is the string value of what the expression selects
          if (!modelItem.lens && Array.isArray(compute) && compute.some(v => v?.nodeType)) {
            const [first] = compute;
            compute = first.nodeType ? (first.textContent ?? first.nodeValue) : first;
          }
          if (modelItem.lens && Array.isArray(compute)) {
            // JSON values are typed: store the first atomic result (or the value of a result node)
            const first = compute[0];
            compute = first?.__jsonlens__ ? first.value : (first ?? '');
          }
          modelItem.value = compute;
          modelItem.readonly = true; // calculated nodes are always readonly
          modelItem.notify(); // Notify observers directly
        } else if (property !== 'constraint' && property !== 'type') {
          // ### re-compute the Boolean value of all facets expect 'constraint' and 'type' which are handled in revalidate()
          // Several binds on one node: relevant needs all to be true, required and readonly
          // only one (a calculated node is always readonly).
          const exprs = modelItem.getFacetExpressions(property);
          if (exprs.length !== 0) {
            const scope = this.evaluationScope(modelItem);
            const test = e =>
              this._evaluateFacet(
                modelItem,
                { property, facetPath: path, expr: e },
                (domFacade, onError) =>
                  evaluateXPathToBoolean(e, context, scope, { domFacade, onError }),
              );
            let compute;
            if (property === 'relevant') {
              compute = exprs.every(test);
            } else {
              compute = exprs.some(test);
              if (property === 'readonly' && modelItem.binds.some(b => b.calculate)) compute = true;
            }
            modelItem[property] = compute;
            // modelItem.notify(); // Notify observers directly
            this.changes.touch(modelItem);
          }
        }
        this._rewire(modelItem, property, path);
        this._readsOfFacet.byExpression.clear();
        this.computes += 1;
      }
    }

    /**
     * The binds whose declarations say what a computed facet reads now, `null` if what the graph was
     * built with still holds.
     */
    _bindsToRewire(modelItem, property, facetPath) {
      if (!modelItem.node || !this.mainGraph.hasNode(facetPath)) return null;
      // `constraint` is checked for every item by revalidate(), a calculated node is always readonly
      if (property === 'constraint' || property === 'type') return null;
      if (property === 'readonly' && modelItem.binds.some(b => b.calculate)) return null;
      const binds = modelItem.binds.filter(b => b[property] && b.bindType === 'xml');
      const complete = !incompleteFacets(this.mainGraph).has(facetPath);
      if (complete && !binds.some(b => readsDependOnValues(b[property]))) return null;
      return binds;
    }

    /**
     * Evaluates one expression of a facet. If what the facet reads has to be collected afterwards,
     * see _rewire(), the reads are noted in the same pass, so that the expression is not evaluated
     * twice. Where that pass cannot have seen everything, nothing is noted and _rewire() evaluates
     * again.
     *
     * @param {ModelItem} modelItem
     * @param {{property: string, facetPath: string, expr: string}} facet
     * @param {(domFacade: object|null, onError?: () => void) => *} evaluate
     * @param {(result: *) => boolean} [seenAll] whether a result says that all of it was read
     */
    _evaluateFacet(modelItem, { property, facetPath, expr }, evaluate, seenAll = () => true) {
      if (!this._bindsToRewire(modelItem, property, facetPath)) return evaluate(null);
      let failed = false;
      let result;
      const refs = xmlReferences(facade => {
        result = evaluate(facade, () => {
          failed = true;
        });
      });
      // a failing expression reads more once it works: how much is not known
      if (!failed && seenAll(result)) this._readsOfFacet.byExpression.set(expr, refs);
      return result;
    }

    /**
     * Keeps the dependencies of a computed facet up to date, see readsDependOnValues() and
     * incompleteFacets().
     * A facet that gained a dependency is noted: it may have been computed too early.
     */
    _rewire(modelItem, property, facetPath) {
      const binds = this._bindsToRewire(modelItem, property, facetPath);
      if (!binds) return;
      const declarations = binds.map(bind => ({ definition: bind, context: bind.graphContext() }));
      // the paths of what is read are asked for many nodes at once: positions are looked up once
      const gained = withCachedPositions(() =>
        rewireFacet(this.mainGraph, { node: modelItem.node, facetPath }, declarations),
      );
      if (gained) {
        this._rewired.add(facetPath);
      }
    }

    /**
     * Computes again what gained a dependency while being computed, and everything depending on it:
     * the order of the pass did not know about that dependency.
     */
    _settleRewired() {
      // each round can only be needed if the one before reached further down a chain of facets
      let rounds = this.mainGraph.size();
      while (this._rewired.size > 0 && rounds > 0) {
        rounds -= 1;
        const pending = Array.from(this._rewired);
        this._rewired.clear();
        pending.forEach(facetPath => {
          if (!this.mainGraph.hasNode(facetPath)) return;
          const affected = [facetPath, ...this.mainGraph.dependantsOf(facetPath, false).reverse()];
          affected.forEach(path => {
            if (this.mainGraph.hasNode(path)) this.compute(this.mainGraph.getNodeData(path), path);
          });
        });
      }
      this._rewired.clear();
    }

    /**
     * What happened to the model items since the last call.
     *
     * @returns {import('../model/changeset.js').Changeset}
     */
    takeChanges() {
      return this.changes.take(() => this.modelItems);
    }

    /** a value written by a client stays: `initial` does not replace it later */
    nodeWritten(modelItem) {
      if (this.inited) this._initialDone.add(modelItem);
    }

    addChanged(modelItem) {
      this.nodeWritten(modelItem);
      if (this.inited) {
        this.changed.push(modelItem);
      }
    }

    /**
     * Whether a node or JSON lens may not be changed: it is readonly itself, or inherits that from an
     * ancestor. Nodes without a model item only inherit.
     *
     * @param {Node|object} target
     * @returns {boolean}
     */
    isReadonly(target) {
      let current = target;
      while (current) {
        const item = this.getModelItem(current);
        if (item) return item.readonly;
        if (current.__jsonlens__) current = current.parent;
        else if (current.nodeType === ATTRIBUTE_NODE) current = current.ownerElement;
        else current = current.parentNode;
      }
      return false;
    }

    /**
     * The one place where a write to readonly data is refused: records the error and tells the
     * caller to leave the data alone.
     *
     * @param {Node|object} target the node or JSON lens to be written to or inserted into
     * @param {string} expr the expression the target was selected with, for the message
     * @param {string} [change] what was about to happen
     * @returns {boolean} true if `target` is readonly: nothing must be changed then
     */
    refuseReadonly(target, expr, change = 'written to') {
      if (!this.isReadonly(target)) return false;
      this._errors.push({ expr, message: readonlyMessage(expr, change) });
      return true;
    }

    /**
     * Inserts a value into a JSON array. JSON members are not read through a facade: everything
     * has to be computed again then. The model is not updated.
     *
     * @param {object} array the lens of the array
     * @param {*} value
     * @param {number} index 0-based
     */
    insertIntoArray(array, value, index) {
      array.insert(value, index);
      this.structureChanged();
    }

    /**
     * Writes the value of the node or lens of a model item. What was below the node is gone then,
     * and so are the items of it. The model is not updated.
     *
     * @param {ModelItem} item
     * @param {*} next the new value
     * @returns {boolean} whether the value changed
     */
    writeValue(item, next) {
      this.nodeWritten(item);
      if (item.value === next) return false;

      // attributes have no children
      const replaced = Array.from((item.lens ?? item.node).children ?? []);
      item.value = next;
      this.addChanged(item);
      replaced.forEach(child => this.removeModelItem(child));
      if (replaced.length !== 0) {
        this.changes.restructure();
        this._reselect();
      }
      return true;
    }

    /**
     * Find a ModelItem by exact node or path
     * @param {Node|string} nodeOrPath
     * @returns {ModelItem|null}
     */
    getModelItem(nodeOrPath) {
      if (nodeOrPath == null) return null;

      // Path lookup
      if (typeof nodeOrPath === 'string') {
        const key = nodeOrPath.includes(':')
          ? nodeOrPath.substring(0, nodeOrPath.indexOf(':'))
          : nodeOrPath;
        return this._modelItemsByPath.get(key) ?? null;
      }

      // Node/lens lookup
      return this._modelItemsByKey.get(nodeOrPath) ?? null;
    }

    /**
     * Reverse-lookup: given an XML node, find the id of the fx-instance whose document owns it.
     *
     * Used to canonicalize the path of a node referenced *across instances* (e.g. a `relevant`
     * expression on a bind in instance A that reads a node from instance B) -- the referenced
     * node's own instance id must be used, not the id of the instance the bind itself is on.
     *
     * @param {Node} node
     * @returns {string|null}
     */
    getInstanceIdForNode(node) {
      if (!node || node.nodeType === undefined) return null;
      const doc = node.nodeType === DOCUMENT_NODE ? node : node.ownerDocument;
      if (!doc) return null;

      const match = Array.from(this.instances).find(inst => inst.getInstanceData?.() === doc);
      return match ? match.id : null;
    }
  };
