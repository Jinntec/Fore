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
 * @property {Object<string, import('./submission.js').SubmissionDefinition>} [submissions] by id
 *
 * @typedef {import('./changeset.js').Changeset & {errors: {expr: string, message: string}[],
 *   effects: {type: string}[]}}
 *   ModelChanges
 */
import { getPath, withCachedPositions } from '../xpath-path.js';
import { addBindToGraph, selectionDependsOnValues } from './bind-graph.js';
import { createEvaluationContext, instanceRecord, withVariables } from './evaluation-context.js';
import { runActions, runActionsAsync } from './actions.js';
import { sameNodes, withModelState } from './model-state.js';
import { expressionReferences } from './references.js';
import { ATTRIBUTE_NODE, CDATA_SECTION_NODE, ELEMENT_NODE, TEXT_NODE } from './node-types.js';
import { evaluateXPathToNodes, evaluateXPathToNumber } from './xpath.js';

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

/** a copy of a node without its text and attribute values: the structure is kept */
function emptied(node) {
  if (node.nodeType !== ELEMENT_NODE) return node;
  Array.from(node.attributes)
    .filter(attr => attr.namespaceURI !== 'http://www.w3.org/2000/xmlns/')
    .forEach(attr => {
      attr.value = '';
    });
  Array.from(node.childNodes).forEach(child => {
    if (child.nodeType === TEXT_NODE || child.nodeType === CDATA_SECTION_NODE) child.remove();
    else emptied(child);
  });
  return node;
}

/** the same shape of JSON with an empty string for every value */
function emptiedJson(value) {
  if (Array.isArray(value)) return value.map(emptiedJson);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, member]) => [key, emptiedJson(member)]),
    );
  }
  return '';
}

const copyOf = value =>
  typeof structuredClone === 'function'
    ? structuredClone(value)
    : JSON.parse(JSON.stringify(value));

