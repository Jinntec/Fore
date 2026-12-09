import { createTypedValueFactory, domFacade as fontoDomFacade } from 'fontoxpath';
import XfAbstractControl from './abstract-control.js';
import {
  evaluateXPath,
  evaluateXPathToString,
  evaluateXPathToFirstNode,
} from '../xpath-evaluation.js';
import getInScopeContext from '../getInScopeContext.js';
import { Fore } from '../fore.js';
import { isSameOrigin, warnCrossOriginBlocked } from '../same-origin.js';
import { debounce } from '../events.js';
import { FxModel } from '../fx-model.js';
import { FxFore } from '../fx-fore.js';
import { DependencyNotifyingDomFacade } from '../DependencyNotifyingDomFacade';
import '../fx-instance.js';

const WIDGETCLASS = 'widget';
const typedValueFactory = createTypedValueFactory('item()*');

/**
 * `fx-control`
 * a generic wrapper for controls
 *
 *
 *
 * @customElement
 * @demo demo/index.html
 */

/*
function debounce( func, timeout = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      func.apply(this, args);
    }, timeout);
  };
}
*/
export default class FxControl extends XfAbstractControl {
  constructor() {
    super();
    this.inited = false;
    this.nodeset = null;
    this.attachShadow({ mode: 'open' });

    /**
     * Flag that is raised while refreshing, to ignore any updates from the widget inside of us
     */
    this._isRefreshing = false;
  }

  static get properties() {
    return {
      ...XfAbstractControl.properties,
      credentials: {
        type: String,
      },
      initial: {
        type: Boolean,
      },
      src: {
        type: String,
      },
    };
  }

  _getValueOfWidget() {
    if (this.valueProp === 'selectedOptions') {
      // We have multiple! Just return that as space-separated for now
      return [...this.widget.selectedOptions].map(option => option.value).join(' ');
    }
    if (this.getAttribute('as') === 'xml') {
      // We are setting serialized XML here, so when roundtripping, parse it
      const value = this.widget[this.valueProp];
      const parser = new DOMParser();
      const doc = parser.parseFromString(value, 'application/xml');
      return doc.documentElement;
    }
    return this.widget[this.valueProp];
  }

