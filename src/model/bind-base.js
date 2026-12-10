import { getPath } from '../xpath-path.js';
import { addBindToGraph, selectionDependsOnValues } from './bind-graph.js';
import { sameNodes } from './model-state.js';
import { expressionReferences } from './references.js';

/** whether an expression is a plain path of child and attribute steps, which reads only below its context */
const STEP = '(?:@?[A-Za-z_][\\w.-]*(?::[A-Za-z_][\\w.-]*)?|\\*)';
const DOWNWARD = new RegExp(`^${STEP}(?:/${STEP})*$`);
const readsOnlyBelow = ref => DOWNWARD.test(String(ref).trim());

/**
 * What the two kinds of bind have in common: `fx-bind` elements of a page and the definitions of a
 * model without a page. They tell what they select (`_select()`), which instance (`instanceId`) and
 * how to evaluate expressions (`_evaluationScope()`), and enter the model the same way.
 *
 * @template {new (...args: any[]) => object} T
 * @param {T} Base
 */
export const withBind = Base =>
  class Bind extends Base {
    /**
     * Enters the bind into the model: its nodes are selected, and what its facets read goes into the
     * dependency graph. Needs `model`, `ref`, `bindType`, `instanceId`, the facets and `_select()`.
     */
    enter() {
      const { model } = this;
      this.nodeset = this._select();
      model.binds.push(this);
      // `initial` is a one-shot pass and `whitespace` is applied at the start of a recalculation:
      // flag them, so models without them pay nothing
      if (this.initial) model._hasInitial = true;
      if (this.whitespace) model._hasWhitespace = true;
      // issue #125: such a bind is asked after changes whether it still selects the same nodes,
      // even one which currently selects none - it never gets a graph entry to hang that on
      if (selectionDependsOnValues(this.ref, this.bindType)) model.predicateBinds.push(this);
      addBindToGraph(model.mainGraph, this, this.nodeset, this.graphContext());
    }

    /**
     * What the model's dependency graph needs to know to enter the nodes of this bind.
     *
     * @returns {import('./bind-graph.js').GraphContext}
     */
    graphContext() {
      const scope = this._evaluationScope();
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

    /**
     * Selects `ref` from each of the contexts. After nodes came or went the selection of a context
     * which looks only downwards (`total`, `a/b/@c`) is the same as before unless something
     * changed below it: the model tells which contexts have, see `_reusableSelections`.
     *
     * @param {*[]} contexts
     * @param {(context: *) => *[]} evaluate selects `ref` from one context
     * @returns {*[]}
     */
    selectEach(contexts, evaluate) {
      if (this.bindType !== 'xml' || !readsOnlyBelow(this.ref)) return contexts.flatMap(evaluate);
      const reusable = this.model._reusableSelections;
      if (!reusable || !this._selections) this._selections = new WeakMap();
      return contexts.flatMap(context => {
        let found = this._selections.get(context);
        if (!found || reusable?.has(context)) {
          found = evaluate(context);
          this._selections.set(context, found);
        }
        return found;
      });
    }

    /** @returns {boolean} whether `ref` now selects other nodes than the ones of this bind */
    selectsOtherNodes() {
      return !sameNodes(this._select(), this.nodeset);
    }
  };
