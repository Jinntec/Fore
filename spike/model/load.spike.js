const files = [
  'dep_graph',
  'xpath-path',
  'DependencyNotifyingDomFacade',
  'DependentXPathQueries',
  'modelitem',
  'xpath-util',
  'xpath-evaluation',
  'getInScopeContext',

  'UndoManager',
  'fore',
  'relevance',
  'fx-bind',
  'fx-model',
  'fx-instance',
];

it('reports which model modules load in plain Node', async () => {
  const report = [];
  for (const f of files) {
    try {
      await import(`../../src/${f}.js`);
      report.push(`ok   ${f}`);
    } catch (e) {
      report.push(`FAIL ${f} - ${e.message.split('\n')[0]}`);
    }
  }
  console.log(report.join('\n'));
});
