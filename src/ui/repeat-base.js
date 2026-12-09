/**
 * Base class of fx-repeat-attributes, the repeat bound via `data-ref`.
 *
 * It holds the insert and delete handling. Rendering, nodeset evaluation and the index are the
 * subclass' business. fx-repeat does not use this class.
 */
import { Fore } from '../fore.js';
import { evaluateXPath } from '../xpath-evaluation.js';
import { withDraggability } from '../withDraggability.js';
import { UIElement } from './UIElement.js';
import { FxBind } from '../fx-bind.js';

export class RepeatBase extends withDraggability(UIElement, false) {
  get repeatSize() {
    return this.querySelectorAll(':scope > fx-repeatitem').length;
  }

  set repeatSize(size) {
    this.size = size;
  }

  connectedCallback() {
    super.connectedCallback();

    // Listen for insertion events
    this.handleInsert = event => {
      const { detail } = event;

      // Step 1: Refresh/re-evaluate the nodeset
      const oldNodesetLength = this.nodeset.length;
      this._evalNodeset();
      const newNodesetLength = this.nodeset.length;
      if (oldNodesetLength === newNodesetLength) {
        return;
      }

      this._insertHandler(detail.insertedNodes);
    };

    this.getOwnerForm().addEventListener('insert', this.handleInsert);

    this.handleDelete = event => {
      const { detail } = event;
      if (!detail || !detail.deletedNodes) {
        return;
      }

      // Remove corresponding repeat items for deleted nodes
      detail.deletedNodes.forEach(node => {
        this._deleteHandler(node);
        //        this.removeRepeatItemForNode(node);
      });
      this.getOwnerForm().addToBatchedNotifications(this);
    };
    this.getOwnerForm().addEventListener('deleted', this.handleDelete);
  }

  disconnectedCallback() {
    if (super.disconnectedCallback) super.disconnectedCallback();
    this.getOwnerForm().removeEventListener('deleted', this.handleDelete);
    this.getOwnerForm().removeEventListener('insert', this.handleInsert);
  }

  /**
   * Handle an insert
   *
   * @param {Node} node
   */
  _insertHandler(node) {
    /**
     * @type {number}
     */
    const insertionIndex = this.nodeset.indexOf(node) + 1;
    // Step 2: Get current repeat items and create a new item
    // todo: search fx-bind elements with same nodeset as this repeat - if present update modelItem instead of creating one
    const newRepeatItem = this._createNewRepeatItem(insertionIndex, node);

    // Generate the parent `modelItem` for the new repeat item
    this.opNum++;
    let parentModelItem = FxBind.createModelItem(this.ref, node, this, this.opNum);
    // IMPORTANT: registerModelItem may return an existing canonical ModelItem for the same path.
    // Always keep using the returned instance to avoid "ghost" ModelItems that still notify.
    parentModelItem = this.getModel().registerModelItem(parentModelItem);
    newRepeatItem.modelItem = parentModelItem;

    this.setIndex(insertionIndex);

    // parentModelItem already registered above

    // Step 5: Create modelItems recursively for child elements
    this._createModelItemsRecursively(newRepeatItem, parentModelItem);

    // Step 6: Notify and refresh the UI
    this.getOwnerForm().scanForNewTemplateExpressionsNextRefresh(newRepeatItem);

    this.getOwnerForm().addToBatchedNotifications(newRepeatItem);
  }

  /**
   * @abstract
   *
   * @param {number} index - the one-based index of where to insert the new node
   * @param {Node} node - the new node that's inserted
   *
   * @returns {HTMLElement}
   */
  _createNewRepeatItem(index, node) {
    throw new Error('Not implemented');
  }

  _deleteHandler(deleted) {
    // grab the current repeat items (tweak selector if yours differs)
    /**
     * @type {import('./fx-repeatitem.js').FxRepeatitem[]}
     */
    const items = this.getRepeatItems();

    /*
    const items = Array.from(
      this.querySelectorAll(
        ':scope > fx-repeatitem, :scope > .fx-repeatitem',
      ),
    );
*/

    this._evalNodeset();

    const indexToRemove = items.findIndex(item => item.nodeset === deleted);
    if (indexToRemove === -1) {
      return;
    }
    const itemToRemove = items[indexToRemove];

    itemToRemove.remove();

    // Make the next item the 'current'
    this.setIndex(indexToRemove + 1);
  }

