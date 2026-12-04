/**
 * Characterization of the model: instance data, model item states and the order of model events
 * after each operation. The snapshot pins today's behaviour while the model is separated from the
 * page (doc/model-changesets-plan.md). A difference here is a behaviour change.
 */
import { fixtureSync, oneEvent } from '@open-wc/testing';
import { expect } from 'vitest';

import '../index.js';

const EVENTS = [
  'model-construct',
  'model-construct-done',
  'rebuild-done',
  'recalculate-done',
  'value-changed',
  'refresh-done',
  'ready',
];

let log = [];
const record = e => log.push(e.type);
const settle = () => new Promise(resolve => setTimeout(resolve, 50));

function state(model) {
  return {
    data: new XMLSerializer().serializeToString(
      model.getDefaultInstance().instanceData.documentElement ??
        model.getDefaultInstance().instanceData,
    ),
    items: model.modelItems
      .map(mi =>
        [
          mi.path,
          JSON.stringify(mi.value),
          mi.relevant ? 'relevant' : 'nonrelevant',
          mi.readonly ? 'readonly' : '',
          mi.required ? 'required' : '',
          mi.constraint ? 'valid' : 'invalid',
        ]
          .filter(Boolean)
          .join(' '),
      )
      .sort(),
    events: log.splice(0),
  };
}

async function run(markup, steps) {
  log = [];
  EVENTS.forEach(type => document.addEventListener(type, record, true));
  try {
    const el = fixtureSync(markup);
    await oneEvent(el, 'ready');
    await settle();
    const model = el.querySelector('fx-model');
    const trace = [['init', state(model)]];
    for (const id of steps) {
      el.querySelector(`#${id}`).click();
      await settle();
      trace.push([id, state(model)]);
    }
    return trace;
  } finally {
    EVENTS.forEach(type => document.removeEventListener(type, record, true));
  }
}

const button = (id, actions) =>
  `<fx-trigger><button id="${id}">${id}</button>${actions}</fx-trigger>`;

describe('model baseline', () => {
  it('calculate, relevant, readonly, required and constraint', async () => {
    const trace = await run(
      `<fx-fore>
        <fx-model undo>
          <fx-instance type="html">
            <data><qty>2</qty><price>5</price><total></total><note>n</note><code></code></data>
          </fx-instance>
          <fx-bind ref="qty" constraint=". > 0" required="true()"></fx-bind>
          <fx-bind ref="total" calculate="../qty * ../price"></fx-bind>
          <fx-bind ref="note" relevant="../qty > 5" readonly="../qty > 8"></fx-bind>
          <fx-bind ref="code" required="../qty > 5"></fx-bind>
        </fx-model>
        <fx-control ref="qty"></fx-control>
        <fx-output ref="total"></fx-output>
        <fx-control ref="note"></fx-control>
        ${button('six', '<fx-setvalue ref="qty" value="6"></fx-setvalue>')}
        ${button('ten', '<fx-setvalue ref="qty" value="10"></fx-setvalue>')}
        ${button('zero', '<fx-setvalue ref="qty" value="0"></fx-setvalue>')}
        ${button('undo', '<fx-undo></fx-undo>')}
      </fx-fore>`,
      ['six', 'ten', 'zero', 'undo'],
    );
    expect(trace).toMatchSnapshot();
  });

  it('insert and delete in a repeat with calculations', async () => {
    const trace = await run(
      `<fx-fore>
        <fx-model undo>
          <fx-instance type="html">
            <data><item><n>1</n></item><item><n>2</n></item><sum></sum></data>
          </fx-instance>
          <fx-bind ref="item/n" required="true()" constraint=". >= 0"></fx-bind>
          <fx-bind ref="sum" calculate="sum(../item/n)"></fx-bind>
        </fx-model>
        <fx-repeat id="items" ref="item"><template><fx-control ref="n"></fx-control></template></fx-repeat>
        <fx-output ref="sum"></fx-output>
        ${button('add', '<fx-insert ref="item"></fx-insert>')}
        ${button('set', '<fx-setvalue ref="item[1]/n" value="7"></fx-setvalue>')}
        ${button('remove', '<fx-delete ref="item[1]"></fx-delete>')}
        ${button('undo', '<fx-undo></fx-undo>')}
        ${button('redo', '<fx-redo></fx-redo>')}
      </fx-fore>`,
      ['add', 'set', 'remove', 'undo', 'redo'],
    );
    expect(trace).toMatchSnapshot();
  });

  it('inherited states, a second instance and replace', async () => {
    const trace = await run(
      `<fx-fore>
        <fx-model undo>
          <fx-instance type="html">
            <data><on>yes</on><group><a>1</a><b></b></group></data>
          </fx-instance>
          <fx-instance id="other" type="html"><data><group><a>9</a><b>x</b></group></data></fx-instance>
          <fx-bind ref="group" relevant="../on = 'yes'" readonly="../on = 'lock'"></fx-bind>
          <fx-bind ref="group/b" calculate="concat(../a, '!')"></fx-bind>
        </fx-model>
        <fx-group ref="group"><fx-control ref="a"></fx-control><fx-output ref="b"></fx-output></fx-group>
        ${button('off', '<fx-setvalue ref="on" value="\'no\'"></fx-setvalue>')}
        ${button('lock', '<fx-setvalue ref="on" value="\'lock\'"></fx-setvalue>')}
        ${button('swap', '<fx-replace ref="group" with="instance(\'other\')/group"></fx-replace>')}
      </fx-fore>`,
      // `group` is locked at the first swap: it has no effect
      ['off', 'lock', 'swap', 'off', 'swap'],
    );
    expect(trace).toMatchSnapshot();
  });
});
