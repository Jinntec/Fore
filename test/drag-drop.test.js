/* eslint-disable no-unused-expressions */
import { html, fixtureSync, expect, oneEvent, waitUntil } from '@open-wc/testing';

import '../index.js';

/** a drag gesture, fired as the browser would */
function dragger() {
  const dataTransfer = new DataTransfer();
  const fire = (target, type, init = {}) => {
    const event = new DragEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      dataTransfer,
      ...init,
    });
    target.dispatchEvent(event);
    return event;
  };
  return {
    start: source => fire(source, 'dragstart'),
    /** `where` is 'before' or 'after': the half of the target the pointer is over */
    over: (target, where = 'before') => {
      const rect = target.getBoundingClientRect();
      return fire(target, 'dragover', { clientY: where === 'after' ? rect.bottom : rect.top });
    },
    leave: target => fire(target, 'dragleave'),
    drop: target => fire(target, 'drop'),
    end: source => fire(source, 'dragend'),
  };
}

describe('drag and drop between repeat items', () => {
  let el;
  let drag;

  beforeEach(async () => {
    el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data>
              <item>a</item>
              <item>b</item>
              <item>c</item>
              <other>z</other>
            </data>
          </fx-instance>
        </fx-model>
        <fx-repeat id="items" ref="item">
          <template draggable="true">
            <div style="height: 20px">{.}</div>
          </template>
        </fx-repeat>
        <fx-repeat id="others" ref="other">
          <template draggable="true">
            <div style="height: 20px">{.}</div>
          </template>
        </fx-repeat>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
    drag = dragger();
  });

  const rows = (id = 'items') => Array.from(el.querySelectorAll(`#${id} > fx-repeatitem`));
  const data = () =>
    Array.from(el.getModel().getDefaultContext().querySelectorAll('item'), n => n.textContent);

  it('marks the dragged item until the drag ends', () => {
    const [a] = rows();
    drag.start(a);
    expect(a.classList.contains('dragging')).to.be.true;
    expect(el.draggedItem).to.equal(a);
    drag.end(a);
    expect(a.classList.contains('dragging')).to.be.false;
  });

  ['before', 'after'].forEach(where => {
    it(`shows the drop line ${where} the item under the pointer and removes it on leave`, () => {
      const [a, , c] = rows();
      drag.start(a);
      const event = drag.over(c, where);
      expect(event.defaultPrevented).to.be.true;
      expect(c.classList.contains('drag-over')).to.be.true;
      expect(c.classList.contains(`drop-${where}`)).to.be.true;
      drag.leave(c);
      expect(c.className).to.not.match(/drag-over|drop-/);
    });
  });

  [
    ['a', 2, 'after', ['b', 'c', 'a']],
    ['c', 0, 'before', ['c', 'a', 'b']],
    ['a', 2, 'before', ['b', 'a', 'c']],
  ].forEach(([source, target, where, expected]) => {
    it(`moves ${source} ${where} item ${target + 1} in the data`, async () => {
      const dragged = rows()[data().indexOf(source)];
      const onto = rows()[target];
      drag.start(dragged);
      drag.over(onto, where);
      drag.drop(onto);
      drag.end(dragged);
      expect(data()).to.deep.equal(expected);
      await waitUntil(
        () =>
          rows()
            .map(r => r.textContent.trim())
            .join() === expected.join(),
      );
    });
  });

  it('appends an item dropped on the repeat itself', () => {
    const [a] = rows();
    drag.start(a);
    drag.drop(el.querySelector('#items'));
    expect(data()).to.deep.equal(['b', 'c', 'a']);
  });

  it('does not move items into a different repeat', () => {
    const [a] = rows();
    const [z] = rows('others');
    drag.start(a);
    const event = drag.over(z);
    expect(event.defaultPrevented).to.be.false;
    expect(z.classList.contains('drag-over')).to.be.false;
    drag.drop(z);
    expect(data()).to.deep.equal(['a', 'b', 'c']);
  });

  it('ignores a drag over the dragged item itself', () => {
    const [a] = rows();
    drag.start(a);
    drag.over(a);
    expect(a.classList.contains('drag-over')).to.be.false;
  });

  it('flags a target that does not accept the dragged element', () => {
    const [a, b] = rows();
    b.setAttribute('accept', '.something-else');
    drag.start(a);
    drag.over(b);
    expect(b.classList.contains('no-drop')).to.be.true;
    drag.leave(b);
    expect(b.classList.contains('no-drop')).to.be.false;
  });

  it('ignores drag over when nothing is being dragged', () => {
    const [, b] = rows();
    expect(drag.over(b).defaultPrevented).to.be.false;
  });

  it('drags a detached clone and leaves the original in place when copying', () => {
    const [a] = rows();
    a.setAttribute('drop-action', 'copy');
    drag.start(a);
    expect(el.draggedItem).to.not.equal(a);
    expect(el.draggedItem.getAttribute('drop-action')).to.equal('move');
    drag.end(a);
    expect(rows()[0]).to.equal(a);
  });
});

describe('fx-droptarget', () => {
  let el;
  let drag;

  beforeEach(async () => {
    el = fixtureSync(html`
      <fx-fore>
        <fx-model>
          <fx-instance type="html">
            <data></data>
          </fx-instance>
        </fx-model>
        <div id="list">
          <fx-droptarget id="one" accept="fx-droptarget" draggable="true">1</fx-droptarget>
          <fx-droptarget id="two" accept="fx-droptarget" draggable="true">2</fx-droptarget>
          <fx-droptarget id="three" accept="fx-droptarget" draggable="true">3</fx-droptarget>
        </div>
        <fx-droptarget id="bin" accept=".chip"></fx-droptarget>
        <fx-droptarget id="slot" accept="fx-droptarget" drop-position="replace">old</fx-droptarget>
        <span class="chip" draggable="true">chip</span>
        <span class="plain" draggable="true">plain</span>
      </fx-fore>
    `);
    await oneEvent(el, 'ready');
    drag = dragger();
  });

  const q = s => el.querySelector(s);
  const order = () => Array.from(q('#list').children, c => c.id);
  function move(source, target) {
    drag.start(source);
    drag.drop(target);
    drag.end(source);
  }

  it('takes over an accepted element', () => {
    move(q('.chip'), q('#bin'));
    expect(q('.chip').parentNode.id).to.equal('bin');
  });

  it('refuses other elements', () => {
    move(q('.plain'), q('#bin'));
    expect(q('.plain').parentNode.localName).to.equal('fx-fore');
  });

  it('keeps the original when the drag copies', () => {
    q('.chip').setAttribute('drop-action', 'copy');
    move(q('.chip'), q('#bin'));
    expect(el.querySelectorAll('.chip')).to.have.length(2);
  });

  it('inserts a dragged target before the one it is dropped on', () => {
    move(q('#two'), q('#one'));
    expect(order()).to.deep.equal(['two', 'one', 'three']);
  });

  it('inserts after the target if it already is right before it', () => {
    move(q('#one'), q('#two'));
    expect(order()).to.deep.equal(['two', 'one', 'three']);
  });

  it('appends when dropped on the last target', () => {
    move(q('#one'), q('#three'));
    expect(order()).to.deep.equal(['two', 'three', 'one']);
  });

  it('replaces the content of a target with a drop-position', () => {
    move(q('#one'), q('#slot'));
    expect(q('#slot').children).to.have.length(1);
    expect(q('#slot').textContent.trim()).to.equal('1');
  });
});
