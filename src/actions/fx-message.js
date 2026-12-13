import { AbstractAction } from './abstract-action.js';
import { evaluateXPathToString } from '../xpath-evaluation.js';
import { Fore } from '../fore.js';
import getInScopeContext from '../getInScopeContext.js';

/**
 * `fx-message`
 *
 * Action to display messages to the user.
 *
 * `level` says how important the message is (and picks the toast it is shown in), `appearance`
 * selects how it looks, e.g. `toast` (default) or `banner`. See `FxFore.registerMessageAppearance`.
 * `duration` says how long the message stays, in milliseconds - it wins over the duration of the
 * appearance and of the level, so a `sticky` message with a duration closes by itself. Without it,
 * an ephemeral message stays long enough to read it (`FxFore.readingTime`).
 *
 * @attr {string} [level=ephemeral] ephemeral, sticky, error, warn or modal
 * @attr {string} [appearance] name of a registered message appearance, e.g. toast or banner
 * @attr {number} [duration] milliseconds the message stays; -1 keeps it until closed
 */
class FxMessage extends AbstractAction {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  static get properties() {
    return {
      ...AbstractAction.properties,
      modelItem: undefined,
      messageTextContent: {
        type: String,
        get value() {
          return 'here!';
        },
      },
    };
  }

  connectedCallback() {
    super.connectedCallback();
    this.event = this.hasAttribute('event') ? this.getAttribute('event') : '';
    this.level = this.hasAttribute('level') ? this.getAttribute('level') : 'ephemeral';
    this.appearance = this.getAttribute('appearance');
    const duration = Number.parseInt(this.getAttribute('duration'), 10);
    this.duration = Number.isNaN(duration) ? null : duration;
    this.message = '';

    this.messageTextContent = this.textContent;
    const style = `
        :host{
            display:none;
        }
    `;
    this.shadowRoot.innerHTML = `
        <style>
            ${style}
        </style>
        ${this.renderHTML()}
    `;
  }

  /*
  disconnectedCallback() {
    // super.disconnectedCallback();
    this.targetElement.removeEventListener(this.event, e => this.execute(e));
  }
*/

  // eslint-disable-next-line class-methods-use-this
  renderHTML() {
    return `
        <slot></slot>
    `;
  }

  async perform() {
    super.perform();
    if (this.hasAttribute('value')) {
      this.message = this._getValue();
    } else {
      this.getOwnerForm().evaluateTemplateExpression(this.messageTextContent, this.firstChild);
      this.message = this.textContent;
    }

    this.dispatchEvent(
      new CustomEvent('message', {
        composed: false,
        bubbles: true,
        detail: {
          level: this.level,
          message: this.message,
          appearance: this.appearance,
          duration: this.duration,
        },
      }),
    );
  }

  _getValue() {
    if (this.hasAttribute('value')) {
      const valAttr = this.getAttribute('value');
      try {
        const inscopeContext = getInScopeContext(this, valAttr);
        const result = evaluateXPathToString(valAttr, inscopeContext, this, null, null);
        // null: it could not be evaluated, the text content stands in
        if (result !== null) return result;
      } catch (error) {
        console.error(error);
        Fore.dispatch(this, 'error', { message: error });
      }
    }
    if (this.textContent) {
      return this.textContent;
    }
    return null;
  }
}

if (!customElements.get('fx-message')) {
  window.customElements.define('fx-message', FxMessage);
}
