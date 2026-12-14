import { withModelState } from './model/model-state.js';
import { Fore } from './fore.js';
import './fx-instance.js';
import { parseJsonRef, withCachedPositions } from './xpath-path.js';
// also registers how a page element becomes an evaluation context
import { evaluateXPathToNodes } from './xpath-evaluation.js';
import { XPathUtil } from './xpath-util.js';
import { getLensForNode } from './json/JSONNode.js';
import { UndoManager } from './UndoManager.js';

/**
 * The model of this Fore scope. It holds all the instances, bindings, submissions and custom
 * functions that are required.
 *
 * The model is updated by executing rebuild (as needed), recalculate and revalidate in turn.
 *
 * After the cycle is run all modelItems have updated their state to reflect latest computations.
 *
 */
const lastStepNameCache = new Map();

/**
 * The local name the last step of a (simple) ref selects, or null if that can't be told for sure.
 * Only plain name tests (`a/b[pred]/c:d`, `@x`, `a/@c:x`) are resolved; anything else
 * (functions, unions, `*`, `.`, axes, ...) returns null so callers fall back to evaluating the ref.
 *
 * @param {string} ref
 * @returns {string|null}
 */
function lastStepLocalName(ref) {
  if (typeof ref !== 'string') return null;
  if (lastStepNameCache.has(ref)) return lastStepNameCache.get(ref);
  let result = null;
  // Split on top-level '/', ignoring anything in predicates; bail out on unions/functions/axes.
  let depth = 0;
  let quote = null;
  let lastSlash = -1;
  let simple = true;
  for (let i = 0; i < ref.length && simple; i += 1) {
    const ch = ref[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
    } else if (depth === 0) {
      if (ch === '/') lastSlash = i;
      else if (ch === '|' || ch === '(' || ch === ')' || (ch === ':' && ref[i + 1] === ':'))
        simple = false;
    }
  }
  if (simple && depth === 0 && !quote) {
    let step = ref.slice(lastSlash + 1);
    const bracket = step.indexOf('[');
    if (bracket !== -1) step = step.slice(0, bracket);
    step = step.trim();
    const m = /^@?(?:[A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*)$/.exec(step);
    if (m) result = m[1];
  }
  lastStepNameCache.set(ref, result);
  return result;
}

export class FxModel extends withModelState(HTMLElement) {
  static dataChanged = false;

  constructor() {
    super();
    // this.id = '';

    /**
     * @type {import('./fx-instance.js').FxInstance[]}
     */
    this.instances = [];
    this.defaultContext = {};

    this.modelConstructed = false;
    this.attachShadow({ mode: 'open' });
    this.fore = {};
    this.undoManager = new UndoManager(this);

    /**
     * Set by initData() of a subtree while it triggers updateModel(): the root rebuild() re-scans
     * for create-nodes instead of the whole form.
     * @type {HTMLElement|null}
     */
    this._initDataRoot = null;

    this.debugInfo = {
      debugId: `model-${Math.random().toString(36).slice(2, 9)}`,
      createdAt: performance.now(),
      modelConstructCount: 0,
      updateModelCount: 0,
      rebuildCount: 0,
      recalculateCount: 0,
      revalidateCount: 0,
      lastUpdateAt: null,
      lastCycle: null,
    };
  }

  getDebugInfo(options = {}) {
    const info = {
      ...this.debugInfo,
      constructed: this.modelConstructed,
      inited: this.inited,
      instanceCount: this.instances.length,
      modelItemCount: this.modelItems.length,
      instances: this.instances.map(instance => instance.getDebugInfo?.()),
      modelItems: this.modelItems.map(item => item.getDebugInfo?.()),
    };

    if (options.includeGraphs === true) {
      info.graphs = this.getDebugGraphInfo();
    }

    return info;
  }

  getDebugGraphInfo() {
    return {
      computes: this.computes,
      mainGraph: this.getDebugGraphSummary(this.mainGraph),
      subGraph: this.getDebugGraphSummary(this.subgraph),
    };
  }

  getDebugGraphSummary(graph) {
    if (!graph) {
      return null;
    }

    const nodes = Object.keys(graph.nodes || {});
    const outgoingEdges = graph.outgoingEdges || {};
    const incomingEdges = graph.incomingEdges || {};
    const calculationOrder = this.getDebugGraphOrder(graph);

    return {
      nodeCount: typeof graph.size === 'function' ? graph.size() : nodes.length,
      edgeCount: this.getDebugEdgeCount(outgoingEdges),
      outgoingEdgeCount: this.getDebugEdgeCount(outgoingEdges),
      incomingEdgeCount: this.getDebugEdgeCount(incomingEdges),
      computeNodeCount: nodes.filter(node => typeof node === 'string' && node.includes(':')).length,
      calculationOrderCount: calculationOrder.length,
      calculationOrder: calculationOrder.map((path, index) =>
        this.getDebugGraphNodeInfo(graph, path, index),
      ),
    };
  }

  getDebugGraphOrder(graph) {
    if (!graph || typeof graph.overallOrder !== 'function') {
      return [];
    }

    try {
      return graph.overallOrder(false);
    } catch (error) {
      return [];
    }
  }

  getDebugEdgeCount(edgeMap = {}) {
    return Object.values(edgeMap).reduce((count, edges) => {
      return count + (Array.isArray(edges) ? edges.length : 0);
    }, 0);
  }

  getDebugGraphNodeInfo(graph, path, index = 0) {
    let data = null;

    try {
      data = graph.getNodeData(path);
    } catch (error) {
      data = null;
    }

    const basePath =
      typeof path === 'string' && path.includes(':') ? path.substring(0, path.indexOf(':')) : path;

    const facet =
      typeof path === 'string' && path.includes(':') ? path.substring(path.indexOf(':') + 1) : null;

    const modelItem = this.getModelItem(basePath);

    return {
      index: index + 1,
      path,
      basePath,
      facet,
      isCompute: !!facet,
      ref: modelItem?.ref || null,
      instanceId: modelItem?.instanceId || null,
      value: modelItem?.value,
      dataType: data?.__jsonlens__
        ? 'json-lens'
        : data?.nodeType
          ? 'xml-node'
          : data === null || data === undefined
            ? null
            : typeof data,
      dependencies: graph.outgoingEdges?.[path] || [],
      dependants: graph.incomingEdges?.[path] || [],
    };
  }

  /**
   * @returns {import('./fx-fore.js').FxFore}
   */
  get formElement() {
    return this.parentElement;
  }

  connectedCallback() {
    this.setAttribute('inert', 'true');
    this.shadowRoot.innerHTML = `
            <slot></slot>
        `;

    /*
      this.addEventListener('model-construct-done', () => {
        // this.modelConstructed = true;
      },
      { once: true },
    );
*/

    this.skipUpdate = false;
    this.fore = this.parentNode;
  }

  /**
   * Get the correct fx-bind for this element. Assumes the refs of all binds are always downwards.
   *
   * @param {ChildNode | Attr} elementOrAttribute - the element or attribute to resolve
   *
   * @returns {import('./fx-bind.js').FxBind | null}
   */
  getBindForElement(elementOrAttribute) {
    if (typeof elementOrAttribute !== 'object' || !('nodeType' in elementOrAttribute)) {
      // We only do binds over nodes. Not JSON.
      return null;
    }
    /**
     * @type {import('./fx-bind.js').FxBind | FxModel}
     */
    let bindForParent;
    const parent =
      elementOrAttribute.nodeType === elementOrAttribute.ATTRIBUTE_NODE
        ? elementOrAttribute.ownerElement
        : elementOrAttribute.parentNode;
    if (!parent?.parentElement) {
      // The root. Search from here
      bindForParent = this;
    } else {
      bindForParent = this.getBindForElement(parent);
    }
    if (!bindForParent) {
      return null;
    }

    /**
     * @type {import('./fx-bind.js').FxBind[]}
     */
    const childBinds = Array.from(bindForParent.children).filter(c => c.nodeName === 'FX-BIND');
    const localName = elementOrAttribute.localName;
    for (const childBind of childBinds) {
      const ref = childBind.ref;
      // Cheap pre-filter: a ref ending in a plain name test can only select nodes of that name.
      // Without this every bind is evaluated at every level for every node looked up, which is
      // very slow in forms with many binds (and every lazily created model item does a lookup).
      const lastName = lastStepLocalName(ref);
      if (lastName !== null && localName && lastName !== localName) {
        continue;
      }
      const matches = evaluateXPathToNodes(ref, parent, childBind);
      if (matches.includes(elementOrAttribute)) {
        return childBind;
      }
    }
    return null;
  }

  /**
   * The ModelItem of a node: the one it has already, or a new one for nodes not explicitly bound via
   * fx-bind
   * @param {FxModel}           model        The model to create a model item for
   * @param {string}            ref          The XPath ref that led to this model item
   * @param {Node}              node         The node the XPath led to
   * @param {ForeElementMixin}   formElement  The form element making this model. Used to resolve variables against
   * @param {string}            [knownInstanceId] instance the node belongs to, when the caller already
   *                            resolved it per node (a touched node may live in a different instance
   *                            than the ref's primary one); falls back to deriving it from the ref
   * @returns {ModelItem}
   */
  static lazyCreateModelItem(model, ref, node, formElement, knownInstanceId = null) {
    const instanceId = knownInstanceId ?? XPathUtil.resolveInstance(formElement, ref);
    const instance = model.getInstance(instanceId);
    const fore = model.formElement;

    if (fore?.createNodes && (node === null || node === undefined)) {
      // Do not create the model item. It may be exchanged later when create-nodes actually made the node
      return null;
    }
    if (node === null || node === undefined) return null;

    let targetNode = Array.isArray(node) ? node[0] : node;
    const existing = model.getModelItem(targetNode);
    if (existing) return existing;

    // Wrap JSON primitives / raw values into a lens node when needed
    if (instance.type === 'json') {
      const parentLens = instance.nodeset;
      const parsedRef = parseJsonRef(ref);
      if (parsedRef && parsedRef.steps && parsedRef.steps.length > 0) {
        const key = parsedRef.steps[parsedRef.steps.length - 1];
        targetNode = getLensForNode(targetNode, parentLens, key, instanceId);
      }
    }

    return model.adoptNode({
      target: targetNode,
      instanceId,
      ref,
      bind: () => model.getBindForElement(targetNode),
      fore,
    });
  }

  /**
   * modelConstruct starts actual processing of the model by
   *
   * 1. loading instances if present or constructing one
   * 2. calling updateModel to run the model update cycle of rebuild, recalculate and revalidate
   *
   * @event model-construct-done is fired once all instances have been loaded or after generating instance
   *
   */
  async modelConstruct() {
    console.info(`📌 model-construct for #${this.parentNode.id}`);
    this.debugInfo.modelConstructCount += 1;

    // todo: documentation
    // stale snapshots must not survive a full model (re)construction
    this.undoManager.clear();
    // opt-in: without this attribute the manager stays a no-op and no instance
    // data is ever cloned, so normal (non-undo) forms pay nothing for this feature
    this.undoManager.enabled = this.hasAttribute('undo');
    if (this.hasAttribute('undo-depth')) {
      const depth = Number(this.getAttribute('undo-depth'));
      if (!Number.isNaN(depth) && depth > 0) {
        this.undoManager.maxDepth = depth;
      }
    }

    const undoIds = (this.getAttribute('undo-instances') || '').split(/\s+/).filter(Boolean);
    this.undoManager.instanceIds = undoIds.length ? new Set(undoIds) : null;

    // this.dispatchEvent(new CustomEvent('model-construct', { detail: this }));
    await Fore.dispatch(this, 'model-construct', { model: this });

    // console.time('instance-loading');
    const instances = this.querySelectorAll('fx-instance');
    if (instances.length > 0) {
      const promises = [];
      instances.forEach(instance => {
        promises.push(instance.init());
      });

      // Wait until all the instances are built
      await Promise.all(promises);
      this.instances = Array.from(instances);
      this._checkUndoInstances();
      // Build in-memory variable bindings for instances (Variant A: no <fx-var> DOM nodes).
      // These bindings are merged into XPath variable resolution by xpath-evaluation.js.
      if (this.formElement) {
        const bindings = Object.create(null);

        // $default always points to the model's default instance (first instance)
        // IMPORTANT: For JSON instances, bind RAW JS root so `?` lookup works.
        try {
          const defInst = this.getDefaultInstance();
          if (defInst) {
            const t = (defInst.getAttribute && defInst.getAttribute('type')) || defInst.type;
            bindings.default =
              t === 'json' ? defInst.getInstanceData() : defInst.getDefaultContext();
          }
        } catch (_e) {
          // ignore
        }
        // Also expose $<id> for explicitly id'ed instances
        this.instances.forEach(inst => {
          const explicitId = inst.getAttribute('id');
          if (!explicitId) return;
          // Do not overwrite $default binding; $default remains the first instance
          if (explicitId === 'default') return;

          const t = (inst.getAttribute && inst.getAttribute('type')) || inst.type;
          bindings[explicitId] = t === 'json' ? inst.getInstanceData() : inst.getDefaultContext();
        });
        this.formElement._instanceVarBindings = bindings;
      }
      // Await until the model-construct-done event is handled off
      this.modelConstructed = true;
      await Fore.dispatch(this, 'model-construct-done', { model: this });
      this.inited = true;

      this.updateModel();
    } else {
      // ### if there's no instance one will be created
      this.modelConstructed = true;
      await this.dispatchEvent(
        new CustomEvent('model-construct-done', {
          composed: false,
          bubbles: true,
          detail: { model: this },
        }),
      );
    }

    const functionlibImports = Array.from(this.querySelectorAll('fx-functionlib'));
    await Promise.all(functionlibImports.map(lib => lib.readyPromise));
    // console.timeEnd('instance-loading');
    this.inited = true;
  }
  /**
   * True unless the author asserted with `static` on the fx-instance that nothing in the model
   * depends on instance `id` (eg. a language file only read by controls and templates). Replacing
   * a static instance needs a refresh but no rebuild/recalculate/revalidate. The default instance
   * is never treated as static.
   * @param {string} id
   * @returns {boolean}
   */
  isInstanceUsedByBinds(id) {
    const first = this.instances?.[0];
    if (!id || !first || first.id === id) return true;
    return !this.instances.some(i => i.id === id && i.hasAttribute('static'));
  }

  /**
   * update action triggering the update cycle
   */
  updateModel() {
    this.debugInfo.updateModelCount += 1;
    this.debugInfo.lastUpdateAt = performance.now();

    this._refreshModelVariables();

    this.rebuild();
    /*
        if (this.skipUpdate){
            console.info('%crecalculate/revalidate skipped - no bindings', 'font-style: italic; background: #90a4ae; color:lightgrey; padding:0.3rem 5rem 0.3rem 0.3rem;display:block;width:100%;');
            return;
        }
*/
    // the timings of the cycle are noted by recalculate() and revalidate()
    this.recalculate();
    this.revalidate();
  }

  /**
   * Resolves the model whose undo history should record mutations reachable through
   * this model.
   *
   * A model that declares no `<fx-instance type="html">` of its own (e.g. a nested `fx-fore` that
   * only consumes a `shared` instance from an ancestor) operates entirely on data it
   * doesn't own. Its own `undoManager` would only ever see empty snapshots - not
   * merely non-undoable, but silently WRONG: `canUndo()`/`undo()` would still report
   * success against a snapshot that changes nothing. Such a model's undo/redo instead
   * delegates to the nearest ancestor `fx-fore` whose model actually owns instances,
   * mirroring the parent-lookup `getInstance()` uses for `shared` instances.
   *
   * Known gap: a model that owns SOME instances of its own but also mutates a shared
   * instance discovered via `getInstance()`'s broader page-wide search (not a direct
   * ancestor) is not covered here - only the "no instances of my own" case is.
   *
   * @returns {import('./UndoManager.js').UndoManager}
   */
  getEffectiveUndoManager() {
    if (this.instances.length > 0) return this.undoManager;
    const parentFore =
      this.fore.parentNode?.nodeType === Node.DOCUMENT_FRAGMENT_NODE
        ? this.fore.parentNode.host?.closest('fx-fore')
        : this.fore.parentNode?.closest('fx-fore');
    const parentModel = parentFore?.getModel();
    if (parentModel && parentModel !== this) {
      return parentModel.getEffectiveUndoManager();
    }
    return this.undoManager;
  }

  /** reports ids in `undo-instances` which no instance of this model has */
  _checkUndoInstances() {
    this.undoManager.instanceIds?.forEach(id => {
      if (id === 'default' || this.instances.some(instance => instance.id === id)) return;
      console.warn(`undo-instances: there is no instance with id "${id}" in this model`);
    });
  }

  /**
   * restores instance data to the state before the last undoable action chain.
   * Callers are responsible for running updateModel() and a refresh afterwards.
   *
   * @returns {boolean} true if a step was undone
   */
  undo() {
    return this.getEffectiveUndoManager().undo();
  }

  /**
   * re-applies the most recently undone action chain.
   * Callers are responsible for running updateModel() and a refresh afterwards.
   *
   * @returns {boolean} true if a step was redone
   */
  redo() {
    return this.getEffectiveUndoManager().redo();
  }

  canUndo() {
    return this.getEffectiveUndoManager().canUndo();
  }

  canRedo() {
    return this.getEffectiveUndoManager().canRedo();
  }

  rebuild() {
    this.debugInfo.rebuildCount += 1;
    const started = performance.now();
    try {
      this._rebuild();
    } finally {
      // belongs to the next update cycle, see recordCycle()
      this._rebuildMs = (this._rebuildMs || 0) + (performance.now() - started);
    }
  }

  _rebuild() {
    this.startRebuild();

    const binds = this.querySelectorAll('fx-model > fx-bind');
    if (binds.length === 0) {
      this.skipUpdate = true;
      // keeps the lazily created items
      this.finishRebuild();
      return;
    }

    // selecting does not change the data
    withCachedPositions(() => binds.forEach(bind => bind.init(this)));

    if (this.formElement.createNodes && !this._structureOnly) {
      // When the rebuild was triggered by initData() of a subtree (new repeat item, included
      // content) only that subtree can lack nodes: scanning the whole form again is wasted work.
      const scope = this._initDataRoot;
      this.formElement.initData(scope?.isConnected ? scope : undefined);
    }

    this.finishRebuild();

    Fore.dispatch(this, 'rebuild-done', { maingraph: this.mainGraph });
  }

  /**
   * recalculation of all modelItems. Uses dependency graph to determine order of computation.
   *
   * todo: use 'changed' flag on modelItems to determine subgraph for recalculation. Flag already exists but is not used.
   */
  /**
   * XForms 2.0: model variables are evaluated in document order immediately before
   * rebuild, recalculate and refresh — never reactively in between. Called from
   * updateModel() (before rebuild) and recalculate(), which covers both update paths
   * (actions run recalculate/revalidate/refresh without updateModel).
   *
   * The dependency graph is variable-blind: facet expressions referencing $var have
   * no edge to the nodes the variable reads. When a model variable changed at this
   * evaluation point, coarsely invalidate by clearing `changed` so recalculate runs
   * the full graph instead of the changed-nodes subgraph.
   *
   * @private
   */
  _refreshModelVariables() {
    let modelVariablesChanged = false;
    this.querySelectorAll('fx-var').forEach(variable => {
      if (typeof variable.refreshAndReportChange === 'function') {
        if (variable.refreshAndReportChange()) {
          modelVariablesChanged = true;
        }
      }
    });
    if (modelVariablesChanged) {
      this.changed = [];
      // also after a change of structure, which alone computes only what it concerns
      this._computeAll = true;
    }
  }

  async recalculate() {
    this.debugInfo.recalculateCount += 1;
    // computing is synchronous, only the event is awaited
    const rebuiltBefore = this._rebuildMs || 0;
    const started = performance.now();
    const result = this.recalculateValues();
    if (result) {
      this._recordCycle(started, rebuiltBefore, result);
      await Fore.dispatch(this, 'recalculate-done', result);
    }
  }

  /**
   * Notes an update cycle for the debugger: every recalculation is one, whether `updateModel()` or
   * the actions of a block ran it. The rebuilds since the last cycle count to it, also those made
   * while recalculating, which are not counted as recalculation. `revalidate()` completes it.
   *
   * @param {number} started when the recalculation began
   * @param {number} rebuiltBefore the time rebuilt before it began
   * @param {{computes: number}} result
   */
  _recordCycle(started, rebuiltBefore, result) {
    const end = performance.now();
    const rebuildMs = this._rebuildMs || 0;
    this._rebuildMs = 0;
    const recalculateMs = end - started - (rebuildMs - rebuiltBefore);
    this._openCycle = this.debugInfo.lastCycle = {
      timestamp: end,
      rebuildMs,
      recalculateMs,
      revalidateMs: null,
      totalMs: rebuildMs + recalculateMs,
      computes: result.computes ?? this.computes ?? 0,
      modelItemCount: this.modelItems.length,
    };
  }

  _getNativeValidity(widget) {
    if (!widget?.validity) return true;

    let nativeValid = widget.validity.valid;

    // Browsers do not consistently report minlength/maxlength violations
    // for values assigned programmatically. Fore values are often updated
    // programmatically, so enforce these two constraints explicitly.
    const value = widget.value ?? '';

    const minlength = widget.getAttribute('minlength');
    if (minlength !== null && value !== '') {
      const min = Number.parseInt(minlength, 10);
      if (!Number.isNaN(min) && value.length < min) {
        nativeValid = false;
      }
    }

    const maxlength = widget.getAttribute('maxlength');
    if (maxlength !== null) {
      const max = Number.parseInt(maxlength, 10);
      if (!Number.isNaN(max) && value.length > max) {
        nativeValid = false;
      }
    }

    return nativeValid;
  }

  /**
   * Recomputes validity (`constraint`, `required` and native widget validity).
   *
   * Model alerts are given on 'fx-bind' elements as either attribute `alert` or as `fx-alert` child
   * elements.
   *
   * @param {Node} [scope] if given, only model items for `scope` and its descendants (and
   *   attributes of those) are validated. Used by `fx-submission` to validate just the data it
   *   submits. Without a scope the whole model is validated.
   * @returns {boolean} whether everything validated is valid
   */
  revalidate(scope = null) {
    this.debugInfo.revalidateCount += 1;
    const started = performance.now();
    const valid =
      this.modelItems.length === 0 ? true : this.validateItems(scope, this._nativeValidities());
    // validating a part of the data for a submission is no part of the cycle
    const cycle = this._openCycle;
    if (cycle && !scope) {
      const end = performance.now();
      cycle.revalidateMs = end - started;
      cycle.totalMs += cycle.revalidateMs;
      cycle.timestamp = end;
      this._openCycle = null;
    }
    return valid;
  }

  /**
   * What the widgets of the form's controls say about their value (browser constraint validation).
   * Reads `ValidityState` without side effects: `widget.validity` is a live property and, unlike
   * `checkValidity()`, fires no events. querySelector rather than getWidget(), which would create a
   * fallback input.
   *
   * @returns {[import('./modelitem.js').ModelItem, boolean][]}
   */
  _nativeValidities() {
    const validities = [];
    this.fore.querySelectorAll('fx-control').forEach(control => {
      if (!control.modelItem) return;
      const widget = control.querySelector('.widget, input');
      if (widget?.validity) validities.push([control.modelItem, this._getNativeValidity(widget)]);
    });
    return validities;
  }

  /**
   * get the default evaluation context for this model.
   * @returns {Element}
   */
  getDefaultContext() {
    return this.instances[0].getDefaultContext();
  }

  /**
   * @returns {import('./fx-instance.js').FxInstance}
   */
  getDefaultInstance() {
    /*
        if (this.instances.length === 0) {
            throw new Error('No instances defined. Fore cannot work without any <data/> elements.');
        }
*/
    if (this.instances.length) {
      return this.instances[0];
    }
    return this.getInstance('default');
  }

  getDefaultInstanceData() {
    return this.instances[0].getInstanceData();
  }

  /**
   * @returns {import('./fx-instance.js').FxInstance}
   */
  getInstance(id) {
    let found = null;

    // default instance is first instance in this model
    if (id === 'default') {
      found = this.instances[0];
    }

    // ### lookup in local instances first
    if (!found) {
      const instArray = Array.from(this.instances);
      found = instArray.find(inst => inst.id === id);
    }

    // ### lookup in parent Fore if present (shared instances)
    if (!found) {
      const parentFore =
        this.fore.parentNode.nodeType === Node.DOCUMENT_FRAGMENT_NODE
          ? this.fore.parentNode.host.closest('fx-fore')
          : this.fore.parentNode.closest('fx-fore');

      if (parentFore) {
        const parentInstances = parentFore.getModel().instances;
        const shared = parentInstances.filter(inst => inst.hasAttribute('shared'));
        found = shared.find(inst => inst.id === id);
      }
    }

    // ### search for shared instances in the light DOM (legacy)
    if (!found) {
      found = document.querySelector(`fx-instance[id="${id}"][shared]`);
    }

    // ### NEW: search for shared instances inside other fx-fore shadowRoots
    // This is required when a fore keeps its model/instances in its own shadow DOM
    // and sibling fores want to consume that instance via instance('id').
    if (!found) {
      const allFores = Array.from(document.querySelectorAll('fx-fore'));
      for (const fore of allFores) {
        // light DOM inside fore (in case someone authoring without shadow)
        const light = fore.querySelector?.(`fx-instance[id="${id}"][shared]`);
        if (light) {
          found = light;
          break;
        }

        // shadow DOM inside fore (common in your demos)
        const shadow = fore.shadowRoot?.querySelector?.(`fx-instance[id="${id}"][shared]`);
        if (shadow) {
          found = shadow;
          break;
        }
      }
    }

    if (found) return found;

    if (!found && this.fore.strict) {
      Fore.dispatch(this, 'error', {
        origin: this,
        message: `Instance '${id}' does not exist`,
        level: 'Error',
      });
    }
    return null;
  }

  evalBinding(bindingExpr) {
    // default context of evaluation is always the default instance
    const result = this.instances[0].evalXPath(bindingExpr);
    return result;
  }
}

if (!customElements.get('fx-model')) {
  customElements.define('fx-model', FxModel);
}
