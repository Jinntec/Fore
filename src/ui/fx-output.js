import { Fore } from '../fore.js';
import XfAbstractControl from './abstract-control.js';
import { evaluateXPath, evaluateXPathToStrings } from '../xpath-evaluation.js';
import getInScopeContext from '../getInScopeContext.js';
import { setSanitizedHtml } from '../sanitize-html.js';

/**
 * todo: review placing of value. should probably work with value attribute and not allow slotted content.
 *
 * @attr {'html'|'image'} [mediatype] The mediatype for the output. When set to `html` the value is
 * rendered as HTML. The markup is sanitized against Cross-site Scripting (XSS) with DOMPurify
 * before rendering.
 *
 * @attr {boolean} [unsafe] When using mediatype="html", whether to directly input the HTML into the
 * DOM without sanitation. This opens up Cross-site Scripting attacks when the instance can be
 * changed by the user.
 */
export class FxOutput extends XfAbstractControl {
  /*
  static get properties() {
    return {
      ...super.properties,
      valueAttr: {
        type: String,
      },
    };
  }

*/
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this.valueAttr = this.hasAttribute('value') ? this.getAttribute('value') : null;
    // Outputs are always readonly!
    this.readonly = true;
    /**
     * Whether to unsafely directly put HTML into the DOM when mediatype is html
     */
    this.unsafe = false;
  }

  connectedCallback() {
    const style = `
          :host {
            display: inline-block;
            max-width:100%;
          }
          #widget {
            display: inline-block;
          }
          .label{
            display: inline-block;
          }
          #value{
            max-width:100%;
          }
        `;

    const outputHtml = `
            <slot name="label"></slot>

            <span id="value">
                <slot name="default"></slot>
            </span>
        `;

    const sheet = Fore.getSharedStyleSheet(style);
    if (sheet) {
      this.shadowRoot.innerHTML = outputHtml;
      this.shadowRoot.adoptedStyleSheets = [sheet];
    } else {
      this.shadowRoot.innerHTML = `
            <style>
                ${style}
            </style>
            ${outputHtml}
        `;
    }
    // this.widget = this.shadowRoot.querySelector('#widget');
    // this.widget = this.getWidget();
    // console.log('widget ', this.widget);
    this.mediatype = this.hasAttribute('mediatype') ? this.getAttribute('mediatype') : null;

    this.unsafe = !!this.hasAttribute('unsafe');

    // The label is a slotted light-DOM element while the widget is a shadow-DOM <span> - an id
    // reference (for/aria-labelledby) can't cross that boundary, so derive an aria-label string
    // (which can) from the slotted label's text instead.
    const labelSlot = this.shadowRoot.querySelector('slot[name="label"]');
    const applyLabel = () => {
      const text = this._getLabelText();
      const valueEl = this.getWidget();
      if (text) {
        valueEl.setAttribute('aria-label', text);
      } else {
        valueEl.removeAttribute('aria-label');
      }
    };
    labelSlot.addEventListener('slotchange', applyLabel);
    applyLabel();

    /*
    this.addEventListener('slotchange', e => {
      console.log('slotchange ', e);
    });
*/
  }

  async refresh() {
    // Resolve the ref first. The ref will set the `nodeset` which is important for the 'context'
    if (this.ref) {
      await super.refresh();
    }
    if (!this.isConnected) return; // nothing to render into: removed, or never inserted

    // ### 2. Eval the value
    if (this.valueAttr) {
      this.value = this.getValue();
      await this.updateWidgetValue();
    }
  }

  /**
   * Shows the current result of the `value` expression if it differs from what is shown. Unlike a
   * `ref`, the expression is not bound to a model item that would notify about changes, so the
   * fx-fore calls this in every refresh.
   *
   * @param {import('../DependencyNotifyingDomFacade.js').DependencyNotifyingDomFacade} [domFacade]
   * @param {Node} [context] the context to evaluate in, if already known
   */
  async updateValue(domFacade = null, context = undefined) {
    // not rendered yet: connectedCallback and the first refresh come first
    if (!this.valueAttr || !this.shadowRoot.getElementById('value')) return;
    const value = this.getValue(domFacade, context);
    if (this._shownAs(value) === this._shown) return;
    this.value = value;
    await this.updateWidgetValue();
  }

  /** What is rendered for `value`: a node shown as HTML changes without becoming another node. */
  _shownAs(value) {
    return value?.nodeType ? new XMLSerializer().serializeToString(value) : value;
  }

  getValue(domFacade = null, context = undefined) {
    try {
      const inscopeContext = context ?? getInScopeContext(this, this.valueAttr);
      if (this.hasAttribute('html')) {
        return evaluateXPath(this.valueAttr, inscopeContext, this, {}, {}, domFacade)[0];
      }

      return evaluateXPathToStrings(this.valueAttr, inscopeContext, this, domFacade)[0];
    } catch (error) {
      console.error(error);
      Fore.dispatch(this, 'error', { message: error });
    }
    return null;
  }

  getWidget() {
    const valueWrapper = this.shadowRoot.getElementById('value');
    return valueWrapper;
  }

  _getLabelText() {
    const labelSlot = this.shadowRoot.querySelector('slot[name="label"]');
    if (!labelSlot) return '';
    return labelSlot
      .assignedNodes({ flatten: true })
      .map(n => n.textContent)
      .join('')
      .trim();
  }

  handleReadonly() {
    // An output is always read-only
    this.setAttribute('readonly', 'readonly');
  }

  async updateWidgetValue() {
    this._shown = this._shownAs(this.value);
    const valueWrapper = this.shadowRoot.getElementById('value');
    valueWrapper.innerHTML = '';

    if (this.mediatype === 'html') {
      // JSON instances use a lens, so modelItem.node is null — fall back to this.value
      const source = this.modelItem?.node ?? this.value;
      if (source) {
        // The markup is untrusted and gets sanitized against XSS before rendering. Nodes are
        // serialized first, which also leaves the instance untouched (previously the node was
        // moved out of the model into the widget).
        const html = source.nodeType
          ? new XMLSerializer().serializeToString(source)
          : String(source);
        if (this.unsafe) {
          valueWrapper.innerHTML = html;
        } else {
          setSanitizedHtml(valueWrapper, html);
        }
      }
      return;
    }

    if (this.mediatype === 'image') {
      const img = document.createElement('img');
      img.setAttribute('src', this.value);
      // axe/WCAG require the accessible name directly on the <img> - aria-label on the
      // wrapping #value span (see applyLabel() above) doesn't satisfy that for a descendant
      // img. Empty alt is still valid (marks it decorative) when no label is given.
      img.setAttribute('alt', this._getLabelText());
      // Reset the output before adding the image
      this.innerHTML = '';
      valueWrapper.appendChild(img);
      return;
    }

    valueWrapper.textContent = this.value;
  }

  isReadonly() {
    return true;
  }
}

if (!customElements.get('fx-output')) {
  customElements.define('fx-output', FxOutput);
}
