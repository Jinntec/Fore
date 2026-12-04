/**
 * A model without a page: instances and bind definitions in, changesets out.
 *
 * @typedef {Object} ModelBindDefinition
 * @property {string} [ref] relative to the nodes of the enclosing bind. Without one (or `.`) the
 *   facets belong to the enclosing bind.
 * @property {string} [calculate]
 * @property {string} [initial]
 * @property {string} [readonly]
 * @property {string} [required]
 * @property {string} [relevant]
 * @property {string} [constraint]
 * @property {string} [type]
 * @property {string} [whitespace]
 * @property {string} [alert]
 * @property {ModelBindDefinition[]} [binds]
 *
 * @typedef {Object} ModelDefinition
 * @property {Object<string, {xml?: Document, json?: *, type?: string,
 *   xpathDefaultNamespace?: string}>} instances by id, the first one is the default instance
 * @property {ModelBindDefinition[]} [binds]
 *
 * @typedef {import('./changeset.js').Changeset & {errors: {expr: string, message: string}[]}}
 *   ModelChanges
 */
import { getPath, withCachedPositions } from '../xpath-path.js';
import { addBindToGraph, selectionDependsOnValues } from './bind-graph.js';
import { createEvaluationContext, instanceRecord } from './evaluation-context.js';
import { sameNodes, withModelState } from './model-state.js';
import { expressionReferences } from './references.js';
import { evaluateXPathToNodes } from './xpath.js';

const FACETS = [
  'calculate',
  'initial',
  'readonly',
  'required',
  'relevant',
  'constraint',
  'type',
  'whitespace',
  'alert',
];

