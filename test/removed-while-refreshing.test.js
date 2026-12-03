import { expect, oneEvent } from '@open-wc/testing';

import '../index.js';

// A single page application removes a form whenever it likes, also in the middle of a refresh. The
// work still pending must not run over the detached elements.
const forms = {
  'a virtual repeat': `
    <fx-fore>
      <fx-model><fx-instance type="html"><data>
        <t>1</t><t>2</t><t>3</t><t>4</t><t>5</t><t>6</t><t>7</t><t>8</t>
      </data></fx-instance></fx-model>
      <div style="height:60px;overflow:auto">
        <fx-repeat ref="t" size="3" virtual>
          <template><div style="height:30px"><fx-output ref="."></fx-output></div></template>
        </fx-repeat>
      </div>
    </fx-fore>`,
  'repeated attributes': `
    <fx-fore>
      <fx-model><fx-instance type="html"><data><t>1</t><t>2</t><t>3</t></data></fx-instance></fx-model>
      <table>
        <tbody is="fx-repeat-attributes">
          <fx-repeat-attributes ref="t"></fx-repeat-attributes>
        </tbody>
      </table>
      <div data-ref="t">
        <template><p><fx-output ref="."></fx-output><fx-output ref="."></fx-output></p></template>
      </div>
      <fx-repeat ref="t"><template><fx-output ref="."></fx-output><fx-output ref="."></fx-output></template></fx-repeat>
    </fx-fore>`,
  'a repeat over a second instance': `
    <fx-fore>
      <fx-model>
        <fx-instance type="json">{"ui": {"query": "a"}}</fx-instance>
        <fx-instance id="todos" type="html"><data><todo>a</todo><todo>b</todo></data></fx-instance>
      </fx-model>
      <fx-group>
        <fx-repeat ref="instance('todos')/todo">
          <template><fx-output ref="."></fx-output><fx-control ref="."></fx-control></template>
        </fx-repeat>
      </fx-group>
    </fx-fore>`,
};

const pause = () => new Promise(resolve => setTimeout(resolve, 20));

/** Lets `ticks` microtasks pass, to remove the form at different points of the pending work. */
async function microtasks(ticks) {
  for (let i = 0; i < ticks; i += 1) await null;
}

describe('a form removed while it is working', () => {
  let errors;
  const record = event => {
    errors.push(event.reason?.message ?? event.message);
    event.preventDefault();
  };

  beforeEach(() => {
    errors = [];
    window.addEventListener('unhandledrejection', record);
  });
  afterEach(() => window.removeEventListener('unhandledrejection', record));

  const create = markup => {
    const holder = document.createElement('div');
    holder.innerHTML = markup;
    document.body.appendChild(holder);
    return holder;
  };

  Object.entries(forms).forEach(([name, markup]) => {
    it(`raises no errors during a refresh: ${name}`, async () => {
      for (let ticks = 0; ticks < 40; ticks += 1) {
        const holder = create(markup);
        const fore = holder.querySelector('fx-fore');
        await oneEvent(fore, 'ready');
        const refreshing = fore.refresh(true);
        await microtasks(ticks);
        holder.remove();
        await refreshing;
      }
      await pause();
      expect([...new Set(errors)].join(" | ")).to.equal("");
    });

    it(`raises no errors while it is starting: ${name}`, async () => {
      for (let ticks = 0; ticks < 40; ticks += 1) {
        const holder = create(markup);
        await oneEvent(holder.querySelector('fx-fore'), 'model-construct-done');
        await microtasks(ticks);
        holder.remove();
      }
      await pause();
      expect([...new Set(errors)].join(" | ")).to.equal("");
    });
  });
});