  connectedCallback() {
    this.initial = this.hasAttribute('initial') ? this.getAttribute('initial') : null;
    this.src = this.hasAttribute('src') ? this.getAttribute('src') : null;
    this.loaded = false;
    this.initialNode = null;
    this.debounceDelay = this.hasAttribute('debounce') ? this.getAttribute('debounce') : null;

    this.updateEvent = this.hasAttribute('update-event')
      ? this.getAttribute('update-event')
      : 'blur';
    this.label = this.hasAttribute('label') ? this.getAttribute('label') : null;
    const style = `
      :host {
        display: flex;
        align-items: center;
        gap: 0.4em;
        position: relative;
      }
      .trash {
        position: absolute;
        right:0;
        top:0;
        cursor: pointer;
        color: #888;
        font-size: 0.65rem;
        align-self: center;
      }
      .trash:hover {
        color: red;
      }
      `;

    this.credentials = this.hasAttribute('credentials')
      ? this.getAttribute('credentials')
      : 'same-origin';
    if (!['same-origin', 'include', 'omit'].includes(this.credentials)) {
      console.error(
        `fx-submission: the value of credentials is not valid. Expected 'same-origin', 'include' or 'omit' but got '${this.credentials}'`,
        this,
      );
    }

    const controlHtml = this.renderHTML(this.ref);
    const sheet = Fore.getSharedStyleSheet(style);
    if (sheet) {
      this.shadowRoot.innerHTML = controlHtml;
      this.shadowRoot.adoptedStyleSheets = [sheet];
    } else {
      this.shadowRoot.innerHTML = `
            <style>
                ${style}
            </style>
            ${controlHtml}
        `;
    }

    this.widget = this.getWidget();
    this._associateLabel();
    this._associateDescriptions();

    this.addEventListener('mousedown', e => {
      // ### prevent mousedown events on all control content that is not the widget or within the widget
      if (!Fore.isWidget(e.target) && !e.target?.classList.contains('fx-hint')) {
        e.preventDefault();
        // e.stopImmediatePropagation();
      }
      this.widget.focus();
    });

    const defaultValueProp = this.widget.hasAttribute('multiple') ? 'selectedOptions' : 'value';
    this.valueProp = this.hasAttribute('value-prop')
      ? this.getAttribute('value-prop')
      : defaultValueProp;

    // console.log('widget ', this.widget);
    let listenOn = this.widget; // default: usually listening on widget

    if (this.hasAttribute('listen-on')) {
      const q = this.getAttribute('listen-on');
      const target = this.querySelector(q);
      if (target) {
        listenOn = target;
      }
    }
    // retained for setValue()'s undo-coalescing focus check (see there)
    this._listenOn = listenOn;

    this.addEventListener('keyup', () => {
      FxModel.dataChanged = true;
    });

    // ### convenience marker event
    if (this.updateEvent === 'enter') {
      this.widget.addEventListener('keyup', event => {
        if (event.keyCode === 13) {
          // console.info('handling Event:', event.type, listenOn);
          // Cancel the default action, if needed
          event.preventDefault();
          this.setValue(this._getValueOfWidget());
        }
      });
      this.updateEvent = 'blur'; // needs to be registered too
    }
    // blur both commits the final value and closes any open undo-coalescing session, so
    // typing into this field again after leaving it starts a new undo step. Must be a
    // normal (non-`once`) listener: a field can be focused/blurred more than once.
    const onBlur = () => {
      this.setValue(this._getValueOfWidget());
      this.getModel()?.getEffectiveUndoManager()?.endCoalescingSession();
      // leaving a field marks it visited: an unchanged value that is invalid (eg. an initial
      // one) triggers no update cycle, so show its validity state here
      if (this.modelItem && this.getOwnerForm()?.ready) this.handleValid();
    };

    if (this.debounceDelay) {
      listenOn.addEventListener(
        this.updateEvent,
        debounce(
          this,
          () => {
            // console.log('eventlistener ', this.updateEvent);
            // console.info('handling Event:', event.type, listenOn);
            this.setValue(this._getValueOfWidget());
          },
          this.debounceDelay,
        ),
      );
      listenOn.addEventListener('blur', onBlur);
    } else {
      listenOn.addEventListener(this.updateEvent, event => {
        if (this._isRefreshing) {
          // We are refreshing. No use in updating
          return;
        }
        this.setValue(this._getValueOfWidget());
      });
      listenOn.addEventListener('blur', onBlur);
    }

    this.addEventListener('return', e => {
      const newNodes = e.detail.nodeset;
      e.stopPropagation();

      this._replaceNode(newNodes);
    });

    this.widget.addEventListener('focus', () => {
      /*
            if (!this.classList.contains('visited')) {
                this.classList.add('visited');
            }
*/
    });

    this.template = this.querySelector('template');
    this.boundInitialized = false;
    this.static = !!this.widget.hasAttribute('static');
    super.connectedCallback();
  }

  /**
   * activates a control that uses 'on-demand' attribute
   */
  activate() {
    // console.log('fx-control.activate() called');
    this.removeAttribute('on-demand');
    this.style.display = '';
    this.refresh(true);
    Fore.dispatch(this, 'show-control', {});
    // Focus the widget after the control becomes visible
    requestAnimationFrame(() => {
      this.getWidget()?.focus();
    });
  }

  _debounce(func, timeout = 300) {
    let timer;
    return (...args) => {
      const context = this;
      clearTimeout(timer);
      timer = setTimeout(() => {
        func.apply(context, args);
      }, timeout);
    };
  }

