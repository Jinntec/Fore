import { DependencyNotifyingDomFacade } from './DependencyNotifyingDomFacade.js';
import { addBindToGraph } from './model/bind-graph.js';
import { jsonReferences, xmlReferences } from './model/references.js';
import ForeElementMixin from './ForeElementMixin.js';
import { ModelItem } from './modelitem.js';
import {
  evaluateXPath,
  evaluateXPathToBoolean,
  evaluateXPathToNodes,
  evaluateXPathToString,
} from './xpath-evaluation.js';
import { XPathUtil } from './xpath-util.js';
import getInScopeContext from './getInScopeContext.js';
import { getPath } from './xpath-path.js';

/**
 * FxBind declaratively attaches constraints to nodes in the data (instances).
 *
 * It's major task is to create ModelItem Objects for each Node in the data their ref is pointing to.
 *
 * References and constraint attributes use XPath statements to point to the nodes they are attributing.
 *
 * Note: why is fx-bind not extending BoundElement? Though fx-bind has a 'ref' attr it is not bound in the sense of
 * getting updates about changes of the bound nodes. Instead it  acts as a factory for modelItems that are used by
 * BoundElements to track their state.
 *
 * @customElements
 */
export class FxBind extends ForeElementMixin {
  static READONLY_DEFAULT = false;

  static REQUIRED_DEFAULT = false;

  static RELEVANT_DEFAULT = true;

  static CONSTRAINT_DEFAULT = true;

  static TYPE_DEFAULT = 'xs:string';

  constructor() {
    super();
    /**
     * @type {Node[]}
     */
    this.nodeset = [];
    this.model = {};
    this.contextNode = {};
    this.inited = false;
  }

  getDebugInfo() {
    return {
      ref: this.getAttribute('ref'),
      id: this.id || null,
      instanceId: this.instanceId,
      bindType: this.bindType,

      calculate: this.getAttribute('calculate'),
      initial: this.getAttribute('initial'),
      readonly: this.getAttribute('readonly'),
      required: this.getAttribute('required'),
      relevant: this.getAttribute('relevant'),
      constraint: this.getAttribute('constraint'),
      type: this.getAttribute('type'),
      whitespace: this.getAttribute('whitespace'),

      modelItemCount: this._debugModelItemCount?.() || null,
    };
  }

  _debugModelItemCount() {
    const model = this.getModel?.();

    if (!model || !Array.isArray(model.modelItems)) {
      return 0;
    }

    return model.modelItems.filter(item => item?.bind === this).length;
  }

  connectedCallback() {
    // console.log('connectedCallback ', this);
    // this.id = this.hasAttribute('id')?this.getAttribute('id'):;
    this.constraint = this.getAttribute('constraint');
    this.ref = this.getAttribute('ref') || '.';
    this.readonly = this.getAttribute('readonly');
    this.required = this.getAttribute('required');
    this.relevant = this.getAttribute('relevant');
    this.type = this.hasAttribute('type') ? this.getAttribute('type') : FxBind.TYPE_DEFAULT;
    this.calculate = this.getAttribute('calculate');
    this.initial = this.getAttribute('initial');
    this.whitespace = this.getAttribute('whitespace');
    // For self-references, just apply the facets to the parent bind
    if (this.ref === '.') {
      const parent = this.parentNode;
      if (parent instanceof FxBind) {
        // For overlapping binds, the last one wins
        parent.calculate ||= this.calculate;
        parent.initial ||= this.initial;
        parent.readonly ||= this.readonly;
        parent.required ||= this.required;
        parent.relevant ||= this.relevant;
        parent.constraint ||= this.constraint;
        parent.whitespace ||= this.whitespace;
      }
    }
  }
  /**
   * @param {string} ref -
   * @param {Node} node -
   * @param {ForeElementMixin} boundElement -
   *
   * @returns {ModelItem}
   */
  static createModelItem(ref, node, boundElement, opNum) {
    const instanceId = XPathUtil.resolveInstance(boundElement, boundElement.ref);
    if (Array.isArray(node)) {
      node = node[0];
    }
    if (!node.nodeType) {
      // This node set is not pointing to nodes, but some other type.
      return new ModelItem(
        ref,
        'non-node item',
        node,
        null,
        instanceId,
        boundElement.getOwnerForm(),
      );
    }

    // ✅ only the repeat item gets the _<opNum> suffix; children do not.
    const basePath = getPath(node, instanceId);
    const path = opNum ? `${basePath}_${opNum}` : basePath;

    // const path = XPathUtil.getPath(node, instanceId);

    // naive approach to finding matching bind elements for given ref if not provided by caller.
    // Use XPath and variables to escape XPaths in the ref
    /**
     * @type {import('./fx-bind.js').FxBind}
     */
    /*
    const bind = evaluateXPathToFirstNode(
      'descendant::fx-bind[@ref=$ref]',
      boundElement.getModel(),
      null,
      {
        ref: boundElement.ref,
      },
    );
*/
    const bind = boundElement.getOwnerForm().querySelector(`fx-bind[ref="${ref}"]`);

    let modelItem = boundElement.getModel().getModelItem(node);
    if (!modelItem) {
      if (bind) {
        modelItem = new ModelItem(
          path,
          boundElement.getBindingExpr(),
          node,
          bind,
          instanceId,
          boundElement.getOwnerForm(),
        );
        const alert = bind.getAlert();
        if (alert) {
          modelItem.addAlert(alert);
        }
      } else {
        // no binding facets apply
        modelItem = new ModelItem(
          path,
          boundElement.getBindingExpr(),
          node,
          null,
          instanceId,
          boundElement.getOwnerForm(),
        );
      }
      // boundElement.getModel().registerModelItem(modelItem);
    }

    return modelItem;
  }

