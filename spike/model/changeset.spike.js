// Spike: a value change on a model without any page, using today's graph, ModelItem and XPath code.
import * as slimdom from 'slimdom';

let DepGraph, ModelItem, addBindToGraph, xmlReferences, createEvaluationContext, xp;
beforeAll(async () => {
  ({ DepGraph } = await import('../../src/dep_graph.js'));
  ({ ModelItem } = await import('../../src/modelitem.js'));
  ({ addBindToGraph } = await import('../../src/model/bind-graph.js'));
  ({ xmlReferences } = await import('../../src/model/references.js'));
  ({ createEvaluationContext } = await import('../../src/model/evaluation-context.js'));
  xp = await import('../../src/model/xpath.js');
});

it('returns a changeset for a value change', () => {
  const doc = slimdom.parseXmlDocument('<data><qty>2</qty><price>5</price><total/><note/></data>');
  const root = doc.documentElement;
  const scope = createEvaluationContext({ instances: { default: { xml: doc } } });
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
  const context = {
    bindType: 'xml',
    instanceId: 'default',
    pathOf: node => node.localName ?? 'text()[1]',
    references: (expr, node) =>
      xmlReferences(facade =>
        xp.evaluateXPathToString(expr, node, scope, facade, '', { silent: true }),
      ),
  };
  for (const [name, definition] of Object.entries(binds)) {
    const node = xp.evaluateXPathToFirstNode(name, root, scope);
    expect(node, `${name}: ${JSON.stringify(scope.errors)}`).toBeTruthy();
    item(node);
    addBindToGraph(graph, definition, [node], context);
  }
  graph.overallOrder(false).forEach(key => {
    if (!key.includes(':')) item(graph.getNodeData(key));
  });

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
  compute();

  const setValue = (name, value) => {
    const before = snapshot();
    items.get(name).value = value;
    compute();
    const changes = { values: [], states: [], errors: scope.errors };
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