  /**
   * updates the model with a new value by executing it's `<fx-setvalue>` action.
   *
   * In case `as='node'` or `as='xml'` is given the bound node is structurally replaced with
   * the widget's value, which is expected to be a node.
   *
   * @param val the new value to be set
   */
  setValue(val) {
    // console.log('Control.setValue', val, 'on', this);
    const modelitem = this.getModelItem();

    if (this.getAttribute('class')) {
      this.classList.add('visited');
    } else {
      this.setAttribute('class', 'visited');
    }

    if (modelitem?.readonly) {
      console.warn('attempt to change readonly node', modelitem);
      return; // do nothing when modelItem is readonly
    }

    // direct widget edits bypass the action pipeline (no execute()), so undo capture
    // happens here - unless an action chain is already running and capturing, or the
    // form is mid-refresh (teardown blurs replay stale widget values; recording those
    // would clear the redo stack right after an undo)
    const undoManager = this.getModel()?.getEffectiveUndoManager();
    const captureUndo =
      !!undoManager?.enabled &&
      FxFore.outermostHandler === null &&
      !this.getOwnerForm()?.isRefreshing;
    if (captureUndo) undoManager.beginCapture();
    const undoKey = captureUndo
      ? Array.isArray(modelitem?.node)
        ? modelitem.node[0]
        : modelitem?.node
      : null;
    const valueBefore = captureUndo ? modelitem?.value : null;
    // coalesce only while the widget is genuinely focused - a session opened by a fully
    // programmatic call (no real focus) would never see a blur to close it, and could
    // silently absorb an unrelated later edit to the same node. Also coalesce when a
    // session for this exact node is already open: the blur handler's own setValue() call
    // fires *after* document.activeElement has already moved away, so without this it
    // would wrongly split the final keystroke into its own entry instead of merging it
    // into the session that blur is about to close.
    const isFocused =
      captureUndo &&
      (document.activeElement === this._listenOn || undoManager?.openSession?.key === undoKey);
    const commitUndo = () => {
      if (!captureUndo) return;
      if (modelitem && modelitem.value !== valueBefore) {
        if (isFocused) {
          undoManager.commitCoalesced(undoKey);
        } else {
          undoManager.commit(undoKey);
        }
      } else {
        undoManager.discard();
      }
    };

    if (['node', 'xml'].includes(this.getAttribute('as'))) {
      const replace = this.shadowRoot.getElementById('replace');
      replace.replace(this.nodeset, val);
      if (modelitem && val && val !== modelitem.value) {
        modelitem.value = val;
        FxModel.dataChanged = true;
        commitUndo();
        replace.actionPerformed();
      } else {
        commitUndo();
      }
      return;
    }
    const setval = this.shadowRoot.getElementById('setvalue');
    setval.setValue(modelitem, val);
    commitUndo();

    /*
    if (this.modelItem instanceof ModelItem && !this.modelItem?.boundControls.includes(this)) {
      this.modelItem.boundControls.push(this);
    }
*/

    setval.actionPerformed(false);
    // this.visited = true;
  }

  _replaceNode(node) {
    // Note: clone the node while replacing to prevent the instances to leak through
    if (node.nodeType === Node.ATTRIBUTE_NODE) {
      this.modelItem.node.nodeValue = node.nodeValue;
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      this.modelItem.node.replaceWith(node.cloneNode(true));
    } else if (node.nodeType === Node.TEXT_NODE) {
      this.modelItem.node.nodeValue = node.textContent;
    } else {
      Fore.dispatch(this, 'warn', {
        message: 'trying to replace a node that is neither an Attribute, Elemment or Text node',
      });
    }
    // this.getOwnerForm().refresh();
    const body = this.closest('body');
    const outerfore = body.querySelector('fx-fore');
    outerfore.refresh(true);
  }

  renderHTML(ref) {
    const showTrash = this.hasAttribute('on-demand');
    const showIcon = this.closest('[show-icon]');
    return `
            ${this.label ? `${this.label}` : ''}
              <slot></slot>
            ${
              ['node', 'xml'].includes(this.getAttribute('as'))
                ? '<fx-replace id="replace" ref=".">'
                : `<fx-setvalue id="setvalue" ref="${ref}"></fx-setvalue>`
            }

        `;
  }

  /**
   * Associates the control's label with its widget.
   *
   * Two label mechanisms exist: a light-DOM `<label>` child (slotted alongside the widget, so
   * both share the same tree and `for`/`id` works), and the `label="..."` attribute (rendered as
   * bare text into the *shadow root* by `renderHTML()` - a different tree than the light-DOM
   * widget, so an id reference cannot cross that boundary and `aria-label` (a string, not an id
   * reference) is used instead).
   */
  _associateLabel() {
    const label = this.querySelector(':scope > label');
    if (label) {
      let id = label.getAttribute('for') || this.widget.id || `fx-${Fore.createUUID()}`;
      const labelsOwnWidget = !this.widget.id || this.widget.id === label.getAttribute('for');
      if (label.hasAttribute('for') && labelsOwnWidget && this.closest('fx-repeatitem')) {
        // The template is cloned per row, so an authored `for`/`id` pair would exist once per row
        // and every label would point at the first row's widget. Fore's own id lookups
        // (`resolveId`) deliberately rely on the authored ids of the Fore elements, so only the
        // native widget and its label get a row-unique id.
        id = `${id}-${Fore.createUUID()}`;
        label.setAttribute('for', id);
        this.widget.id = id;
      }
      if (!label.hasAttribute('for')) label.setAttribute('for', id);
      if (!this.widget.id) this.widget.id = id;
      return;
    }
    if (this.label) {
      this.widget.setAttribute('aria-label', this.label);
    } else if (this.hasAttribute('aria-label') && !this.widget.hasAttribute('aria-label')) {
      // an aria-label authored on the host does not name the inner widget - pass it on
      this.widget.setAttribute('aria-label', this.getAttribute('aria-label'));
    }
  }

