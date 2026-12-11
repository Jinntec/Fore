// The example of examples/node-validation runs as it is documented.
import { orderServer } from '../examples/node-validation/server.js';
import { validateOrder } from '../examples/node-validation/validate-order.js';

const good =
  '<order><customer>ACME</customer><line><qty>2</qty><price>60</price><sum/></line><total/><coupon>ABCD12</coupon></order>';

describe('validating an order on a server', () => {
  it('accepts a good order and computes its total', () => {
    expect(validateOrder(good)).toMatchObject({ valid: true, invalid: [], total: '120' });
  });

  it('lists what is wrong, with the alerts', () => {
    const result = validateOrder(
      '<order><customer/><line><qty>0</qty><price>3</price></line><coupon>nope</coupon></order>',
    );
    expect(result.valid).toBe(false);
    expect(result.invalid.map(({ path, reason }) => [path, reason])).toEqual([
      ['$default/customer[1]', 'required'],
      ['$default/line[1]/qty[1]', 'constraint'],
      ['$default/coupon[1]', 'constraint'],
    ]);
    expect(result.invalid[1].alerts).toEqual(['Quantity must be a positive number']);
  });

  it('answers over HTTP', async () => {
    const server = orderServer().listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    const url = `http://localhost:${server.address().port}/orders`;
    try {
      const ok = await fetch(url, { method: 'POST', body: good });
      expect(ok.status).toBe(200);
      const bad = await fetch(url, { method: 'POST', body: '<order><customer/></order>' });
      expect(bad.status).toBe(422);
      expect((await bad.json()).invalid[0].reason).toBe('required');
      expect((await fetch(url, { method: 'POST', body: '<order' })).status).toBe(422);
    } finally {
      server.close();
    }
  });
});
