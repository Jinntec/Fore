import { Fore } from '../fore.js';

/**
 * @deprecated - use the native HTML `<dialog>` element instead, which already provides a
 * focus trap, `aria-modal`, and Escape-to-close for free. `fx-show`/`fx-hide` work unchanged
 * against `<dialog>` (see `demo/dialog.html`), so this is a markup-only migration.
 */
export class FxDialog extends HTMLElement {
  static get properties() {
    return {
      id: String,
    };
  }

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._closeOnEscape = event => {
      if (event.key === 'Escape') this.close();
    };
  }

  connectedCallback() {
    const style = `
          :host {
            display:none;
            height: 100vh;
            width:100vw;
            position:fixed;
            left:0;
            top:0;
            right:0;
            bottom:0;
            transition:opacity 0.4s linear;
          }

        `;

    this.shadowRoot.innerHTML = this.render(style);
    this.id = this.getAttribute('id');

    // const dialog = document.getElementById(this.id);

    const closeBtn = this.querySelector('.close-dialog');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        window.removeEventListener('keyup', this._closeOnEscape);
        this.classList.remove('show');
      });
    }
    this.setAttribute('role', 'dialog');
    this.setAttribute('aria-modal', 'false');

    /*
    this.addEventListener('transitionend', () => {
      console.log('transitionend');
      // this.style.display = 'none';
    });
*/

    this.focus();
  }

  render(styles) {
    return `
      <style>
          ${styles}
      </style>
      <slot></slot>
    `;
  }

  disconnectedCallback() {
    window.removeEventListener('keyup', this._closeOnEscape);
  }

  showModal() {
    window.addEventListener('keyup', this._closeOnEscape);
    this.classList.add('show');
  }

  async close() {
    window.removeEventListener('keyup', this._closeOnEscape);
    await Fore.fadeOutElement(this, 400);
    this.classList.remove('show');
  }
}

if (!customElements.get('fx-dialog')) {
  customElements.define('fx-dialog', FxDialog);
}