  /**
   * initializes the bind element by evaluating the binding expression.
   *
   * For each node referred to by the binding expr a ModelItem object is created.
   *
   * @param model
   */
  init(model) {
    this.model = model;
    this._getInstanceId();
    const modelBindType = this.getModel().getInstance(this.instanceId).type;
    // Default `html` instances to `xml` bindings. They are the same.
    this.bindType = modelBindType === 'html' ? 'xml' : modelBindType;

    model.binds.push(this);

    // `initial` is a one-shot pass (see FxModel._applyInitial); flag it so models without it pay nothing.
    if (this.initial) model._hasInitial = true;
    // `whitespace` is applied at the start of recalculate (see FxModel._applyWhitespace).
    if (this.whitespace) model._hasWhitespace = true;

    // ✅ Always evaluate nodeset first (XML + JSON)
    this._evalInContext();

    // issue #125: refPredicateNeedsRebuild() needs to reach every bind with a ref
    // predicate to check its dependencies, even one whose predicate currently matches no
    // nodes at all - such a bind never gets a mainGraph entry to hang that on. Filtered
    // here (rather than scanning model.binds) so that check stays proportional to the
    // number of predicate binds, not every bind in the model.
    if (this._refPredicateDeps.length !== 0) {
      model.predicateBinds.push(this);
    }

    // ✅ Build dependency graph for both types
    this._buildBindGraph();

    // ✅ Create modelitems for both types
    if (this.bindType === 'xml') {
      this._createModelItems();
    } else if (this.bindType === 'json') {
      this._createModelItemsForJSON();
    }

    this._processChildren(model);
  }

  _buildBindGraph() {
    addBindToGraph(this.model.mainGraph, this, this.nodeset, this.graphContext());
  }

  /**
   * What the model's dependency graph needs to know to enter the nodes of this bind.
   *
   * @returns {import('./model/bind-graph.js').GraphContext}
   */
  graphContext() {
    return {
      bindType: this.bindType,
      instanceId: XPathUtil.resolveInstance(this, this.ref),
      pathOf: getPath,
      instanceIdOf: node => this.model.getInstanceIdForNode?.(node),
      references: (expr, node) => this.getReferences(expr, node),
    };
  }

  /**
   * Resolves a referenced ModelItem using the model's graph and node registry.
   * @param {string} refName
   * @returns {ModelItem | null}
   */
  resolveModelItem(refName) {
    if (!this.model?.mainGraph || !this.model?.getModelItemForNode) return null;

    const suffixes = [`/${refName}`, `:${refName}`];

    for (const [path, node] of this.model.mainGraph.nodeMap.entries()) {
      if (suffixes.some(suffix => path.endsWith(suffix))) {
        const modelItem = this.model.getModelItemForNode(node);
        if (modelItem) return modelItem;
      }
    }

    return null;
  }

  _processChildren(model) {
    const childbinds = this.querySelectorAll(':scope > fx-bind');
    Array.from(childbinds).forEach(bind => {
      // console.log('init child bind ', bind);
      bind.init(model);
    });
  }

  getAlert() {
    if (this.hasAttribute('alert')) {
      return this.getAttribute('alert');
    }
    const alertChild = this.querySelector('fx-alert');
    if (alertChild) {
      return alertChild.innerHTML;
    }
    return null;
  }

