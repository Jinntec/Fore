import { EditorView, basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { foreHtml } from './fore-html-mode.js';

const STYLES = `
  :host { display: block; }
  /* the height of the element reaches the editor through this wrapper; without it the editor grows with the text
     and cannot scroll */
  #editor { height: 100%; }
  .cm-editor { height: 100%; }
  .cm-scroller { overflow: auto; }
`;

/**
 * Source-code editor for Fore markup: HTML extended with knowledge of Fore's
 * fx-* elements/attributes (tag + attribute completion, and a linter flagging
 * unknown fx-* tags/attributes). See src/fore-html-mode.js.
 *
 * @attr {string} code - initial content
 * @attr {string} placeholder - placeholder text shown when empty
 * @prop {string} content - current editor content (get/set). Setting only replaces the part of
 *   the text that differs, so cursor and scroll position survive a programmatic update.
 * @fires update - fired (debounced) after the document changes; detail is the current text
 * @fires cursor - fired when the selection changes; detail is `{from, to, user}`, `user` being true
 *   when it was the user (mouse/keyboard) rather than selectRange() or a content update
 */
export class ForeCodemirror extends HTMLElement {
  static get observedAttributes() {
    return ['code'];
  }

  #view;
  #updateTimer;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
  }

  connectedCallback() {
    const style = document.createElement('style');
    style.textContent = STYLES;
    this.shadowRoot.appendChild(style);

    const wrapper = document.createElement('div');
    wrapper.id = 'editor';
    this.shadowRoot.appendChild(wrapper);

    const initialDoc = this.getAttribute('code') || this.textContent.trim() || '';

    this.#view = new EditorView({
      state: EditorState.create({
        doc: initialDoc,
        extensions: [
          basicSetup,
          EditorView.lineWrapping,
          foreHtml(),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) this.#emitUpdate();
            if (update.selectionSet || update.docChanged) {
              const { from, to } = update.state.selection.main;
              const user = update.transactions.some((tr) => tr.isUserEvent('select') || tr.isUserEvent('input') || tr.isUserEvent('delete'));
              this.dispatchEvent(new CustomEvent('cursor', { detail: { from, to, user }, bubbles: true, composed: true }));
            }
          }),
        ],
      }),
      parent: wrapper,
    });
  }

  disconnectedCallback() {
    this.#view?.destroy();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (name === 'code' && this.#view && oldValue !== newValue) {
      this.content = newValue || '';
    }
  }

  #emitUpdate() {
    clearTimeout(this.#updateTimer);
    this.#updateTimer = setTimeout(() => {
      this.dispatchEvent(new CustomEvent('update', { detail: this.content, bubbles: true, composed: true }));
    }, 300);
  }

  get content() {
    return this.#view ? this.#view.state.doc.toString() : '';
  }

  set content(text) {
    if (!this.#view) return;
    const next = text || '';
    const prev = this.#view.state.doc.toString();
    if (next === prev) return;
    // replace only what differs: keeps the cursor, selection and scroll position where they were
    let start = 0;
    const max = Math.min(prev.length, next.length);
    while (start < max && prev.charCodeAt(start) === next.charCodeAt(start)) start += 1;
    let endPrev = prev.length;
    let endNext = next.length;
    while (endPrev > start && endNext > start && prev.charCodeAt(endPrev - 1) === next.charCodeAt(endNext - 1)) {
      endPrev -= 1;
      endNext -= 1;
    }
    this.#view.dispatch({ changes: { from: start, to: endPrev, insert: next.slice(start, endNext) } });
  }

  /**
   * Select a range and scroll it into view, without taking focus.
   * @param {number} from
   * @param {number} to
   */
  selectRange(from, to) {
    if (!this.#view) return;
    const len = this.#view.state.doc.length;
    const anchor = Math.max(0, Math.min(from, len));
    const head = Math.max(0, Math.min(to, len));
    this.#view.dispatch({
      selection: { anchor, head },
      effects: EditorView.scrollIntoView(anchor, { y: 'nearest', yMargin: 40 }),
    });
  }

  focus() {
    this.#view?.focus();
  }
}

customElements.define('fore-codemirror', ForeCodemirror);
