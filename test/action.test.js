import '../index.js';
import { html, fixtureSync, expect, oneEvent, elementUpdated } from '@open-wc/testing';

import '../src/fx-instance.js';
import '../src/ui/fx-container.js';
import '../src/fx-bind.js';

describe('action Tests', () => {
  it('setvalue action of control works and triggers update', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <value>A</value>
            </data>
          </fx-instance>
        </fx-model>

        <fx-control ref="value"></fx-control>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');

    const control = el.querySelector('fx-control');
    expect(control.value).to.equal('A');
    expect(control.getModelItem().value).to.equal('A');

    control.value = 'B';
    expect(control.value).to.equal('B');
    control.setValue('B'); // mutate model by triggering modelItem change

    expect(control.value).to.equal('B');
    expect(control.getModelItem().value).to.equal('B');
  });

  it('triggers action, executes and updates', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <value>A</value>
            </data>
          </fx-instance>
        </fx-model>

        <fx-control ref="value"></fx-control>
        <fx-trigger>
          <button></button>
          <fx-setvalue ref="value">B</fx-setvalue>
        </fx-trigger>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');

    const control = el.querySelector('fx-control');
    expect(control.value).to.equal('A');
    expect(control.getModelItem().value).to.equal('A');

    const trigger = el.querySelector('fx-trigger');
    await trigger.performActions();

    expect(control.value).to.equal('B');
    expect(control.getModelItem().value).to.equal('B');
  });

  it('triggers action, evaluates variables, executes and updates', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <value>A</value>
            </data>
          </fx-instance>
        </fx-model>

        <fx-control ref="value"></fx-control>
        <fx-trigger>
          <button></button>
          <fx-var name="my-variable" value="'My variable value'"></fx-var>
          <fx-setvalue ref="value" value="$my-variable"></fx-setvalue>
        </fx-trigger>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');

    const control = el.querySelector('fx-control');
    expect(control.value).to.equal('A');
    expect(control.getModelItem().value).to.equal('A');

    const trigger = el.querySelector('fx-trigger');
    await trigger.performActions();

    expect(control.value).to.equal('My variable value');
    expect(control.getModelItem().value).to.equal('My variable value');
  });

  it('falsy condition prevents performing the action', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <value>A</value>
              <confirmation>false</confirmation>
            </data>
          </fx-instance>
        </fx-model>

        <fx-control ref="value"></fx-control>
        <fx-trigger>
          <button></button>
          <fx-setvalue if="../confirmation='true'" ref="value">8</fx-setvalue>
        </fx-trigger>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');

    const control = el.querySelector('fx-control');
    expect(control.value).to.equal('A');
    expect(control.getModelItem().value).to.equal('A');

    const trigger = el.querySelector('fx-trigger');
    await trigger.performActions();

    expect(control.value).to.equal('A');
    expect(control.getModelItem().value).to.equal('A');
  });

  it('truthy condition performs the action', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <value>A</value>
              <confirmation>true</confirmation>
            </data>
          </fx-instance>
        </fx-model>

        <fx-control ref="value"></fx-control>
        <fx-trigger>
          <button></button>
          <fx-setvalue if="../confirmation='true'" ref="value">B</fx-setvalue>
        </fx-trigger>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');
    // await elementUpdated(el);

    const trigger = el.querySelector('fx-trigger');

    // const setval = el.querySelector('fx-trigger');
    trigger.addEventListener('action-performed', () => {
      console.log('action is received ################');
      const control = el.querySelector('fx-control');
      expect(control.value).to.equal('B');
      expect(control.getModelItem().value).to.equal('B');
    });

    const control = el.querySelector('fx-control');
    expect(control.value).to.equal('A');
    expect(control.getModelItem().value).to.equal('A');

    await trigger.performActions();

    // await oneEvent (setval,'action-performed');
    console.log('now its done');
  });

  it('truthy condition performs the action, with variables', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <value>A</value>
              <confirmation>true</confirmation>
            </data>
          </fx-instance>
        </fx-model>

        <fx-control ref="value"></fx-control>
        <fx-trigger>
          <button></button>
          <fx-var name="confirmed" value="confirmation='true'"></fx-var>"
          <fx-setvalue if="$confirmed" ref="value">B</fx-setvalue>
        </fx-trigger>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');

    const control = el.querySelector('fx-control');
    expect(control.value).to.equal('A');
    expect(control.getModelItem().value).to.equal('A');

    const trigger = el.querySelector('fx-trigger');
    await trigger.performActions();

    const setval = el.querySelector('fx-setvalue');
    await (setval, 'action-performed');

    expect(control.value).to.equal('B');
    expect(control.getModelItem().value).to.equal('B');
  });

  it('truthy condition performs the action, with using the default inscopecontext', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <value n="1">A</value>
              <value n="2">B</value>
            </data>
          </fx-instance>
        </fx-model>

        <fx-repeat ref="value">
          <template>
            <div>
              <fx-control ref="."></fx-control>
              <fx-trigger>
                <button></button>
                <fx-action if=".='A'">
                  <fx-setvalue ref=".">X</fx-setvalue>
                </fx-action>
              </fx-trigger>
            </div>
          </template>
        </fx-repeat>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');

    const [firstDiv, secondDiv] = el.querySelectorAll('div');
    const firstControl = firstDiv.querySelector('fx-control');
    expect(firstControl.value).to.equal('A', 'Before change nothing should happen in the control');
    expect(firstControl.getModelItem().value).to.equal(
      'A',
      'Before change nothing should happen in the model',
    );

    const firstTrigger = firstDiv.querySelector('fx-trigger');
    await firstTrigger.performActions();

    expect(firstControl.value).to.equal('X');
    expect(firstControl.getModelItem().value).to.equal('X');

    const secondControl = secondDiv.querySelector('fx-control');
    expect(secondControl.value).to.equal('B');
    expect(secondControl.getModelItem().value).to.equal('B');

    const secondTrigger = secondDiv.querySelector('fx-trigger');
    await secondTrigger.performActions();

    expect(secondControl.value).to.equal('B', 'As the "if" did not match, nothing should happen');
    expect(secondControl.getModelItem().value).to.equal(
      'B',
      'As the "if" did not match, nothing should happen',
    );
  });

  it('fx-action executes its children', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <value>A</value>
              <confirmation>false</confirmation>
            </data>
          </fx-instance>
        </fx-model>

        <fx-control id="c1" ref="value"></fx-control>
        <fx-control id="c2" ref="confirmation"></fx-control>
        <fx-trigger>
          <button></button>
          <fx-action>
            <fx-setvalue ref="value">B</fx-setvalue>
            <fx-setvalue ref="confirmation">true</fx-setvalue>
          </fx-action>
        </fx-trigger>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');

    const control1 = el.querySelector('#c1');
    expect(control1.value).to.equal('A');
    expect(control1.getModelItem().value).to.equal('A');

    const control2 = el.querySelector('#c2');
    expect(control2.value).to.equal('false');
    expect(control2.getModelItem().value).to.equal('false');

    const trigger = el.querySelector('fx-trigger');
    await trigger.performActions();

    expect(control1.value).to.equal('B');
    expect(control1.getModelItem().value).to.equal('B');

    expect(control2.value).to.equal('true');
    expect(control2.getModelItem().value).to.equal('true');
  });

  it('fx-action only evaluates variables once', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model id="model1">
          <fx-instance type="html">
            <data>
              <value>A</value>
              <previous-value>NIL</previous-value>
            </data>
          </fx-instance>
        </fx-model>

        <fx-control id="c1" ref="value"></fx-control>
        <fx-control id="c2" ref="previous-value"></fx-control>
        <fx-trigger>
          <button></button>
          <fx-action>
            <fx-var name="initial-value" value="xs:string(value)"></fx-var>
            <fx-setvalue ref="value">B</fx-setvalue>
            <fx-setvalue ref="previous-value" value="$initial-value"></fx-setvalue>
          </fx-action>
        </fx-trigger>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');

    const control1 = el.querySelector('#c1');
    expect(control1.value).to.equal('A');
    expect(control1.getModelItem().value).to.equal('A');

    const control2 = el.querySelector('#c2');
    expect(control2.value).to.equal('NIL');
    expect(control2.getModelItem().value).to.equal('NIL');

    const trigger = el.querySelector('fx-trigger');
    await trigger.performActions();

    expect(control1.value).to.equal('B');
    expect(control1.getModelItem().value).to.equal('B');

    expect(control2.value).to.equal('A');
    expect(control2.getModelItem().value).to.equal('A');
  });

  it('executes while condition is true', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data>
              <counter>0</counter>
            </data>
          </fx-instance>
        </fx-model>
        <fx-trigger>
          <button>Count to 10</button>
          <fx-setvalue id="setval" ref="counter" value=".+1" while=". lt 10"></fx-setvalue>
        </fx-trigger>
        <fx-output ref="counter"></fx-output>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');
    const trigger = el.querySelector('fx-trigger');
    await trigger.performActions();

    const control1 = el.querySelector('fx-output');
    expect(control1.value).to.equal('10');
  });

  it('executes while condition is true, with using variables', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data>
              <counter>0</counter>
            </data>
          </fx-instance>
        </fx-model>
        <fx-trigger>
          <button>Count to 10</button>
          <fx-var name="steps" value="1"></fx-var>
          <fx-var name="max" value="10"></fx-var>
          <fx-var name="initial" value="xs:integer(counter)"></fx-var>
          <fx-setvalue
            id="setval"
            ref="counter"
            value=". + $steps"
            while=". lt $initial + $max"
          ></fx-setvalue>
        </fx-trigger>
        <fx-output ref="counter"></fx-output>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');
    const trigger = el.querySelector('fx-trigger');
    await trigger.performActions();

    const control1 = el.querySelector('fx-output');
    expect(control1.value).to.equal('10');
  });

  it('executes while condition is true, using inscopecontext', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data>
              <counter max="10">0</counter>
              <counter max="15">5</counter>
            </data>
          </fx-instance>
        </fx-model>
        <fx-repeat ref="counter">
          <template>
            <div>
              <fx-trigger>
                <button>Count to {@max}</button>
                <fx-action while="number(.) lt number(@max)">
                  <fx-setvalue id="setval" ref="." value=".+1"></fx-setvalue>
                </fx-action>
              </fx-trigger>
              <fx-output ref="."></fx-output>
            </div>
          </template>
        </fx-repeat>
      </fx-fore>
    `);

    await oneEvent(el, 'refresh-done');
    const [firstDiv, secondDiv] = el.querySelectorAll('div');
    const firstTrigger = firstDiv.querySelector('fx-trigger');
    await firstTrigger.performActions();

    const firstControl = firstDiv.querySelector('fx-output');
    expect(firstControl.value).to.equal('10');

    /*
    const secondTrigger = secondDiv.querySelector('fx-trigger');
   await secondTrigger.performActions();

    const secondSetval = secondDiv.querySelector('#setval');

    for (let i = 0; i < 10; ++i) {
      await oneEvent(secondSetval, 'action-performed');
    }

    const secondControl = secondDiv.querySelector('fx-output');
    expect(secondControl.value).to.equal('15');
*/
  });
  it('executes while condition is true, using inscopecontext - part 2', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data>
              <counter max="10">0</counter>
              <counter max="15">5</counter>
            </data>
          </fx-instance>
        </fx-model>
        <fx-repeat ref="counter">
          <template>
            <div>
              <fx-trigger>
                <button>Count to {@max}</button>
                <fx-action while="number(.) lt number(@max)">
                  <fx-setvalue id="setval" ref="." value=".+1"></fx-setvalue>
                </fx-action>
              </fx-trigger>
              <fx-output ref="."></fx-output>
            </div>
          </template>
        </fx-repeat>
      </fx-fore>
    `);

    // waiting for Fore to dispatch refresh-done for the first time
    await oneEvent(el, 'refresh-done');
    const [firstDiv, secondDiv] = el.querySelectorAll('div');

    const secondTrigger = secondDiv.querySelector('fx-trigger');
    await secondTrigger.performActions();

    const secondControl = secondDiv.querySelector('fx-output');
    expect(secondControl.value).to.equal('15');
  });

  it('resets data to initial state', async () => {
    const el = await fixtureSync(html`
      <fx-fore>
        <fx-model>
          <!-- inline xml instance -->
          <fx-instance type="html">
            <data>
              <value></value>
            </data>
          </fx-instance>
          <fx-instance id="json" type="json">{"value":""}</fx-instance>
        </fx-model>

        <section>
          <fx-trigger id="change">
            <button>Change default instance</button>
            <fx-setvalue ref="value">Changed value</fx-setvalue>
          </fx-trigger>

          <fx-output ref="value">
            <label slot="label">Default instance value</label>
          </fx-output>

          <fx-trigger id="reset">
            <button>Reset</button>
            <fx-reset instance="default"></fx-reset>
          </fx-trigger>
        </section>
      </fx-fore>
    `);

    await oneEvent(el, 'ready');
    const output = el.querySelector('fx-output');
    expect(output.value).to.equal('');

    const btn1 = el.querySelector('#change button');
    btn1.click();
    await oneEvent(el, 'refresh-done');
    expect(output.value).to.equal('Changed value');

    const btn2 = el.querySelector('#reset button');
    btn2.click();
    await oneEvent(el, 'refresh-done');

    expect(output.value).to.equal('');
  });
});
