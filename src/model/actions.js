/**
 * Actions on a model without a page: plain definitions in, the model updated once at the end.
 *
 * Like on a page, the actions of one run see the data as the actions before them left it, but the
 * states of the model items (`readonly`, `required`, calculated values) only follow when the run is
 * over: one update cycle for the whole block. What a page would show or do outside the model is not
 * done but listed as `effects` of the changeset.
 *
 * @typedef {Object} ActionDefinition
 * @property {'setvalue'|'toggleboolean'|'setattribute'|'insert'|'delete'|'action'|'message'|'load'}
 *   type
 * @property {string} [ref] selects the node the action works on, relative to the context
 * @property {string} [context] an expression selecting the node the action's expressions start
 *   from, instead of the one of the surrounding action. If it selects nothing, nothing happens.
 *   `insert` inserts into it if `ref` selects no node
 * @property {string} [if] a boolean expression: the action only runs if it holds
 * @property {string} [while] a boolean expression: the action runs as long as it holds
 * @property {string} [iterate] an expression: the action runs once with every node it selects as
 *   context
 * @property {string} [value] `setvalue`, `setattribute`, `message`: an expression yielding the value
 * @property {string} [text] `setvalue`, `message`: a literal instead of `value`
 * @property {string} [name] `setattribute`: the attribute, `{expr}` parts are replaced by their value
 * @property {string|Node|*} [origin] `insert`: see `insert()` of the model
 * @property {number|string} [at] `insert`
 * @property {'before'|'after'} [position] `insert`
 * @property {boolean} [keepValues] `insert`
 * @property {string} [level] `message`: passed on in the effect
 * @property {string} [url] `load`: a literal, or `value` as an expression
 * @property {ActionDefinition[]} [actions] `action`: the actions to run one after the other
 *
 * @typedef {Object} RunOptions
 * @property {Node|object|string} [context] the node, or an expression selecting it, relative
 *   expressions of the actions start from. Default: the root of the default instance
 * @property {Object<string, *>} [detail] variables the expressions can use, like the detail of the
 *   event which triggers the actions
 */
import { evaluateXPath, evaluateXPathToBoolean, evaluateXPathToString } from './xpath.js';
import { ATTRIBUTE_NODE, ELEMENT_NODE } from './node-types.js';

/** how often a `while` may repeat: more is taken for a loop which does not end */
export const MAX_ITERATIONS = 10000;

/** the plain value of what an expression yielded: a node's string value, a JSON lens's value */
function plain(result) {
  if (result === undefined || result === null) return '';
  if (result.__jsonlens__) return result.value;
  if (result.nodeType === ATTRIBUTE_NODE) return result.nodeValue;
  if (result.nodeType) return result.textContent;
  return result;
}

class Run {
  constructor(model, options) {
    this.model = model;
    this.variables = options.detail ?? {};
    this.dirty = false;
  }

  /** the first value of an expression, evaluated at a context */
  value(expr, inscope) {
    const { context, scope } = this.model._resolve(expr, inscope);
    const [result] = evaluateXPath(expr, context, scope, this.variables);
    return plain(result);
  }

  text(action, inscope) {
    if (action.value !== undefined) return this.value(action.value, inscope);
    return action.text ?? '';
  }

  holds(expr, inscope) {
    const { context, scope } = this.model._resolve(expr, inscope);
    return evaluateXPathToBoolean(expr, context, scope);
  }

  /** @param {ActionDefinition} action */
  execute(action, inscope) {
    let start = inscope;
    if (action.context !== undefined) {
      [start] = this.model.select(action.context, inscope);
      if (!start) return;
    }
    const contexts =
      action.iterate === undefined ? [start] : this.model.select(action.iterate, start);
    contexts.forEach(context => this.repeat(action, context));
  }

  repeat(action, context) {
    if (action.if !== undefined && !this.holds(action.if, context)) return;
    if (action.while === undefined) {
      this.attempt(action, context);
      return;
    }
    let rounds = 0;
    while (this.holds(action.while, context)) {
      rounds += 1;
      if (rounds > MAX_ITERATIONS) {
        this.model._errors.push({
          expr: action.while,
          message: `'while' did not end after ${MAX_ITERATIONS} rounds`,
        });
        return;
      }
      this.attempt(action, context);
    }
  }

  /** a failing action is reported, the ones after it still run */
  attempt(action, context) {
    try {
      this.perform(action, context);
    } catch (error) {
      this.model._errors.push({ expr: action.ref ?? '', message: error.message });
    }
  }

  perform(action, context) {
    const { model } = this;
    const ref = action.ref ?? '.';
    switch (action.type) {
      case 'action':
        (action.actions ?? []).forEach(inner => this.execute(inner, context));
        return;
      case 'setvalue':
        if (model.select(ref, context).length === 0) return;
        this.dirty = model._setValue(ref, this.text(action, context), context) || this.dirty;
        return;
      case 'toggleboolean':
        if (model.select(ref, context).length === 0) return;
        this.dirty =
          model._setValue(ref, now => (now === 'true' ? 'false' : 'true'), context) || this.dirty;
        return;
      case 'setattribute':
        this.setAttribute(action, context);
        return;
      case 'insert': {
        const {
          type,
          context: _context,
          if: _if,
          while: _while,
          iterate: _iterate,
          ...spec
        } = action;
        this.dirty = model._insert({ ...spec, ref }, context) || this.dirty;
        return;
      }
      case 'delete':
        this.dirty = model._delete(ref, context) || this.dirty;
        return;
      case 'message':
        model._effects.push({
          type: 'message',
          level: action.level ?? 'modal',
          text: String(this.text(action, context)),
        });
        return;
      case 'load':
        model._effects.push({
          type: 'load',
          url: String(action.url ?? this.text(action, context)),
        });
        return;
      default:
        throw new Error(`unknown action '${action.type}'`);
    }
  }

  setAttribute(action, context) {
    const { model } = this;
    const [element] = model.select(action.ref ?? '.', context);
    if (!element) return;
    if (element.nodeType !== ELEMENT_NODE) throw new Error('referenced node is not an element');
    const name = String(action.name ?? '')
      .replace(/\{([^}]*)\}/g, (_match, expr) => {
        const { context: start, scope } = model._resolve(expr, context);
        return evaluateXPathToString(expr, start, scope);
      })
      .trim();
    if (!name) throw new Error('name evaluated to an empty string');
    const value = String(this.value(action.value ?? "''", context));
    const existing = element.getAttributeNode(name);
    if (existing) {
      this.dirty = model._setValue('.', value, existing) || this.dirty;
      return;
    }
    if (model.isReadonly(element)) {
      model._errors.push({ expr: action.ref ?? '', message: 'the data is readonly' });
      return;
    }
    element.setAttribute(name, value);
    model.structureChanged();
    this.dirty = true;
  }
}

/**
 * @param {Object} model a model without a page
 * @param {ActionDefinition|ActionDefinition[]} actions
 * @param {RunOptions} [options]
 * @returns {boolean} whether the data changed, so the model has to be updated
 */
export function runActions(model, actions, options = {}) {
  const run = new Run(model, options);
  let context = options.context ?? null;
  if (typeof context === 'string') [context = null] = model.select(context);
  [].concat(actions).forEach(action => run.execute(action, context));
  return run.dirty;
}