  /**
   * Wires any statically-authored `<fx-hint>`/`<fx-alert>` light-DOM children into the widget's
   * aria-describedby, so validation/help text is announced as part of the field's description.
   * Dynamically-created alerts (from a `<fx-bind>`'s `alert`) are wired separately in
   * `AbstractControl.handleValid()`.
   */
  _associateDescriptions() {
    this.querySelectorAll(':scope > fx-hint, :scope > fx-alert').forEach(el => {
      el.id = el.id || `fx-${el.localName}-${Fore.createUUID()}`;
      this._addDescribedBy(el.id);
    });
  }

  /**
   * The widget is the actual control being used in the UI e.g. a native input control or any
   * other component that presents a control that can be interacted with.
   *
   * This function returns the widget by querying the children of this control for an element
   * with `class="widget"`. If that cannot be found it searches for an native `input` of any type.
   * If either cannot be found a `<input type="text">` is created.
   *
   * @returns {HTMLElement|*}
   */
  getWidget() {
    if (this.widget) return this.widget;
    let widget = this.querySelector(`.${WIDGETCLASS}`);
    if (!widget) {
      widget = this.querySelector('input');
      if (widget && !widget.classList.contains('widget')) {
        widget.classList.add('widget');
      }
    }
    if (!widget) {
      const input = document.createElement('input');
      input.classList.add(WIDGETCLASS);
      input.setAttribute('type', 'text');
      this.appendChild(input);
      return input;
    }
    return widget;
  }

  /**
   * updates the widget from the modelItem value. During refresh the a control
   * evaluates it's binding expression to determine the bound node. The bound node corresponds
   * to a modelItem which acts a the state object of a node. The modelItem determines the value
   * and the state of the node and set the `value` property of this class.
   *
   * @returns {Promise<void>}
   */
  async updateWidgetValue() {
    // this._getValueFromHtmlDom() = this.value;
    if (this.value) {
      // Fire and forget this: the value is set right away anyway
      this.setAttribute('has-value', '');
      Fore.dispatch(this, 'show-control');
    } else {
      this.removeAttribute('has-value');
    }

    let { widget } = this;
    if (!widget) {
      widget = this;
    }
    // ### value is bound to checkbox
    if (this.valueProp === 'checked') {
      if (this.value === 'true') {
        widget.checked = true;
      } else {
        widget.checked = false;
      }
      return;
    }

    // ### value is bound to radio
    if (this.widget.type === 'radio') {
      const matches = this.querySelector(`input[value=${this.value}]`);
      if (matches) {
        matches.checked = true;
      }
      return;
    }

    if (this.valueProp === 'selectedOptions') {
      const valueSet = new Set(this.value.split(' '));
      for (const option of [...this.widget.querySelectorAll('option')]) {
        if (valueSet.has(option.value)) {
          option.selected = true;
        } else {
          option.selected = false;
        }
      }
      return;
    }

    if (this.hasAttribute('as')) {
      const as = this.getAttribute('as');

      // ### when there's an `as="xml"` attribute serialize nodeset to prettified string
      if (as === 'xml') {
        const serializer = new XMLSerializer();
        const pretty = serializer.serializeToString(this.nodeset);
        if (widget[this.valueProp] === pretty) {
          return;
        }
        widget[this.valueProp] = pretty;
      }
      if (as === 'node' && this.nodeset !== widget.value) {
        // const oldVal = this.nodeset.innerHTML;
        const oldVal = this.nodeset;
        if (widget.value) {
          if (oldVal !== this.widget.value) {
            // console.log('changed');
            widget.value = this.nodeset.cloneNode(true);
            return;
          }
        }

        widget.value = this.nodeset.cloneNode(true);
        // todo: should be more like below but that can cause infinite loop when controll trigger update event due to calling a setter for property
        // widget[this.valueProp] = this.nodeset.cloneNode(true);
        // console.log('passed value to widget', widget.value);
      }

      return;
    }

    // ### when there's a src Fore is used as widget and will be loaded from external file
    if (this.src && !this.loaded && !this.loading && this.modelItem.relevant) {
      // ### evaluate initial data if necessary

      if (this.initial) {
        this.initialNode = evaluateXPathToFirstNode(this.initial, this.nodeset, this);
        // console.log('initialNodes', this.initialNode);
      }

      this.loading = true;
      // ### load the markup from src
      await this._loadForeFromSrc();
      this.loaded = true;
      this.loading = false;

      // ### replace default instance of embedded Fore with initial nodes
      // const innerInstance = this.querySelector('fx-instance');
      // console.log('innerInstance',innerInstance);
      return;
    }

    if (widget.value !== this.value) {
      widget.value = this.value;
    }
  }

