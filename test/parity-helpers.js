// What a page and the model without a page do with the same action has to be the same: data and
// error messages. These run an action both ways, see insert-parity.test.js.
import { oneEvent } from '@open-wc/testing';
import '../index.js';
import { createModel } from '../src/model/create-model.js';

export const XML =
  '<data><item x="1">a</item><item x="2">b</item><item x="3">c</item><group><entry>x</entry></group></data>';
export const JSON_DATA = { rows: [{ n: 1 }, { n: 2 }, { n: 3 }], other: 'x' };

export const describeXml = root =>
  Array.from(root.children)
    .map(child => {
      const attrs = Array.from(child.attributes)
        .map(a => `${a.name}=${a.value}`)
        .join(',');
      const inner = child.children.length ? `(${describeXml(child)})` : `:${child.textContent}`;
      return `${child.localName}${attrs ? `[${attrs}]` : ''}${inner}`;
    })
    .join(' ');

export const readXml = instance => describeXml(instance.getInstanceData().documentElement);
export const readJson = instance => JSON.stringify(instance.getInstanceData());

/** the attributes of an action as an object: `ref="a" keep-values origin='{"b": 1}'` */
export function attributesOf(attrs) {
  return Object.fromEntries(
    [...attrs.matchAll(/([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'))?/g)].map(m => [
      m[1],
      m[2] ?? m[3] ?? '',
    ]),
  );
}

/**
 * Runs the markup of an action on a page, as a trigger does.
 *
 * @param {{instance: string, binds?: string, action: string}} page
 * @param {(instance: *) => *} read how to read the data afterwards
 * @returns {Promise<{data: *, errors: string[]}>} the messages of the `error` events
 */
export async function onPage({ instance, binds = '', action }, read) {
  const host = document.createElement('div');
  host.innerHTML =
    `<fx-fore><fx-model>${instance}${binds}</fx-model>` +
    `<fx-trigger id="t"><button>x</button>${action}</fx-trigger></fx-fore>`;
  const fore = host.querySelector('fx-fore');
  const errors = [];
  // the form stops `error` events at itself, so listen before it does
  host.addEventListener(
    'error',
    event => errors.push(String(event.detail?.message ?? event.detail)),
    true,
  );
  const ready = oneEvent(fore, 'ready');
  document.body.appendChild(host);
  await ready;
  try {
    await fore.querySelector('#t').performActions();
  } catch (error) {
    errors.push(error.message);
  }
  const data = read(fore.querySelector('fx-instance'));
  host.remove();
  return { data, errors };
}

/**
 * Runs the definition of an action on a model without a page.
 *
 * @param {{definition: object, action: object}} model
 */
export function inModel({ definition, action }, read) {
  const model = createModel(definition, {});
  const changes = model.run([action]);
  return { data: read(model.getInstance('default')), errors: changes.errors.map(e => e.message) };
}

export const xmlInstance = () => `<fx-instance type="html">${XML}</fx-instance>`;
export const xmlDefinition = (binds = []) => ({
  instances: { default: { xml: new DOMParser().parseFromString(XML, 'application/xml') } },
  binds,
});
export const jsonInstance = () =>
  `<fx-instance type="json">${JSON.stringify(JSON_DATA)}</fx-instance>`;
export const jsonDefinition = (binds = []) => ({
  instances: { default: { json: structuredClone(JSON_DATA), type: 'json' } },
  binds,
});