/** the instance id of an expression starting with `instance('id')`, null for any other */
function namedInstance(ref) {
  return ref.match(/^instance\(\s*(['"])(.*?)\1\s*\)/)?.[2] ?? null;
}

const isSelf = ref => !ref || ref === '.';

/** the inner definitions without a `ref` of their own, at any depth */
function selfDefinitions(definition) {
  return (definition.binds ?? [])
    .filter(child => isSelf(child.ref))
    .flatMap(child => [child, ...selfDefinitions(child)]);
}

/** what one definition declares, as validation reads it */
const declaredBy = definition => ({
  getAttribute: facet => definition[facet] ?? null,
  getAlert: () => definition.alert ?? null,
});

class DefinedBind {
  constructor(definition, model, parent = null) {
    this.model = model;
    this.parent = parent;
    this.ref = definition.ref || '.';
    FACETS.forEach(facet => {
      this[facet] = definition[facet] ?? null;
    });
    this._declared = declaredBy(definition);
    const inner = selfDefinitions(definition);
    this._selfBinds = inner.map(declaredBy);
    // for computing and dependencies the facets of inner definitions count as facets of this bind
    inner.forEach(child => {
      FACETS.forEach(facet => {
        this[facet] ||= child[facet] ?? null;
      });
    });
    this.instanceId = namedInstance(this.ref) ?? parent?.instanceId ?? 'default';
    const instance = model.getInstance(this.instanceId);
    if (!instance) throw new Error(`No instance '${this.instanceId}' for bind '${this.ref}'`);
    this.bindType = instance.type === 'json' ? 'json' : 'xml';
    this.children = [definition, ...inner]
      .flatMap(outer => outer.binds ?? [])
      .filter(child => !isSelf(child.ref))
      .map(child => new DefinedBind(child, model, this));
    this.nodeset = [];
  }

  getAttribute(facet) {
    return this._declared.getAttribute(facet);
  }

  getAlert() {
    return this._declared.getAlert();
  }

  selfBinds() {
    return this._selfBinds;
  }

  graphContext() {
    const scope = this.model.scopeFor(this.instanceId);
    return {
      bindType: this.bindType,
      instanceId: this.instanceId,
      pathOf: getPath,
      instanceIdOf: node => this.model.getInstanceIdForNode(node),
      references: (expr, node) => expressionReferences(this.bindType, expr, node, scope),
    };
  }

  /** selects the nodes, enters them into the graph and creates their model items */
  init() {
    const { model } = this;
    this._selectNodes();
    model.binds.push(this);
    if (selectionDependsOnValues(this.ref, this.bindType)) model.predicateBinds.push(this);
    if (this.initial) model._hasInitial = true;
    if (this.whitespace) model._hasWhitespace = true;

    addBindToGraph(model.mainGraph, this, this.nodeset, this.graphContext());
    this.nodeset.forEach(target => {
      const alert = this.getAlert();
      const item = model.registerModelItem(
        model.createModelItem({
          target,
          instanceId: this.instanceId,
          ref: this.ref,
          bind: this,
          alert,
        }),
      );
      [this, ...this._selfBinds].forEach(declaring => {
        if (declaring.getAlert()) item.addAlert(declaring.getAlert());
      });
    });
    this.children.forEach(child => child.init());
  }

  _selectNodes() {
    this.nodeset = this._select();
  }

  selectsOtherNodes() {
    return !sameNodes(this._select(), this.nodeset);
  }

  _select() {
    const scope = this.model.scopeFor(this.instanceId);
    const contexts = this.parent
      ? this.parent.nodeset
      : [this.model.getInstance(this.instanceId).getDefaultContext()];
    return contexts.flatMap(context => evaluateXPathToNodes(this.ref, context, scope));
  }
}

class HeadlessModel extends withModelState(Object) {
  constructor(definition, options) {
    super();
    this.instances = Object.entries(definition.instances).map(([id, instance]) =>
      instanceRecord(id, instance),
    );
    if (this.instances.length === 0) throw new Error('A model needs at least one instance');
    this._options = options;
    this._errors = [];
    this._scopes = new Map();
    this._definitions = definition.binds ?? [];
  }

  getInstance(id) {
    const found = this.instances.find(instance => instance.id === id);
    if (found) return found;
    return id === 'default' ? this.instances[0] : null;
  }

  /** the evaluation context of expressions belonging to an instance */
  scopeFor(instanceId) {
    let scope = this._scopes.get(instanceId);
    if (!scope) {
      scope = createEvaluationContext({
        ...this._options,
        instances: Object.fromEntries(this.instances.map(instance => [instance.id, instance])),
        instanceId,
        onError: error => {
          this._errors.push(error);
          this._options.onError?.(error);
        },
      });
      this._scopes.set(instanceId, scope);
    }
    return scope;
  }

  evaluationScope(item) {
    return this.scopeFor(item?.instanceId ?? 'default');
  }

  /** selects the nodes of all binds anew and sets up the model items and their dependencies */
  rebuild() {
    const before = new Map(this.modelItems.map(item => [item, item.value]));
    before.forEach((_value, item) => item.cleanAlerts());
    this.startRebuild();
    // selecting does not change the data
    withCachedPositions(() =>
      this._definitions
        .map(definition => new DefinedBind(definition, this))
        .forEach(bind => bind.init()),
    );
    this.finishRebuild();

    const kept = new Set(this.modelItems);
    before.forEach((value, item) => {
      if (!kept.has(item)) this.changes.remove(item);
      // `initial` writes silently
      else if (item.value !== value) this.changes.touch(item, { oldValue: value });
    });
    if (this.inited) {
      this.modelItems.filter(item => !before.has(item)).forEach(item => this.changes.add(item));
    }
  }

  adoptNode(spec) {
    const known = this.modelItems.length;
    const item = super.adoptNode(spec);
    // its states are the ones it has now: nothing about it has changed
    if (this.modelItems.length !== known) this.changes.know(item);
    return item;
  }

  reportUnsettledSelection(message) {
    this._errors.push({ expr: '', message });
  }

  _takeChangeset() {
    return { ...this.takeChanges(), errors: this._errors.splice(0) };
  }

  _cycle() {
    this.recalculateValues();
    this.validateItems();
  }

  /**
   * Rebuilds, recalculates and revalidates the whole model.
   *
   * @returns {ModelChanges}
   */
  update() {
    this.inited = false;
    this.rebuild();
    this.changed = [];
    this._cycle();
    this.inited = true;
    return this._takeChangeset();
  }

  /**
   * The model item of the first node an expression selects, null if it selects none.
   *
   * @param {string} ref evaluated against the default instance
   */
  item(ref) {
    const instanceId = namedInstance(ref) ?? 'default';
    const [node] = evaluateXPathToNodes(
      ref,
      this.getInstance(instanceId).getDefaultContext(),
      this.scopeFor(instanceId),
    );
    if (!node) return null;
    return (
      this.getModelItem(node) ??
      this.adoptNode({
        target: node,
        instanceId: node.instanceId ?? this.getInstanceIdForNode(node) ?? instanceId,
        ref,
      })
    );
  }

  /**
   * Writes a value and brings the model up to date. Readonly nodes, which calculated ones are,
   * cannot be written to: that is reported in `errors`.
   *
   * @param {string} ref selects the node to write to
   * @param {*} value XML instances hold strings, JSON instances keep the type
   * @returns {ModelChanges}
   */
  setValue(ref, value) {
    const item = this.item(ref);
    if (!item) throw new Error(`'${ref}' selects nothing`);
    if (item.readonly) {
      this._errors.push({ expr: ref, message: `'${ref}' is readonly and cannot be written to` });
      return this._takeChangeset();
    }
    const next = item.lens ? value : String(value);
    if (item.value === next) return this._takeChangeset();

    // attributes have no children
    const replaced = Array.from((item.lens ?? item.node).children ?? []);
    item.value = next;
    this.addChanged(item);
    replaced.forEach(child => this._forget(child));
    if (replaced.length !== 0) this._reselect();
    this._cycle();
    return this._takeChangeset();
  }

  /** removes the model items of a node or lens which was replaced, and of what is below it */
  _forget(target) {
    const item = this.getModelItem(target);
    if (item) {
      this.changes.remove(item);
      this._deindexModelItem(item);
    }
    Array.from(target.children).forEach(child => this._forget(child));
  }

  /**
   * @param {Node} [scope] only validate this node and what is below it
   * @returns {ModelChanges & {valid: boolean}}
   */
  validate(scope = null) {
    const valid = this.validateItems(scope);
    return { valid, ...this._takeChangeset() };
  }
}

/**
 * Sets up a model and runs its first update, whose changeset is `model.initialChanges`.
 *
 * @param {ModelDefinition} definition
 * @param {Object} [options] passed to createEvaluationContext(): `xmlDom`, `variables`,
 *   `namespaces`, `defaultNamespace`, `location`, `now`, `onError`
 */
export function createModel(definition, options = {}) {
  const model = new HeadlessModel(definition, options);
  model.initialChanges = model.update();
  return model;
}
