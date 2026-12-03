import ForeElementMixin from './ForeElementMixin.js';
import { Fore } from './fore.js';
import { FxModel } from './fx-model.js';

class FxConnection extends ForeElementMixin {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._url = '';
    this._socket = null;
    this._heartbeatInterval = FxConnection._defaultHeartbeatInterval;
    this._heartbeatTimer = null;
    this._messageFormat = FxConnection._defaultMessageFormat;
    this._form = null;
    this._modelReady = false;
    this._onModelReady = this._onModelReady.bind(this);
    this._onOpen = this._onOpen.bind(this);
    this._onMessage = this._onMessage.bind(this);
    this._onClose = this._onClose.bind(this);
  }

  _render() {
    const style = `
            :host {
                display: none;
            }
        `;

    const html = `
            <slot></slot>
${
  this._messageFormat === 'xml'
    ? '<fx-replace id="replace" ref="."></fx-replace>'
    : '<fx-setvalue id="setvalue" ref="."></fx-setvalue>'
}
        `;
    this.shadowRoot.innerHTML = `
            <style>
                ${style}
            </style>
            ${html}
        `;
  }

  static get observedAttributes() {
    return ['url', 'heartbeat', 'message-format', 'messageformat'];
  }

  connectedCallback() {
    if (this.hasAttribute('url')) {
      this._url = this.getAttribute('url');
    }
    if (this.hasAttribute('heartbeat')) {
      this._heartbeatInterval = parseInt(this.getAttribute('heartbeat'));
    }
    if (this.hasAttribute('message-format')) {
      this._messageFormat = this.getAttribute('message-format');
    }

    this._render();

    this._form = this.getOwnerForm();
    this._form.addEventListener('model-construct-done', this._onModelReady);
    // the event won't come again if this element is added to (or moved within) a running form
    if (this._form.querySelector('fx-model')?.modelConstructed) {
      this._start();
    }
  }

  disconnectedCallback() {
    this._form?.removeEventListener('model-construct-done', this._onModelReady);
    this._form = null;
    this._modelReady = false;
    this._disconnect();
  }

  _onModelReady(event) {
    // the event of a nested fx-fore bubbles up to here as well
    if (event.detail.model !== this._form.querySelector('fx-model')) return;
    this._start();
  }

  _start() {
    this._modelReady = true;
    this._connect();
    this.evalInContext();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    switch (name) {
      case 'url':
        this._url = newValue;
        // before the model is ready, or while detached, _start() will connect later
        if (this._modelReady) this._connect();
        break;
      case 'heartbeat':
        this._heartbeatInterval = parseInt(newValue);
        this._setupHeartbeat();
        break;
      case 'messageformat':
      case 'message-format':
        this._messageFormat = newValue;
        break;
      default:
        // Do nothing for other attributes
        break;
    }
  }

  send(data) {
    // If data is provided directly, use it; otherwise evaluate from context
    if (data === undefined) {
      this.evalInContext();
      data = this.nodeset;
    }

    if (this._socket && this._socket.readyState === WebSocket.OPEN) {
      let message;
      switch (this._messageFormat) {
        case 'json':
          if (typeof data === 'string') {
            message = data; // Assume it's already JSON string
          } else {
            message = JSON.stringify(data);
          }
          break;
        case 'xml':
          if (typeof data === 'string') {
            message = data;
          } else {
            message = new XMLSerializer().serializeToString(data);
          }
          break;
        case 'text':
          if (typeof data === 'string') {
            message = data;
          } else {
            message = data.textContent;
          }
          break;
        default:
          throw new Error(`Unsupported message format: ${this._messageFormat}`);
      }
      this._sendMessage(message);
    } else {
      throw new Error('WebSocket is not connected');
    }
  }

  _connect() {
    this._disconnect();
    if (this._url) {
      this._socket = new WebSocket(this._url);
      this._socket.addEventListener('open', this._onOpen);
      this._socket.addEventListener('message', this._onMessage);
      this._socket.addEventListener('close', this._onClose);
      this._setupHeartbeat();
    }
  }

  _disconnect() {
    if (this._socket) {
      // the 'close' listener stays, so that closing this socket is still announced
      this._socket.removeEventListener('open', this._onOpen);
      this._socket.removeEventListener('message', this._onMessage);
      this._socket.close();
      this._socket = null;
    }
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
  }

  _onOpen(event) {
    this.dispatchEvent(new CustomEvent('open', { detail: event }));
  }

  _onMessage(event) {
    let message;
    switch (this._messageFormat) {
      case 'json':
        message = JSON.parse(event.data);
        break;
      case 'xml':
        const parser = new DOMParser();
        message = parser.parseFromString(event.data, 'application/xml');
        this.getModelItem().value = message;
        FxModel.dataChanged = true;
        this.getModel().changed.push(this.modelItem);
        this.getModel().updateModel();
        this.getOwnerForm().refresh(true);
        break;
      case 'text':
        message = event.data;
        break;
      default:
        throw new Error(`Unsupported message format: ${this._messageFormat}`);
    }
    console.log('dispatching channel-message', message);

    Fore.dispatch(this, 'channel-message', { message });
  }

  _onClose(event) {
    this.dispatchEvent(new CustomEvent('close', { detail: event }));
  }

  _setupHeartbeat() {
    if (this._heartbeatTimer) {
      clearInterval(this._heartbeatTimer);
      this._heartbeatTimer = null;
    }
    // without a socket there is nothing to keep alive; _connect() starts the timer
    if (this._socket && this._heartbeatInterval > 0) {
      this._heartbeatTimer = setInterval(() => {
        this._sendMessage('');
      }, this._heartbeatInterval);
    }
  }

  _sendMessage(message) {
    if (this._socket && this._socket.readyState === WebSocket.OPEN) {
      this._socket.send(message);
    }
  }

  static get _defaultHeartbeatInterval() {
    return 0;
  }

  static get _defaultMessageFormat() {
    return 'json';
  }

  get url() {
    return this._url;
  }

  set url(value) {
    this.setAttribute('url', value);
  }

  get heartbeat() {
    return this._heartbeatInterval;
  }

  set heartbeat(value) {
    this.setAttribute('heartbeat', value);
  }

  get messageformat() {
    return this._messageFormat;
  }

  set messageformat(value) {
    this.setAttribute('messageformat', value);
  }
}

if (!customElements.get('fx-connection')) {
  customElements.define('fx-connection', FxConnection);
}
