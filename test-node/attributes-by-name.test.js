// the facade reads attributes by name: the DOM of a model without a page has to support that too
import { describe, it, expect } from 'vitest';
import { parseXmlDocument } from 'slimdom';
import { createModel } from '../src/model/index.js';

describe('prefixed attributes without a page', () => {
  it('computes from them and follows their changes', () => {
    const xml = parseXmlDocument(
      '<data xmlns:x="urn:x"><item price="1" x:price="10"/><total/><prefixed/></data>',
    );
    const model = createModel(
      {
        instances: { default: { xml } },
        binds: [
          { ref: 'total', calculate: '../item/@price' },
          { ref: 'prefixed', calculate: '../item/@*:price => sum()' },
        ],
      },
      {},
    );
    expect(model.item('total').value).toBe('1');
    expect(model.item('prefixed').value).toBe('11');

    model.setValue('item/@*:price[. = "10"]', '20');

    expect(model.item('total').value).toBe('1');
    expect(model.item('prefixed').value).toBe('21');
  });
});
