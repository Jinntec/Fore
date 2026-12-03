import { expect } from '@open-wc/testing';
import sinon from 'sinon';

import { debounce, leadingDebounce } from '../src/events.js';

describe('debounce', () => {
  let clock;
  beforeEach(() => (clock = sinon.useFakeTimers()));
  afterEach(() => clock.restore());

  it('calls once, after the calls have stopped', () => {
    const caller = {};
    const func = sinon.spy();
    const debounced = debounce(caller, func, 100);
    debounced(1);
    clock.tick(50);
    debounced(2);
    clock.tick(99);
    expect(func.called).to.equal(false);
    clock.tick(1);
    expect(func.calledOnceWithExactly(2)).to.equal(true);
    expect(func.firstCall.thisValue).to.equal(caller);
  });

  it('can call at the start and then ignores calls until it is quiet', () => {
    const func = sinon.spy();
    const debounced = leadingDebounce({}, func, 100);
    debounced(1);
    debounced(2);
    clock.tick(99);
    debounced(3);
    expect(func.calledOnceWithExactly(1)).to.equal(true);
    clock.tick(100);
    debounced(4);
    expect(func.callCount).to.equal(2);
  });
});