  /**
   * loads an external Fore from an HTML file given by `src` attribute and embed it as child of this control.
   *
   * Will look for the `<fx-fore>` element within the returned HTML file and return that element.
   *
   * If that cannot be found an error is dispatched.
   *
   * todo: dispatch link error
   * @private
   */
  async _loadForeFromSrc() {
    console.info(
      `%cControl ref="${this.ref}" is loading ${this.src}`,
      'background:#64b5f6; color:white; padding:0.5rem; display:inline-block; white-space: nowrap; border-radius:0.3rem;width:100%;',
    );
    if (!isSameOrigin(this.src)) {
      // the loaded fx-fore is imported into the live DOM
      warnCrossOriginBlocked(this, this.src);
      Fore.dispatch(this, 'error', {
        message: `fx-control: refusing to load Fore from cross-origin url '${this.src}'. Please file an issue at https://github.com/Jinntec/Fore with your usecase.`,
      });
      return;
    }
    try {
      const response = await fetch(this.src, {
        method: 'GET',
        credentials: this.credentials,
        mode: 'cors',
        headers: {
          'Content-Type': 'text/html',
        },
      });

      if (!isSameOrigin(response.url || this.src)) {
        // a same-origin url may redirect to another origin
        warnCrossOriginBlocked(this, response.url);
        Fore.dispatch(this, 'error', {
          message: `fx-control: refusing Fore redirected to cross-origin url '${response.url}'. Please file an issue at https://github.com/Jinntec/Fore with your usecase.`,
        });
        return;
      }
      const responseContentType = response.headers.get('content-type').toLowerCase();
      // console.log('********** responseContentType *********', responseContentType);
      let data;
      if (responseContentType.startsWith('text/html')) {
        data = await response.text().then(result =>
          // console.log('xml ********', result);
          new DOMParser().parseFromString(result, 'text/html'),
        );
      } else {
        data = 'done';
      }
      // const theFore = fxEvaluateXPathToFirstNode('//fx-fore', data.firstElementChild);
      const theFore = data.querySelector('fx-fore');
      const imported = document.importNode(theFore, true);

      imported.classList.add('widget'); // is the new widget
      imported.addEventListener(
        'model-construct-done',
        e => {
          const defaultInst = imported.querySelector('fx-instance');
          if (this.initial) {
            const doc = new DOMParser().parseFromString('<data></data>', 'application/xml');
            // Note: Clone the input to prevent the inner fore from editing the outer node
            // Also update the `initialNode` to make sure we have an up-to-date version
            this.initialNode = evaluateXPathToFirstNode(this.initial, this.nodeset, this);

            doc.firstElementChild.appendChild(this.initialNode.cloneNode(true));
            defaultInst.instanceData = doc;
          }
          imported.model = imported.querySelector('fx-model');
          imported.model.updateModel();

          // Ensure initialRun is true for the first refresh
          imported.initialRun = true;
          imported.refresh(true);
        },
        { once: true },
      );

      const dummy = this.querySelector('input');
      /*
            todo: the mechanism to import constructed stylesheets as in fore-component is still missing here.
            There no way yet to specify CSS for a embedded fx-fore in shadowDOM.
             */
      if (this.hasAttribute('shadow')) {
        dummy.parentNode.removeChild(dummy);
        this.shadowRoot.appendChild(imported);
      } else if (!this.loaded) {
        dummy.replaceWith(imported);
      }

      // `this.widget` was cached as the placeholder `dummy` input on init(); that
      // node is now detached, so readonly/required handling would silently target
      // a removed element. Point it at the embedded fx-fore, which now acts as the widget.
      this.widget = imported;

      if (!theFore) {
        await Fore.dispatch(this, 'error', {
          message: `Fore element not found in '${this.src}'. Maybe wrapped within 'template' element?`,
        });
      }
      await Fore.dispatch(this, 'loaded', { fore: theFore });
    } catch (error) {
      // console.log('error', error);
      Fore.dispatch(this, 'error', {
        origin: this,
        message: `control couldn't be loaded from src '${this.src}'`,
        level: 'Error',
      });
    }
  }

