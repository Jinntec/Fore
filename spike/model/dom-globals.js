// Browser globals the XPath layer expects, backed by slimdom. What has to be listed here is a blocker.
import * as slimdom from 'slimdom';

globalThis.Node = slimdom.Node;
globalThis.XMLSerializer = slimdom.XMLSerializer;
globalThis.DOMParser = class {
  parseFromString(source) {
    return slimdom.parseXmlDocument(source);
  }
};
globalThis.window = { document: null };
globalThis.HTMLElement = class {};
export { slimdom };