  /**
   * @abstract
   */
  setIndex(index) {
    throw new Error('Not implemented');
  }

  applyIndex(repeatItem) {
    this._removeIndexMarker();
    if (repeatItem) {
      repeatItem.setAttribute('repeat-index', '');
    }
  }

  _createModelItemsRecursively(parentNode, parentModelItem) {
    const parentWithDewey = parentModelItem?.path || null; // e.g. $default/AllowanceCharge[2]_1
    const parentBase = parentWithDewey ? parentWithDewey.replace(/_\d+$/, '') : null; // e.g. $default/AllowanceCharge[2]

    // Robust Dewey rewrite that tolerates $inst vs instance('inst') forms
    const __applyDeweyRewrite = mi => {
      if (!mi || typeof mi.path !== 'string' || !parentModelItem?.path) return;

      const pWith = parentModelItem.path; // e.g. $default/AllowanceCharge[2]_1  or  instance('default')/AllowanceCharge[2]_1
      const opMatch = pWith.match(/_(\d+)$/);
      if (!opMatch) return;
      const op = opMatch[1];

      // Normalize to $name/ and strip _n on parent; normalize child for prefix test only
      const toDollar = s => s.replace(/^instance\('([^']+)'\)\//, (_m, g1) => `$${g1}/`);
      const parentBaseNorm = toDollar(pWith).replace(/_\d+$/, ''); // $default/AllowanceCharge[2]
      const childNorm = toDollar(mi.path);

      if (!childNorm.startsWith(parentBaseNorm)) return; // unrelated subtree

      // Preserve original style of child's instance prefix
      const childUsesInstanceFn = /^instance\('/.test(mi.path);
      const parentBaseInChildStyle = childUsesInstanceFn
        ? parentBaseNorm.replace(/^\$([A-Za-z0-9_-]+)\//, `instance('$1')/`)
        : parentBaseNorm;

      // If already suffixed for this parent, nothing to do
      if (mi.path.startsWith(`${parentBaseInChildStyle}_`)) return;

      // Inject _op immediately after the parent base segment
      this.getModel()._setModelItemPath(
        mi,
        `${parentBaseInChildStyle}_${op}${mi.path.slice(parentBaseInChildStyle.length)}`,
      );
    };

    if (parentNode.attachObserver) {
      parentNode.attachObserver();
    }
    Array.from(parentNode.children).forEach(child => {
      const nextParentMI = parentModelItem;

      // Skip native/embedded widgets that may carry a 'ref' but are UI only
      const isWidgetEl =
        child &&
        ((child.classList && child.classList.contains('widget')) ||
          (typeof Fore !== 'undefined' && Fore.isWidget && Fore.isWidget(child)) ||
          (child.tagName &&
            ['INPUT', 'SELECT', 'TEXTAREA', 'OPTION', 'DATALIST'].includes(child.tagName)));

      if (!isWidgetEl && child.hasAttribute('ref')) {
        const ref = child.getAttribute('ref').trim();
        if (ref && ref !== '.') {
          // Evaluate the FULL ref once — this yields the terminal (last) node(s)
          let node = evaluateXPath(ref, parentModelItem.node, this);
          if (Array.isArray(node)) node = node[0];

          if (node) {
            let modelItem = this.getModel().getModelItem(node);
            if (!modelItem) {
              // Create a ModelItem only for the final node; children never get their own opNum
              modelItem = FxBind.createModelItem(ref, node, child, null);
              modelItem.parentModelItem = parentModelItem;
              // IMPORTANT: keep using the canonical instance returned by registerModelItem.
              // Otherwise a throwaway ModelItem can leak into observer graphs and be notified.
              modelItem = this.getModel().registerModelItem(modelItem);
            }

            // Always apply Dewey rewrite (handles both $inst and instance('inst') forms)
            __applyDeweyRewrite(modelItem);

            child.nodeset = node;
            if (child.attachObserver) child.attachObserver();
          }
        }
      }

      // Recurse into non-widget subtrees
      if (!isWidgetEl) this._createModelItemsRecursively(child, nextParentMI);
    });
  }
}

// Global accessor for non-module inclusion
if (typeof window !== 'undefined') {
  window.RepeatBase = window.RepeatBase || RepeatBase;
}
