/**
 * Actions on a model without a page: plain definitions in, the model updated once at the end.
 *
 * Like on a page, the actions of one run see the data as the actions before them left it, but the
 * states of the model items (`readonly`, `required`, calculated values) only follow when the run is
 * over: one update cycle for the whole block. What a page would show or do outside the model is not
 * done but listed as `effects` of the changeset.
 *
 * @typedef {Object} ActionDefinition
 * @property {'setvalue'|'toggleboolean'|'setattribute'|'insert'|'insertchild'|'delete'|'action'|'message'|'load'|'send'}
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
 * @property {string} [parent] `insertchild`: selects the element the new one is created in
 * @property {string} [child] `insertchild`: the name of the new element, `{expr}` parts are replaced
 * @property {number|string} [at] `insert`
 * @property {'before'|'after'|'first'|'last'} [position] `insert`, and `insertchild` (`first`, `last`)
 * @property {boolean} [keepValues] `insert`
 * @property {string} [level] `message`: passed on in the effect
 * @property {string} [url] `load`: a literal, or `value` as an expression
 * @property {string} [submission] `send`: the id of the submission, see `createModel()`
 * @property {string} [resource] `send`: an expression yielding the url to use instead of the
 *   submission's own
 * @property {ActionDefinition[]} [actions] `action`: the actions to run one after the other
 *
 * @typedef {Object} RunOptions
 * @property {Node|object|string} [context] the node, or an expression selecting it, relative
 *   expressions of the actions start from. Default: the root of the default instance
 * @property {Object<string, *>} [detail] variables the expressions can use, like the detail of the
 *   event which triggers the actions
 */
