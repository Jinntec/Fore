# Validating on a server

The model of a Fore form runs without a page. This example checks the data of an order a client
sent against the rules of the form (`validate-order.js`), and a small HTTP server answers with what
is wrong (`server.js`).

```bash
npm install slimdom
node examples/node-validation/server.js
curl -X POST localhost:8099/orders \
  -d '<order><customer/><line><qty>0</qty><price>3</price></line></order>'
```

The example imports the model from the repository. In your own project use
`import { createModel } from '@jinntec/fore/model'`.

Any XML DOM does: `createModel` takes it as the `xmlDom` option. In a browser, none is needed.
