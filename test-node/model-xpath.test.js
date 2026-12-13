// Model items and their dependencies on top of the model's own XPath: no page, no DOM globals.
import * as slimdom from 'slimdom';

import { DepGraph } from '../src/dep_graph.js';
import { addBindToGraph } from '../src/model/bind-graph.js';
import { createEvaluationContext } from '../src/model/evaluation-context.js';
import { xmlReferences } from '../src/model/references.js';
import { evaluateXPathToNodes, evaluateXPathToString } from '../src/model/xpath.js';
import { ModelItem } from '../src/modelitem.js';
import { getPath } from '../src/xpath-path.js';

it('builds the graph of binds reading other instances and reads and writes values', () => {
  const data = slimdom.parseXmlDocument('<data><net>10</net><gross/></data>');
  const rates = slimdom.parseXmlDocument('<rates><vat>0.5</vat></rates>');
  const context = createEvaluationContext({
    instances: { default: { xml: data }, rates: { xml: rates } },
    xmlDom: { createDocument: () => slimdom.parseXmlDocument('<xml/>') },
  });
  const graph = new DepGraph(false);
  const calculate = "../net * (1 + instance('rates')/vat)";
  const [gross] = evaluateXPathToNodes('gross', data.documentElement, context);
  addBindToGraph(graph, { calculate }, [gross], {
    bindType: 'xml',
    instanceId: 'default',
    pathOf: getPath,
    references: (expr, node) =>
      xmlReferences(facade => evaluateXPathToString(expr, node, context, facade)),
  });

  const path = getPath(gross, 'default');
  expect(graph.directDependenciesOf(`${path}:calculate`)).toHaveLength(2);

  const item = new ModelItem(path, 'gross', gross, null, 'default', null);
  item.value = evaluateXPathToString(calculate, gross, context);
  expect(item.value).toBe('15');
  expect(context.errors).toEqual([]);
});