import { submitData } from './submission.js';
import { evaluateXPath, evaluateXPathToBoolean, evaluateXPathToString } from './xpath.js';
import { ATTRIBUTE_NODE, ELEMENT_NODE } from './node-types.js';
import { NOT_AN_ELEMENT } from './messages.js';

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
  /** @param {boolean} awaiting whether the run may wait for answers, see runActionsAsync() */
  constructor(model, options, awaiting) {
    this.model = model;
    this.options = options;
    this.variables = options.detail ?? {};
    this.awaiting = awaiting;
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
  *execute(action, inscope) {
    let start = inscope;
    if (action.context !== undefined) {
      [start] = this.model.select(action.context, inscope);
      if (!start) return;
    }
    const contexts =
      action.iterate === undefined ? [start] : this.model.select(action.iterate, start);
    for (const context of contexts) yield* this.repeat(action, context);
  }

  *repeat(action, context) {
    if (action.if !== undefined && !this.holds(action.if, context)) return;
    if (action.while === undefined) {
      yield* this.attempt(action, context);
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
      yield* this.attempt(action, context);
    }
  }

  /** a failing action is reported, the ones after it still run */
  *attempt(action, context) {
    try {
      yield* this.perform(action, context);
    } catch (error) {
      this.model._errors.push({ expr: action.ref ?? '', message: error.message });
    }
  }

  *perform(action, context) {
    const { model } = this;
    const ref = action.ref ?? '.';
    switch (action.type) {
      case 'action':
        for (const inner of action.actions ?? []) yield* this.execute(inner, context);
        return;
      case 'setvalue': {
        // the value is evaluated at the node it is written to, as XForms says
        const [target] = model.select(ref, context);
        if (!target) return;
        this.dirty = model._setValue(ref, this.text(action, target), context) || this.dirty;
        return;
      }
      case 'toggleboolean':
        if (model.select(ref, context).length === 0) return;
        this.dirty =
          model._setValue(ref, now => (now === 'true' ? 'false' : 'true'), context) || this.dirty;
        return;
      case 'setattribute':
        this.setAttribute(action, context);
        return;
      case 'insert': {
        const { type, context: _c, if: _i, while: _w, iterate: _it, ...spec } = action;
        this.dirty = model._insert({ ...spec, ref }, context) || this.dirty;
        return;
      }
      case 'insertchild':
        this.dirty = model._insertChild(action, context) || this.dirty;
        return;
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
      case 'send':
        yield* this.send(action, context);
        return;
      default:
        throw new Error(`unknown action '${action.type}'`);
    }
  }

  /** the submission is sent, then the actions of `done` or `error` run, with the answer as detail */
  *send(action, context) {
    if (!this.awaiting) throw new Error("'send' waits for an answer: use runAsync()");
    const { model } = this;
    const submission = model._submissions[action.submission];
    if (!submission) throw new Error(`submission '${action.submission}' not found`);
    // the data sent is the data as the actions before left it
    if (this.dirty) {
      model._cycle();
      this.dirty = false;
    }
    const outcome = yield submitData(model, submission, {
      context,
      detail: this.variables,
      resource: action.resource === undefined ? undefined : this.value(action.resource, context),
    });
    this.dirty = outcome.replaced || this.dirty;
    if (!outcome.ok) {
      model._errors.push({
        expr: `submission ${action.submission}`,
        message: outcome.detail.message,
      });
    }
    const handlers = outcome.ok ? submission.done : submission.error;
    const saved = this.variables;
    this.variables = { ...saved, ...outcome.detail };
    model._variables = this.variables;
    try {
      for (const handler of handlers ?? []) yield* this.execute(handler, context);
    } finally {
      this.variables = saved;
      model._variables = saved;
    }
  }

  setAttribute(action, context) {
    const { model } = this;
    const [element] = model.select(action.ref ?? '.', context);
    if (!element) return;
    if (element.nodeType !== ELEMENT_NODE) throw new Error(NOT_AN_ELEMENT);
    // name and value are evaluated at the element, as on a page
    const name = String(action.name ?? '')
      .replace(/\{([^}]*)\}/g, (_match, expr) => {
        const { context: start, scope } = model._resolve(expr, element);
        return evaluateXPathToString(expr, start, scope);
      })
      .trim();
    if (!name) throw new Error('name evaluated to an empty string');
    const value = String(this.value(action.value ?? "''", element));
    const existing = element.getAttributeNode(name);
    if (model.refuseReadonly(existing ?? element, action.ref ?? '')) return;
    if (existing) {
      this.dirty = model._setValue('.', value, existing) || this.dirty;
      return;
    }
    element.setAttribute(name, value);
    model.structureChanged([element]);
    this.dirty = true;
  }
}

function* program(run, actions, options) {
  let context = options.context ?? null;
  if (typeof context === 'string') [context = null] = run.model.select(context);
  for (const action of [].concat(actions)) yield* run.execute(action, context);
  return run.dirty;
}

/**
 * Runs up to the next answer to wait for. Meanwhile the variables of the run are in scope of the
 * expressions the model evaluates for it, and of nothing evaluated while it waits.
 */
function advance(run, steps, answer) {
  run.model._variables = run.variables;
  try {
    return steps.next(answer);
  } finally {
    run.model._variables = null;
  }
}

/**
 * @param {Object} model a model without a page
 * @param {ActionDefinition|ActionDefinition[]} actions
 * @param {RunOptions} [options]
 * @returns {boolean} whether the data changed, so the model has to be updated
 */
export function runActions(model, actions, options = {}) {
  const run = new Run(model, options, false);
  const steps = program(run, actions, options);
  // without waiting no step yields: `send` fails instead
  return advance(run, steps).value;
}

/**
 * Like runActions(), and `send` waits for the answer of its submission.
 *
 * @returns {Promise<boolean>}
 */
export async function runActionsAsync(model, actions, options = {}) {
  const run = new Run(model, options, true);
  const steps = program(run, actions, options);
  let step = advance(run, steps);
  while (!step.done) {
    // eslint-disable-next-line no-await-in-loop
    step = advance(run, steps, await step.value);
  }
  return step.value;
}
