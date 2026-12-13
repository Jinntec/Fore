import { Fore } from '../fore.js';
// import XfAbstractControl from "./fx-abstract-control";
import { FxContainer } from './fx-container.js';

/**
 * `fx-group`
 * Groups UI elements and optionally sets a common binding context for them via `ref`.
 * Children evaluate their own `ref` relative to the group's bound node.
 *
 * Like all containers, a group reacts only to the `relevant` facet: a non-relevant (or missing)
 * bound node hides the whole subtree. Sets `role="group"` on itself.
 *
 * Attributes:
 * - `ref` (optional) - binding expression; becomes the context node for children
 * - `collapse` - reflected boolean flag for CSS styling; no built-in behavior
 * - `on-demand` - hidden until activated (e.g. via fx-control-menu); dispatches `show-group`
 *
 * @customElement
 */
class FxGroup extends FxContainer {
  static get properties() {
    return {
      ...super.properties,
      collapse: {
        type: Boolean,
        reflect: true,
      },
    };
  }
  constructor() {
    super();
    this.collapse = false;
  }

  connectedCallback() {
    super.connectedCallback();
    this.setAttribute('role', 'group');
  }

  render() {
    return `
      <slot></slot>
    `;
  }

  /**
   * overwrites Abstract Control.
   *
   * Groups only reacts to 'relevant' property.
   */
  handleModelItemProperties() {
    this.handleRelevant();
  }

  async refresh(force) {
    super.refresh(force);
    // Make the maybe filtered refresh an unconditional forced refresh: This fx-group changes the
    // context item
    return Fore.refreshChildren(this, !!force);
  }

  /**
   * activates a control that uses 'on-demand' attribute
   */
  activate() {
    this.removeAttribute('on-demand');
    this.style.display = '';
    if (this.isBound()) {
      this.refresh(true);
    }
    Fore.dispatch(this, 'show-group', {});
  }
}

if (!customElements.get('fx-group')) {
  window.customElements.define('fx-group', FxGroup);
}