class DefinedBind {
  constructor(definition, model, parent = null) {
    this.model = model;
    this.parent = parent;
    /** what a rebuild makes the bind of anew from, to tell if it is still the same */
    this.definition = definition;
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
      references: (expr, node) =>
        this.model.cachedReferences(expr, node, () =>
          expressionReferences(this.bindType, expr, node, scope),
        ),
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
    this._effects = [];
    this._scopes = new Map();
    this._definitions = definition.binds ?? [];
    this._submissions = Object.fromEntries(
      Object.entries(definition.submissions ?? {}).map(([id, submission]) => [
        id,
        { id, ...submission },
      ]),
    );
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
    return {
      ...this.takeChanges(),
      errors: this._errors.splice(0),
      effects: this._effects.splice(0),
    };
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
   * What an expression is evaluated against: its instance, the context node and the evaluation
   * context. Relative expressions use the node `inscope`, else the root of the instance.
   */
  _resolve(ref, inscope = null) {
    const instanceId = namedInstance(ref) ?? this._instanceIdOf(inscope) ?? 'default';
    const instance = this.getInstance(instanceId);
    const context =
      inscope && instanceId === this._instanceIdOf(inscope)
        ? inscope
        : instance.getDefaultContext();
    let scope = this.scopeFor(instanceId);
    // what a run of actions hands to its expressions, see ./actions.js
    if (this._variables) scope = withVariables(scope, this._variables);
    return { instanceId, instance, context, scope };
  }

  _instanceIdOf(node) {
    if (!node) return null;
    return node.instanceId ?? this.getInstanceIdForNode(node);
  }

  /**
   * The nodes an expression selects.
   *
   * @param {string} ref
   * @param {Node|object} [inscope] relative expressions start here, default: the root of the
   *   default instance
   */
  select(ref, inscope = null) {
    const { context, scope } = this._resolve(ref, inscope);
    return evaluateXPathToNodes(ref, context, scope);
  }

  /**
   * The model item of the first node an expression selects, null if it selects none.
   *
   * @param {string} ref
   * @param {Node|object} [inscope]
   */
  item(ref, inscope = null) {
    const [node] = this.select(ref, inscope);
    if (!node) return null;
    return this.itemOf(node, ref);
  }

  /**
   * The model item of a node, set up if no bind selects the node. Changes are reported from the
   * states it has now.
   */
  itemOf(node, ref = '.') {
    const existing = this.getModelItem(node);
    if (existing) {
      this.changes.know(existing);
      return existing;
    }
    return this.adoptNode({
      target: node,
      instanceId: node.instanceId ?? this.getInstanceIdForNode(node) ?? 'default',
      ref,
    });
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
    if (this._setValue(ref, value)) this._cycle();
    return this._takeChangeset();
  }

  /**
   * Writes a value without updating the model.
   *
   * @returns {boolean} whether the value changed
   */
  _setValue(ref, value, inscope = null) {
    const [node] = this.select(ref, inscope);
    if (!node) throw new Error(`'${ref}' selects nothing`);
    let item = this.getModelItem(node);
    if (!item) {
      item = this.itemOf(node, ref);
      this.changes.born(item);
    }
    if (item.readonly) {
      this._errors.push({ expr: ref, message: `'${ref}' is readonly and cannot be written to` });
      return false;
    }
    const written = typeof value === 'function' ? value(item.value) : value;
    const next = item.lens ? written : String(written);
    this.noteWritten(item);
    if (item.value === next) return false;

    // attributes have no children
    const replaced = Array.from((item.lens ?? item.node).children ?? []);
    item.value = next;
    this.addChanged(item);
    replaced.forEach(child => this._forget(child));
    if (replaced.length !== 0) {
      this.changes.restructure();
      this._reselect();
    }
    return true;
  }

  /**
   * Inserts a node into XML data, or a value into a JSON array, and brings the model up to date. The
   * new node gets the facets of the binds which select it.
   *
   * @param {Object} spec
   * @param {string} spec.ref selects the nodes the new one is inserted before or after. If it selects
   *   none, the node becomes the last child of `context`. For JSON it selects the array, or one of
   *   its members.
   * @param {Node|*|string} [spec.origin] what to insert: an XPath expression selecting the node to
   *   copy, a node (XML) or a value (JSON). Without one the last node `ref` selects is copied, and
   *   emptied unless `keepValues`.
   * @param {number|string} [spec.at] position in what `ref` selects, 1-based, or an expression
   *   yielding it. Default: the last.
   * @param {'before'|'after'} [spec.position] default `after`
   * @param {string} [spec.context] an expression selecting the parent when `ref` selects nothing.
   *   Default: the root.
   * @param {boolean} [spec.keepValues]
   * @returns {ModelChanges}
   */
  insert(spec) {
    if (this._insert(spec)) this._cycle();
    return this._takeChangeset();
  }

  /**
   * Inserts without updating the model. `inscope`: where relative expressions start.
   *
   * @returns {boolean} whether something was inserted
   */
  _insert(spec, inscope = null) {
    const { ref, at, position = 'after', keepValues = false } = spec;
    const resolved = this._resolve(ref, inscope);
    const { instance, scope, context: root } = resolved;
    const nodes = evaluateXPathToNodes(ref, root, scope);
    const index =
      at === undefined
        ? nodes.length
        : Math.floor(Number(typeof at === 'number' ? at : evaluateXPathToNumber(at, root, scope)));
    const reference = nodes[Math.min(Math.max(index, 1), nodes.length) - 1] ?? null;
    const into = this._insertAt(
      instance.type === 'json' ? 'json' : 'xml',
      { ...spec, position, keepValues },
      { instance, scope, root, nodes, reference },
    );
    if (into) this.structureChanged(into);
    return !!into;
  }

  /**
   * The array a lookup like `?items` names: if it is empty the lookup selects nothing, as it selects
   * the members.
   */
  _emptyArray(ref, instance, context) {
    const match = String(ref)
      .trim()
      .replace(/\?\*$/, '')
      .match(/^(instance\(\s*(?:'[^']*'|"[^"]*")?\s*\)|\$[\w.-]+)?((?:\?[\w-]+)*)$/);
    if (!match) return null;
    const [, absolute, lookups] = match;
    let node = absolute ? instance.getDefaultContext() : context;
    lookups
      .split('?')
      .filter(Boolean)
      .forEach(key => {
        node = node?.get(/^\d+$/.test(key) ? Number(key) - 1 : key);
      });
    return Array.isArray(node?.value) ? node : null;
  }

  /**
   * @returns {Node|object|false} the node whose children changed, for JSON the root; false if nothing
   *   was inserted
   */
  _insertAt(kind, spec, { instance, scope, root, nodes, reference }) {
    const { ref, origin, position, keepValues } = spec;
    const fail = message => {
      this._errors.push({ expr: ref, message });
      return false;
    };
    const last = nodes[nodes.length - 1];

    if (kind === 'json') {
      let array = reference ?? this._emptyArray(ref, instance, root);
      let at = 0;
      if (array && !Array.isArray(array.value) && Array.isArray(array.parent?.value)) {
        at = array.keyOrIndex + (position === 'before' ? 0 : 1);
        array = array.parent;
      } else if (array) {
        at = Array.isArray(array.value) ? array.value.length : 0;
      }
      if (!array || !Array.isArray(array.value)) return fail(`'${ref}' selects no array`);
      if (this.isReadonly(array)) return fail(`'${ref}' is readonly and cannot be inserted into`);
      let value;
      if (origin !== undefined) value = copyOf(origin);
      else if (array.value.length === 0) value = {};
      else value = keepValues ? copyOf(array.value.at(-1)) : emptiedJson(array.value.at(-1));
      if (spec.at !== undefined && reference === array) {
        const base = Math.min(Math.max(Number(spec.at) - 1, 0), array.value.length);
        at = position === 'before' ? base : Math.min(base + 1, array.value.length);
      }
      array.insert(value, at);
      return root;
    }

    // XML
    let source = origin;
    if (typeof origin === 'string') [source] = evaluateXPathToNodes(origin, root, scope);
    if (!source && origin === undefined && last) source = last;
    if (!source) return fail(`nothing to insert for '${ref}'`);
    let parent = reference?.parentNode;
    if (!reference) {
      [parent] = spec.context ? evaluateXPathToNodes(spec.context, root, scope) : [root];
    }
    if (reference?.nodeType === ATTRIBUTE_NODE) {
      return fail('nodes cannot be inserted next to an attribute');
    }
    if (!parent) return fail(`'${ref}' selects no place to insert at`);
    if (this.isReadonly(parent)) return fail(`'${ref}' is readonly and cannot be inserted into`);
    const copy = parent.ownerDocument.importNode(source, true);
    if (origin === undefined && !keepValues) emptied(copy);
    if (!reference) parent.appendChild(copy);
    else parent.insertBefore(copy, position === 'before' ? reference : reference.nextSibling);
    return parent;
  }

  /**
   * Removes the nodes a reference selects and brings the model up to date. The root of an instance
   * and readonly nodes stay; the latter are listed in `errors`.
   *
   * @param {string} ref
   * @returns {ModelChanges}
   */
  delete(ref) {
    if (this._delete(ref)) this._cycle();
    return this._takeChangeset();
  }

  /** @returns {boolean} whether something was removed */
  _delete(ref, inscope = null) {
    const { removed, refused } = this.deleteNodes(this.select(ref, inscope));
    refused.forEach(() =>
      this._errors.push({ expr: ref, message: `'${ref}' is readonly and cannot be deleted` }),
    );
    return removed.length !== 0;
  }

  /**
   * Swaps the data of an instance for new data: the items of the old data are gone, the binds select
   * anew.
   */
  _replaceInstance(id, data) {
    this.getInstance(id).replaceData(data);
    this.modelItems
      .filter(item => item.instanceId === id)
      .forEach(item => {
        this.changes.remove(item);
        this._deindexModelItem(item);
      });
    this.structureChanged();
  }

  /**
   * Runs actions which may wait: `send` sends a submission, see ./submission.js, and runs the
   * actions of its `done` or `error`. The model is updated once, at the end.
   *
   * @returns {Promise<ModelChanges>}
   */
  async runAsync(actions, options = {}) {
    if (await runActionsAsync(this, actions, options)) this._cycle();
    return this._takeChangeset();
  }

  /**
   * Sends a submission.
   *
   * @param {string} id
   * @param {import('./actions.js').RunOptions} [options]
   * @returns {Promise<ModelChanges>}
   */
  submit(id, options = {}) {
    return this.runAsync({ type: 'send', submission: id }, options);
  }

  /**
   * Runs actions, see ./actions.js, and brings the model up to date once, at the end.
   *
   * @param {import('./actions.js').ActionDefinition|import('./actions.js').ActionDefinition[]} actions
   * @param {import('./actions.js').RunOptions} [options]
   * @returns {ModelChanges}
   */
  run(actions, options = {}) {
    if (runActions(this, actions, options)) this._cycle();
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
   * @returns {ModelChanges & {valid: boolean, invalid: {path: string, reason: string,
   *   alerts: string[]}[]}} `invalid`: the items whose constraint fails (`reason: 'constraint'`) or
   *   which are required and empty (`'required'`), with the alerts of their binds
   */
  validate(scope = null) {
    const valid = this.validateItems(scope);
    const invalid = this.modelItems.flatMap(item => {
      if (!item.relevant) return [];
      let reason = null;
      if (!item.constraint) reason = 'constraint';
      else if (item.required && [undefined, null, ''].includes(item.value)) reason = 'required';
      return reason ? [{ path: item.path, reason, alerts: [...item.alerts] }] : [];
    });
    return { valid, invalid, ...this._takeChangeset() };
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
