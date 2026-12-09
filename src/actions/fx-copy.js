import '../fx-model.js';
import { AbstractAction } from './abstract-action.js';

/**
 * `fx-copy`
 * Copies what `ref` points to into the clipboard: elements and documents as XML, other nodes as
 * their value, JSON objects and arrays as JSON.
 *
 * @customElement
 */
export default class FxCopy extends AbstractAction {
  static get properties() {
    return {
      ...super.properties,
      ref: {
        type: String,
      },
      to: {
        type: String,
      },
    };
  }

  constructor() {
    super();
    this.ref = '';
    this.to = '';
  }

  connectedCallback() {
    if (super.connectedCallback) {
      super.connectedCallback();
    }

    if (this.hasAttribute('ref')) {
      this.ref = this.getAttribute('ref');
    } else {
      throw new Error('fx-copy must specify a "ref" attribute');
    }
    this.to = this.getAttribute('to');
  }

  async perform() {
    await super.perform();

    const text = FxCopy._toText(this.nodeset);
    if (text === null) {
      console.warn(`fx-copy: ref '${this.ref}' matches nothing`);
      return;
    }
    await navigator.clipboard.writeText(text);
  }

  static _toText(value) {
    if (value === null || value === undefined) return null;
    if (value.__jsonlens__) return FxCopy._toText(value.value);
    if (value.nodeType === Node.ELEMENT_NODE || value.nodeType === Node.DOCUMENT_NODE) {
      return new XMLSerializer().serializeToString(value);
    }
    if (value.nodeType) return value.nodeValue;
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }
}

if (!customElements.get('fx-copy')) {
  window.customElements.define('fx-copy', FxCopy);
}