  _createModelItemsForJSON() {
    const fore = this.closest('fx-fore');
    const instanceId = this.instanceId;

    this.nodeset.forEach(jsonNode => {
      const path = getPath(jsonNode, instanceId);

      // ✅ ModelItem node should be the JSONNode itself (lens), NOT JSONLens
      const newItem = new ModelItem(path, this.getBindingExpr(), jsonNode, this, instanceId, fore);

      const alert = this.getAlert();
      if (alert) newItem.addAlert(alert);

      this.getModel().registerModelItem(newItem);
    });
  }

  /**
   * overwrites
   */
  _evalInContext() {
    const inscopeContext = getInScopeContext(this.getAttributeNode('ref') || this, this.ref);

    // reset nodeset
    this.nodeset = [];

    // A predicate in `ref` (eg. `greeting[../b]`) reads nodes this bind never resolves
    // to. Record them so recalculate() can tell this bind's nodeset membership depends
    // on them too (issue #125) - not just its own facets.
    const needsTracking = typeof this.ref === 'string' && this.ref.includes('[');
    const touchedNodes = needsTracking ? new Set() : null;
    const domFacade = touchedNodes
      ? new DependencyNotifyingDomFacade(node => touchedNodes.add(node))
      : null;

    if (this.ref === '' || this.ref === null) {
      this.nodeset = inscopeContext;
    } else if (Array.isArray(inscopeContext)) {
      inscopeContext.forEach(n => {
        if (XPathUtil.isSelfReference(this.ref)) {
          this.nodeset = inscopeContext;
        } else {
          // eslint-disable-next-line no-lonely-if
          if (this.ref) {
            const localResult = domFacade
              ? evaluateXPath(this.ref, n, this, {}, {}, domFacade)
              : evaluateXPathToNodes(this.ref, n, this);
            localResult.forEach(item => {
              this.nodeset.push(item);
            });
            /*
                                                const localResult = fx.evaluateXPathToFirstNode(this.ref, n, null, {namespaceResolver:  this.namespaceResolver});
                                                this.nodeset.push(localResult);
                        */
          }
          // console.log('local result: ', localResult);
          // this.nodeset.push(localResult);
        }
      });
    } else {
      const inst = this.getModel().getInstance(this.instanceId);
      if (inst.type === 'xml' || inst.type === 'html') {
        this.nodeset = domFacade
          ? evaluateXPath(this.ref, inscopeContext, this, {}, {}, domFacade)
          : evaluateXPathToNodes(this.ref, inscopeContext, this);
      } else if (inst.type === 'json') {
        // ✅ JSON must also resolve the nodeset via XPath evaluation
        this.nodeset = evaluateXPathToNodes(this.ref, inscopeContext, this);
      } else {
        this.nodeset = [];
      }
    }

    // Nodes read by the predicate but not part of the result (self-matches don't count -
    // a bind's own value changing is already handled through its normal path/facets).
    this._refPredicateDeps = touchedNodes
      ? Array.from(touchedNodes).filter(n => !this.nodeset.includes(n))
      : [];
  }

  _createModelItems() {
    // console.log('#### ', thi+s.nodeset);

    if (Array.isArray(this.nodeset)) {
      // console.log('################################################ ', this.nodeset);
      // Array.from(this.nodeset).forEach((n, index) => {
      Array.from(this.nodeset).forEach(n => {
        // console.log('node ',n);
        // this._createModelItem(n, index);
        this._createModelItem(n);
      });
    } else {
      this._createModelItem(this.nodeset);
    }
  }

