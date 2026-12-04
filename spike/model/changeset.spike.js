// Spike: a value change on a model without any page, using today's graph, ModelItem and XPath code.
import { slimdom } from './dom-globals.js';

let DepGraph, ModelItem, Facade, xp;
beforeAll(async () => {
  ({ DepGraph } = await import('../../src/dep_graph.js'));
  ({ ModelItem } = await import('../../src/modelitem.js'));
  ({ DependencyNotifyingDomFacade: Facade } =
    await import('../../src/DependencyNotifyingDomFacade.js'));
  xp = await import('../../src/xpath-evaluation.js');
});

it('returns a changeset for a value change', () => {
  const doc = slimdom.parseXmlDocument('<data><qty>2</qty><price>5</price><total/><note/></data>');
  const root = doc.documentElement;
  const errors = [];
  // The XPath layer evaluates XPath against its "form element" (namespace lookup, variables), so
  // the stand-in has to be a node, not a plain object.
  const scope = slimdom.parseXmlDocument('<scope/>').documentElement;
  scope.dispatchEvent = e => errors.push(e.detail?.message);
  globalThis.CustomEvent ??= class {
    constructor(type, init) {
      Object.assign(this, { type }, init);
    }
  };
  const touched = new Set();
  const fore = { addToBatchedNotifications: item => touched.add(item) };

  const binds = {
    qty: { constraint: '. > 0', required: 'true()' },
    total: { calculate: '../qty * ../price' },
    note: { relevant: '../total > 20' },
  };
  const graph = new DepGraph(false);
  const items = new Map();
  const item = node => {
    const name = node.localName;
    if (!items.has(name)) items.set(name, new ModelItem(name, name, node, null, 'default', fore));
    return items.get(name);
  };
  for (const [name, facets] of Object.entries(binds)) {
    const node = xp.evaluateXPathToFirstNode(name, root, scope);
    expect(node, `${name}: ${errors.join(' | ')}`).toBeTruthy();
    item(node);
    for (const [facet, expr] of Object.entries(facets)) {
      const key = `${name}:${facet}`;
      graph.addNode(key, node);
      const refs = new Set();
      xp.evaluateXPathToString(expr, node, scope, new Facade(n => refs.add(n)));
      for (const ref of refs) {
        const el = ref.nodeType === 3 ? ref.parentNode : ref;
        if (facet === 'calculate' && el === node) continue;
        if (el === root) continue;
        item(el);
        if (!graph.hasNode(el.localName)) graph.addNode(el.localName, el);
        graph.addDependency(key, el.localName);
        if (graph.hasNode(`${el.localName}:calculate`))
          graph.addDependency(el.localName, `${el.localName}:calculate`);
      }
      if (facet === 'calculate') {
        if (!graph.hasNode(name)) graph.addNode(name, node);
        graph.addDependency(name, key);
      }
    }
  }

  const snapshot = () =>
    new Map(
      [...items].map(([n, mi]) => [
        n,
        { value: mi.value, relevant: mi.relevant, required: mi.required, valid: mi.constraint },
      ]),
    );

  const compute = () => {
    for (const key of graph.overallOrder(false)) {
      const [name, facet] = key.split(':');
      if (!facet) continue;
      const mi = items.get(name);
      const expr = binds[name][facet];
      if (facet === 'calculate') mi.value = xp.evaluateXPathToString(expr, mi.node, scope);
      else mi[facet] = xp.evaluateXPathToBoolean(expr, mi.node, scope);
    }
  };
  // Finding: reading the references of an expression already evaluates it, before anything has been
  // calculated, so `../total > 20` fails on the empty `total`.
  expect(errors).toEqual([expect.stringContaining('FORG0001')]);
  errors.length = 0;
  compute();

  const setValue = (name, value) => {
    const before = snapshot();
    items.get(name).value = value;
    compute();
    const changes = { values: [], states: [], errors };
    for (const [n, now] of snapshot()) {
      const old = before.get(n);
      if (old.value !== now.value) changes.values.push({ path: n, old: old.value, new: now.value });
      if (['relevant', 'required', 'valid'].some(k => old[k] !== now[k]))
        changes.states.push({
          path: n,
          relevant: now.relevant,
          required: now.required,
          valid: now.valid,
        });
    }
    return changes;
  };

  const changes = setValue('qty', 6);
  console.log(JSON.stringify(changes, null, 1));
  expect(changes.errors).toEqual([]);
  expect(changes.values).toEqual([
    { path: 'qty', old: '2', new: '6' },
    { path: 'total', old: '10', new: '30' },
  ]);
  expect(changes.states.map(s => [s.path, s.relevant])).toEqual([['note', true]]);
});