  getTemplate() {
    return this.querySelector('template');
  }

  async refresh(force = false) {
    try {
      this._isRefreshing = true;
      // console.log('🔄 fx-control refresh', this);
      await super.refresh(force);
      // console.log('refresh template', this.template);
      // const {widget} = this;

      // ### if we find a ref on control we have a 'select' control of some kind
      const widget = this.getWidget();
      await this._loadDataSrc(widget);
      this._handleBoundWidget(widget, force);
      this._handleDataAttributeBinding();
    } finally {
      this._isRefreshing = false;
    }
    await Fore.refreshChildren(this, force);
  }

  /**
   * Finds (or lazily creates) the anonymous `<fx-instance type="html">` backing a
   * `data-src` lookup document for the given URL, deduped per-model by URL.
   *
   * The created instance has no `id`, so it stays invisible to the global
   * `$default`/`$<id>` variable mechanism. It is appended as the last child
   * of the model, so it is never mistaken for the first/default instance
   * (which assumes the model already declares its own default instance).
   *
   * @param {string} url
   * @param {string|null} type
   * @returns {import('../fx-instance.js').FxInstance}
   * @private
   */
  /**
   * Binds a variable for the control and everything in it (the `data-src` of its widget).
   */
  _setWidgetVariable(name, value) {
    [this, ...this.querySelectorAll('*')].forEach(element => {
      element.inScopeVariables?.set(name, value);
    });
  }

  _ensureDataSrcInstance(url, type) {
    const model = this.getModel();
    let instEl = Array.from(model.children).find(
      el => el.localName === 'fx-instance' && el.getAttribute('data-src') === url,
    );

    if (!instEl) {
      instEl = document.createElement('fx-instance');
      instEl.setAttribute('data-src', url);
      instEl.setAttribute('src', url);
      if (type) {
        instEl.setAttribute('type', type);
      }
      model.appendChild(instEl);
      instEl._loadPromise = instEl.init();
    }
    return instEl;
  }