  /**
   * creates a ModelItem for given instance node.
   *
   * Please note that for textnode no ModelItem is created but instead the one of its parent is used which either
   * must exist and be initialized already when we hit the textnode.
   * @param node
   * @private
   */
  // _createModelItem(node, index) {
  _createModelItem(node) {
    // console.log('_createModelItem node', node, index);

    /*
                this.calculateReferences = this._getReferencesForProperty(this.calculate,node);
                this.readOnlyReferences = this._getReferencesForProperty(this.readonly,node);
                this.requiredReferences = this._getReferencesForProperty(this.required,node);
                this.relevantReferences = this._getReferencesForProperty(this.relevant,node);
                this.constraintReferences = this._getReferencesForProperty(this.constraint,node);
        */

    /*
        if bind is the dot expression we use the modelitem of the parent
         */
    if (XPathUtil.isSelfReference(this.ref)) {
      const parentBoundElement = XPathUtil.getClosest('fx-bind[ref]', this.parentElement);
      // console.log('parent bound element ', parentBoundElement);

      if (parentBoundElement) {
        // todo: Could be fancier by combining them
        parentBoundElement.required = this.required; // overwrite parent property!
      } else {
        console.error('no parent bound element');
      }

      return;
    }

    // let value = null;
    // const mItem = {};
    /*
    let targetNode = {};
    if (node.nodeType === node.TEXT_NODE) {
      // const parent = node.parentNode;
      // console.log('PARENT ', parent);
      targetNode = node.parentNode;
    } else {
      targetNode = node;
    }
*/
    const targetNode = node;

    // const path = fx.evaluateXPath('path()',node);
    // const path = this.getPath(node);
    const instanceId = XPathUtil.resolveInstance(this, this.ref);

    const path = getPath(node, instanceId);
    // const shortPath = this.shortenPath(path);

    // ### constructing default modelitem - will get evaluated during recalculate()
    // ### constructing default modelitem - will get evaluated during recalculate()
    // ### constructing default modelitem - will get evaluated during recalculate()
    // const newItem = new ModelItem(shortPath,
    const fore = this.closest('fx-fore');
    const newItem = new ModelItem(path, this.getBindingExpr(), targetNode, this, instanceId, fore);

    const alert = this.getAlert();
    if (alert) {
      newItem.addAlert(alert);
    }

    // a node bound more than once resolves to the already registered item - keep this bind's alert
    const registered = this.getModel().registerModelItem(newItem);
    if (alert && registered) registered.addAlert(alert);
  }

  /**
   * The nodes an expression of this bind reads, evaluated against a single context node.
   *
   * @param  {string}  propertyExpr  The XPath to get the referenced nodes from
   * @param  {Node}    node          The context node to evaluate propertyExpr against
   *
   * @return {Node[]}  The nodes that are referenced by the XPath
   *
   * todo: DependencyNotifyingDomFacade reports back too much in some cases like 'a[1]' and 'a[1]/text[1]'
   */
  getReferences(propertyExpr, node) {
    if (!propertyExpr) return [];
    if (this.bindType === 'json') {
      return jsonReferences(propertyExpr, lookup => evaluateXPathToNodes(lookup, node, this));
    }
    // Only the nodes read are of interest. A failing expression is reported when it is computed:
    // here the values it needs may not have been calculated yet.
    return xmlReferences(facade =>
      evaluateXPathToString(propertyExpr, node, this, facade, '', { silent: true }),
    );
  }

  /*
    static getReferencesForRef(ref,nodeset){
      if (ref && nodeset) {
        const touchedNodes = new Set();
        const domFacade = new DependencyNotifyingDomFacade(otherNode => touchedNodes.add(otherNode));
        nodeset.forEach(node => {
          evaluateXPathToString(ref, node, this, domFacade);
        });

      return Array.from(touchedNodes.values());
    }
    return [];
  }
  */

  _initBooleanModelItemProperty(property, node) {
    // evaluate expression to boolean
    const propertyExpr = this[property];
    // console.log('####### ', propertyExpr);
    const result = evaluateXPathToBoolean(propertyExpr, node, this);
    return result;
  }

  static shortenPath(path) {
    const steps = path.split('/');
    let result = '';
    for (let i = 2; i < steps.length; i += 1) {
      const step = steps[i];
      if (step.indexOf('{}') !== -1) {
        const q = step.split('{}');
        result += `/${q[1]}`;
      } else {
        result += `/${step}`;
      }
    }
    return result;
  }

  /**
   * return the instance id this bind is associated with. Resolves upwards in binds to either find an expr containing
   * and instance() function or if not found return 'default'.
   * @private
   */
  _getInstanceId() {
    const bindExpr = this.getBindingExpr();
    // console.log('_getInstanceId bindExpr ', bindExpr);
    if (bindExpr.startsWith('instance(')) {
      this.instanceId = XPathUtil.getInstanceId(bindExpr);
      return;
    }
    if (!this.instanceId && this.parentNode.nodeName === 'FX-BIND') {
      let parent = this.parentNode;
      while (parent && !this.instanceId) {
        const ref = parent.getBindingExpr();
        if (ref.startsWith('instance(')) {
          this.instanceId = XPathUtil.getInstanceId(ref);
          return;
        }
        if (parent.parentNode.nodeName !== 'FX-BIND') {
          this.instanceId = 'default';
          break;
        }
        parent = parent.parentNode;
      }
    }
    this.instanceId = 'default';
  }
}

if (!customElements.get('fx-bind')) {
  customElements.define('fx-bind', FxBind);
}
