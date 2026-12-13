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
import { emptied, emptiedJson } from './emptied.js';
import { withCachedPositions } from '../xpath-path.js';
import { withBind } from './bind-base.js';
import { createEvaluationContext, instanceRecord, withVariables } from './evaluation-context.js';
import { runActions, runActionsAsync } from './actions.js';
import { withModelState } from './model-state.js';
import { clampedIndex } from './index-of.js';
import { ATTRIBUTE_NODE, ELEMENT_NODE } from './node-types.js';
import {
  INTO_TEMPLATE,
  NEXT_TO_ATTRIBUTE,
  invalidElementName,
  nothingToInsert,
  parentNotAnElement,
  readonlyMessage,
  selectsNoArray,
  selectsNoPlace,
} from './messages.js';
import { evaluateXPathToNodes, evaluateXPathToNumber, evaluateXPathToString } from './xpath.js';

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

class DefinedBind extends withBind(Object) {
  constructor(definition, model, parent = null) {
    super();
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

  _evaluationScope() {
    return this.model.scopeFor(this.instanceId);
  }

  /** selects the nodes, enters them into the graph and creates their model items */
  init() {
    const { model } = this;
    this.enter();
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

  _select() {
    const scope = this._evaluationScope();
    const contexts = this.parent
      ? this.parent.nodeset
      : [this.model.getInstance(this.instanceId).getDefaultContext()];
    return this.selectEach(contexts, context => evaluateXPathToNodes(this.ref, context, scope));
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
    if (this.refuseReadonly(node, ref)) return false;
    const written = typeof value === 'function' ? value(item.value) : value;
    const next = item.lens ? written : String(written);
    return this.writeValue(item, next);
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
   * @param {string} [spec.context] an expression selecting the node every expression starts from, and
   *   the parent when `ref` selects nothing.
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
    const { instance, scope, context: base } = resolved;
    // `context` is where every expression starts, and the parent if `ref` selects nothing
    const root = spec.context ? evaluateXPathToNodes(spec.context, base, scope)[0] : base;
    if (!root) {
      this._errors.push({ expr: ref, message: selectsNoPlace(ref) });
      return false;
    }
    const atNumber =
      at === undefined || typeof at === 'number' ? at : evaluateXPathToNumber(at, root, scope);
    if (instance.type === 'json') {
      return this._insertIntoJson(
        { ...spec, at: atNumber, position, keepValues },
        { instance, scope, root },
      );
    }
    const nodes = evaluateXPathToNodes(ref, root, scope);
    // `first` and `last` are the ends of what `ref` selects, `at` does not apply to them
    let index = clampedIndex(atNumber, nodes.length);
    if (position === 'first') index = 1;
    else if (position === 'last') index = nodes.length;
    const reference = nodes[index - 1] ?? null;
    return this._insertIntoXml(
      { ...spec, position, keepValues },
      { scope, root, nodes, reference },
    );
  }

  /**
   * What `origin` says to insert into a JSON array, `undefined` if it says none: a value as it is, a
   * JSON literal (`{...}`, `[...]`) parsed, or a lookup (`?a?b`) naming the value to copy.
   */
  _jsonOrigin(origin, context) {
    if (typeof origin !== 'string') return origin;
    const text = origin.trim();
    if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) {
      return JSON.parse(text);
    }
    const [found] = this.select(text, context);
    return found?.__jsonlens__ ? found.value : undefined;
  }

  /**
   * The value a lookup like `?items` or `?items?2` names, null for any other expression. Not a
   * selection: the lookup of an array names the array, where a selection gives its members.
   */
  _lensNamed(ref, instance, context) {
    const match = String(ref)
      .trim()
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
    return node ?? null;
  }

  /**
   * Inserts a value into a JSON array, the way `fx-insert` does on a page: `ref` names the array
   * (`at` and `position` say where, `first` and `last` are the ends), or one of its members, next
   * to which the value goes.
   *
   * @returns {boolean} whether something was inserted
   */
  _insertIntoJson(spec, { instance, root }) {
    const { ref, at, origin, position, keepValues } = spec;
    const fail = message => {
      this._errors.push({ expr: ref, message });
      return false;
    };
    const target = this._lensNamed(ref, instance, root);
    let array = target;
    let index;
    if (target && !Array.isArray(target.value) && Array.isArray(target.parent?.value)) {
      array = target.parent;
      index = (typeof target.keyOrIndex === 'number' ? target.keyOrIndex : array.value.length) +
        (position === 'before' ? 0 : 1);
    } else if (target && Array.isArray(target.value)) {
      const { length } = target.value;
      if (at !== undefined) {
        const at1 = Number.isNaN(at) || at < 1 ? 1 : at;
        const base = Math.min(length, Math.max(0, at1 - 1));
        index = position === 'after' ? Math.min(length, base + 1) : base;
      } else {
        index = position === 'first' ? 0 : length;
      }
    } else {
      return fail(selectsNoArray(ref));
    }
    if (this.refuseReadonly(array, ref, 'inserted into')) return false;
    const given = this._jsonOrigin(origin, root);
    let value;
    if (given !== undefined) value = structuredClone(given);
    else if (array.value.length === 0) value = {};
    else value = keepValues ? structuredClone(array.value.at(-1)) : emptiedJson(array.value.at(-1));
    this.insertIntoArray(array, value, index);
    return true;
  }

  /**
   * @returns {boolean} whether something was inserted
   */
  _insertIntoXml(spec, { scope, root, nodes, reference }) {
    const { ref, origin, position, keepValues } = spec;
    const fail = message => {
      this._errors.push({ expr: ref, message });
      return false;
    };
    const last = nodes[nodes.length - 1];

    let source = origin;
    if (typeof origin === 'string') [source] = evaluateXPathToNodes(origin, root, scope);
    if (!source && origin === undefined && last) source = last;
    if (!source) return fail(nothingToInsert(ref));
    const parent = reference ? reference.parentNode : root;
    if (reference?.nodeType === ATTRIBUTE_NODE) {
      return fail(NEXT_TO_ATTRIBUTE);
    }
    if (!parent) return fail(selectsNoPlace(ref));
    if (this.refuseReadonly(parent, ref, 'inserted into')) return false;
    const copy = parent.ownerDocument.importNode(source, true);
    if (origin === undefined && !keepValues) emptied(copy);
    if (!reference) parent.appendChild(copy);
    else {
      const before = position === 'before' || position === 'first';
      parent.insertBefore(copy, before ? reference : reference.nextSibling);
    }
    this.structureChanged([parent], [copy]);
    return true;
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

  /**
   * Creates an empty element inside the node `parent` selects, as `fx-insertchild` with a `child`
   * does: the new element is the first or the last (default) child of `parent`, in its namespace.
   * `child` is a name or contains `{expr}` parts, evaluated at the context.
   *
   * @param {{parent: string, child: string, position?: 'first'|'last'}} spec
   * @returns {ModelChanges}
   */
  insertChild(spec) {
    if (this._insertChild(spec)) this._cycle();
    return this._takeChangeset();
  }

  /** @returns {boolean} whether an element was created */
  _insertChild({ parent: expr, child, position = 'last' }, inscope = null) {
    const fail = message => {
      this._errors.push({ expr, message });
      return false;
    };
    const [parent] = this.select(expr, inscope);
    if (!parent || parent.nodeType !== ELEMENT_NODE) return fail(parentNotAnElement(expr));
    if (parent.localName === 'template' && parent.content) return fail(INTO_TEMPLATE);
    const name = String(child)
      .replace(/\{([^}]*)\}/g, (_match, part) => {
        const { context, scope } = this._resolve(part, inscope);
        return evaluateXPathToString(part, context, scope);
      })
      .trim();
    if (!/^[A-Za-z_][\w.-]*$/.test(name)) return fail(invalidElementName(name));
    if (this.refuseReadonly(parent, expr, 'inserted into')) return false;
    const element = parent.ownerDocument.createElementNS(parent.namespaceURI, name);
    if (position === 'first') parent.prepend(element);
    else parent.append(element);
    this.structureChanged([parent], [element]);
    return true;
  }

  /** @returns {boolean} whether something was removed */
  _delete(ref, inscope = null) {
    const { removed, refused } = this.deleteNodes(this.select(ref, inscope));
    refused.forEach(() =>
      this._errors.push({ expr: ref, message: readonlyMessage(ref, 'deleted') }),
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
