// node examples/node-validation/server.js
// curl -X POST localhost:8099/orders -d '<order><customer/><line><qty>0</qty><price>3</price></line></order>'
import { createServer } from 'node:http';

import { validateOrder } from './validate-order.js';

export function orderServer() {
  return createServer((request, response) => {
    if (request.method !== 'POST' || request.url !== '/orders') {
      response.writeHead(404).end();
      return;
    }
    let body = '';
    request.on('data', chunk => {
      body += chunk;
    });
    request.on('end', () => {
      const result = validateOrder(body);
      response
        .writeHead(result.valid ? 200 : 422, { 'content-type': 'application/json' })
        .end(JSON.stringify(result));
    });
  });
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  orderServer().listen(8099, () => console.log('listening on http://localhost:8099/orders'));
}
