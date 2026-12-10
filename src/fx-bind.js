import { withBind } from './model/bind-base.js';
import ForeElementMixin from './ForeElementMixin.js';
import {
  evaluateXPathToNodes,
  evaluateXPathToString,
} from './xpath-evaluation.js';
import { XPathUtil } from './xpath-util.js';
import getInScopeContext from './getInScopeContext.js';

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
export class FxBind extends withBind(ForeElementMixin) {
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

    };
  }

  connectedCallback() {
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

    this.enter();

    // ✅ Create modelitems for both types
    if (this.bindType === 'xml') {
      this._createModelItems();
    } else if (this.bindType === 'json') {
      this._createModelItemsForJSON();
    }

    this._processChildren(model);
  }

  _evaluationScope() {
    return this;
  }

  _processChildren(model) {
    const childbinds = this.querySelectorAll(':scope > fx-bind');
    Array.from(childbinds).forEach(bind => {
      bind.init(model);
    });
  }

  /**
   * The inner binds without a `ref` of their own: what they declare holds for the nodes of this
   * bind, in addition to its own facets.
   *
   * @returns {FxBind[]}
   */
  selfBinds() {
    return Array.from(this.querySelectorAll(':scope > fx-bind'))
      .filter(bind => XPathUtil.isSelfReference(bind.getAttribute('ref')))
      .flatMap(bind => [bind, ...bind.selfBinds()]);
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

    const model = this.getModel();
    this.nodeset.forEach(jsonNode => {
      // the item stands for the JSONNode itself (the lens)
      const newItem = model.createModelItem({
        target: jsonNode,
        instanceId,
        ref: this.getBindingExpr(),
        bind: this,
        fore,
        alert: this.getAlert(),
      });
      model.registerModelItem(newItem);
    });
  }

  /** the nodes `ref` selects */
  _select() {
    const inscopeContext = getInScopeContext(this.getAttributeNode('ref') || this, this.ref);

    if (this.ref === '' || this.ref === null) return inscopeContext;

    if (Array.isArray(inscopeContext)) {
      if (XPathUtil.isSelfReference(this.ref)) return inscopeContext;
      return this.selectEach(inscopeContext, node => evaluateXPathToNodes(this.ref, node, this));
    }

    const { type } = this.getModel().getInstance(this.instanceId);
    if (type !== 'xml' && type !== 'html' && type !== 'json') return [];
    return evaluateXPathToNodes(this.ref, inscopeContext, this);
  }

  _createModelItems() {

    if (Array.isArray(this.nodeset)) {
      // Array.from(this.nodeset).forEach((n, index) => {
      Array.from(this.nodeset).forEach(n => {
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

      if (!parentBoundElement) {
        console.error('no parent bound element');
        return;
      }

      // the facets are combined with those of the parent, see selfBinds()
      const alert = this.getAlert();
      if (alert) this.getModel().getModelItem(node)?.addAlert(alert);
      return;
    }

    const model = this.getModel();
    const alert = this.getAlert();
    // the facets are evaluated during recalculate()
    const newItem = model.createModelItem({
      target: node,
      instanceId: XPathUtil.resolveInstance(this, this.ref),
      ref: this.getBindingExpr(),
      bind: this,
      fore: this.closest('fx-fore'),
      alert,
    });

    // a node bound more than once resolves to the already registered item - keep this bind's alert
    const registered = model.registerModelItem(newItem);
    if (alert && registered) registered.addAlert(alert);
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