  /**
   * The URL given by the widget's `data-src`, with `{...}` template expressions resolved, e.g.
   * `data-src="codes.{instance('i18n')?lang}.json"`.
   *
   * Fore evaluates attribute templates in its own pass, which runs AFTER the controls were refreshed, and
   * then overwrites the attribute's value with the result. Reading the attribute here would therefore
   * return the raw template on the first refresh and the previous result on later ones. So the template
   * is taken from the form's store of template expressions (the original value) and resolved here,
   * the same way fx-submission resolves its `url`.
   *
   * The URL is resolved on every refresh of the control (not tracked as a dependency of the data it uses),
   * so a change shows up with the next refresh of the control, e.g. the forced refresh after an instance
   * was replaced by a submission.
   *
   * @param {HTMLElement} widget
   * @returns {string|null} the URL, or null if there is none or it can't be resolved (yet) - nothing is requested then
   * @private
   */
  _resolveDataSrcUrl(widget) {
    const attr = widget?.getAttributeNode?.('data-src');
    if (!attr) return null;

    const stored = this.getOwnerForm()?.storedTemplateExpressionByNode?.get(attr);
    const template = typeof stored === 'string' ? stored : attr.value;
    if (!template) return null;
    if (!template.includes('{')) return template;

    let url = template;
    try {
      for (const match of template.match(/{[^}]*}/g) || []) {
        const part = this.evaluateAttributeTemplateExpression(match, this);
        // ### an empty result (e.g. an instance that is not there yet) must not end in a request for a made-up URL
        if (part === '') return null;
        url = url.replaceAll(match, part);
      }
    } catch (error) {
      // ### try again on the next refresh
      return null;
    }
    return url;
  }

  /**
   * Implements the `data-src` lookup-list shortcut: if the bound widget
   * declares `data-src="<url>"`, lazily loads that document via an anonymous
   * `<fx-instance type="html">` and binds its root element as a control-local XPath
   * variable (`$src` by default, or `$<data-id>`), available to this
   * control's own `ref` and template expressions.
   *
   * @param {HTMLElement} widget
   * @private
   */
  async _loadDataSrc(widget) {
    const url = this._resolveDataSrcUrl(widget);
    if (!url) return;

    const varName = widget.getAttribute('data-id') || 'src';

    // ### unchanged since the last refresh: nothing to do. A changed URL (e.g. a language switch in
    // `data-src="codes.{instance('i18n')?lang}.json"`) loads that document - or reuses the instance
    // already created for it - and refreshes the control.
    if (this._dataSrcUrl === url) return;
    this._dataSrcUrl = url;

    // ### bind to an empty sequence until loaded so `ref` evaluation doesn't
    // throw on the not-yet-bound variable; `_handleBoundWidget` bails out
    // gracefully on an empty nodeset. If the URL changes later the previous binding stays until the
    // new document is there, so the widget keeps its entries meanwhile.
    if (!this.inScopeVariables.has(varName)) {
      this._setWidgetVariable(
        varName,
        widget.getAttribute('data-type') === 'json' ? [] : typedValueFactory([], fontoDomFacade),
      );
    }

    const instEl = this._ensureDataSrcInstance(url, widget.getAttribute('data-type'));

    try {
      await (instEl._loadPromise ?? Promise.resolve());

      // ### derive the xpath default namespace for `$src`/`$<data-id>` once per
      // anonymous instance: an explicit `data-xpath-ns` override wins, otherwise
      // fall back to the namespace the loaded document declares on its root element.
      if (!instEl.hasAttribute('xpath-default-namespace')) {
        const override = widget.getAttribute('data-xpath-ns');
        const root = instEl.getDefaultContext();
        const ns = override || (root && root.namespaceURI);
        if (ns) {
          instEl.setAttribute('xpath-default-namespace', ns);
        }
      }

      // ### a JSON document is bound as the JSON node itself (lookups like `$src?*`), XML as typed node
      const context = instEl.getDefaultContext();
      this._setWidgetVariable(
        varName,
        instEl.type === 'json' ? context : typedValueFactory([context], fontoDomFacade),
      );
      // ### new data: a `static` widget (built once) has to be built again
      this.boundInitialized = false;
      this.refresh(true);
    } catch (error) {
      Fore.dispatch(this, 'error', {
        origin: this,
        message: `control couldn't load data-src '${url}'`,
        level: 'Error',
      });
    }
  }

  /**
   * handle non-Fore elements like 'select' and 'datalist' which have a 'data-ref' attribute
   * @private
   */
  _handleDataAttributeBinding() {
    const dataRefd = this.querySelector('[data-ref]');
    // Handle nested fx-controls
    if (dataRefd && dataRefd.closest('fx-control') === this) {
      this.boundList = dataRefd;
      const ref = dataRefd.getAttribute('data-ref');
      this._handleBoundWidget(dataRefd, true); // todo: revisit !!! observer
    }
  }

  /**
   * If the widget itself has a `ref` it binds to another nodeset to provide some
   * dynamic items to be created from a template usually. Examples are dynamic select option lists
   * or a set of checkboxes.
   *
   * @param widget the widget to handle
   * @private
   */
  _handleBoundWidget(widget, force = false) {
    // console.log('_handleBoundWidget', widget);
    if (this.boundInitialized && this.static) return;

    const ref = widget.hasAttribute('ref')
      ? widget.getAttribute('ref')
      : widget.getAttribute('data-ref');
    // if (widget && widget.hasAttribute('ref')) {
    if (widget && ref) {
      // ### eval nodeset for list control
      const inscope = getInScopeContext(this, ref);
      // const nodeset = evaluateXPathToNodes(ref, inscope, this);

      let touchedNodes = null;
      let domFacade = null;
      if (this._refNeedsDependencyTracking(ref)) {
        touchedNodes = new Set();
        domFacade = new DependencyNotifyingDomFacade(node => touchedNodes.add(node));
      }

      const nodeset = evaluateXPath(ref, inscope, this, {}, {}, domFacade);

      if (touchedNodes) {
        this._trackRefDependencies(touchedNodes, 'widget');
      }

      // ### bail out when nodeset is array and empty
      if (Array.isArray(nodeset) && nodeset.length === 0) return;

      // ### build the items
      const { template } = this;
      if (template) {
        // ### clear items
        // if (force === true || !this.boundInitialized) {
        if (force === true) {
          const { children } = widget;
          Array.from(children).forEach(child => {
            if (child.nodeName.toLowerCase() !== 'template') {
              child.parentNode.removeChild(child);
            }
          });
        } else {
          return;
        }

        // ### handle 'selection'  open and insert an empty option in that case
        if (
          this.widget.nodeName === 'SELECT' &&
          this.widget.hasAttribute('selection') &&
          this.widget.getAttribute('selection') === 'open'
        ) {
          const firstTemplateChild = this.template.firstElementChild;
          // todo: create the element which is used in the template  instead of 'option'
          const option = document.createElement('option');
          this.widget.insertBefore(option, firstTemplateChild);
        }

        if (nodeset.length !== 0) {
          // console.log('nodeset', nodeset);
          const fragment = document.createDocumentFragment();
          // console.time('offscreen');
          Array.from(nodeset).forEach(node => {
            // console.log('#### node', node);
            // ### initialize new entry
            const newEntry = this.createEntry();
            fragment.appendChild(newEntry);
            // ### set value
            this.updateEntry(newEntry, node);
          });
          this.template.parentNode.appendChild(fragment);
          // console.timeEnd('offscreen');
        } else {
          const newEntry = this.createEntry();
          this.template.parentNode.appendChild(newEntry);
          this.updateEntry(newEntry, nodeset);
        }
        this.boundInitialized = true;

        // Newly created entries may carry template expressions in attributes that
        // updateEntry() does not know about (e.g. a `name="{$qno}"` on a generated
        // radio input). Flag them for scanning on the next fx-fore refresh, the same
        // way fx-repeat does for newly rendered repeat items.
        this.getOwnerForm()?.scanForNewTemplateExpressionsNextRefresh(this);
      }

      if (this.valueProp === 'selectedOptions') {
        const valueSet = new Set(this.value.split(' '));
        const options = this.getWidget().querySelectorAll('option');
        for (const option of [...options]) {
          if (valueSet.has(option.value)) {
            option.selected = true;
          } else {
            option.selected = false;
          }
        }
      }
    }
  }

  updateEntry(newEntry, node) {
    // ### >>> todo: needs rework this code is heavily assuming a select control with 'value' attribute - not generic at all yet.

    const valueAttribute = newEntry.getAttribute('value');
    if (!valueAttribute) {
      // Fore.dispatch(this,'warn',{message:'no value attribute specified for template entry.'});
      return;
    }

    const valueExpr = valueAttribute;
    const evaluated = Fore.evaluateTemplateString(valueExpr, node, this);
    newEntry.setAttribute('value', evaluated);

    if (this.value === evaluated) {
      newEntry.setAttribute('selected', 'selected');
    }

    if (newEntry.hasAttribute('title')) {
      const titleExpr = newEntry.getAttribute('title');
      const evaluatedTitle = Fore.evaluateTemplateString(titleExpr, node, newEntry);
      newEntry.setAttribute('title', evaluatedTitle);
    }
    // ### set label
    const optionLabel = newEntry.textContent.trim();
    this.evalLabel(optionLabel, node, newEntry);
    //  ### <<< needs rework
  }

  /**
   *
   * @param {string} optionLabel
   * @param {Node} node
   * @param {HTMLElement} newEntry
   */
  evalLabel(optionLabel, node, newEntry) {
    const labelExpr = optionLabel.trim();
    if (!labelExpr) return;

    const label = Fore.evaluateTemplateString(labelExpr, node, this);
    newEntry.textContent = label;
  }

  createEntry() {
    return this.template.content.firstElementChild.cloneNode(true);
    // const content = this.template.content.firstElementChild.cloneNode(true);
    // return content;
    // const newEntry = document.importNode(content, true);
    // this.template.parentNode.appendChild(newEntry);
    // return newEntry;
  }

  // eslint-disable-next-line class-methods-use-this
  _getValueAttribute(element) {
    let result;
    Array.from(element.attributes).forEach(attribute => {
      const attrVal = attribute.value;
      if (attrVal.indexOf('{') !== -1) {
        // console.log('avt found ', attribute);
        result = attribute;
      }
    });
    return result;
  }
}
if (!customElements.get('fx-control')) {
  window.customElements.define('fx-control', FxControl);
}
