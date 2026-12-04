// What a client can see of a model, and what it makes of changesets.

// XML elements with their attributes, and JSON lenses
const nodesOf = node => [
  node,
  ...Array.from(node.attributes ?? []),
  ...Array.from(node.children).flatMap(nodesOf),
];
const isLeaf = node => !node.children?.length;

/** a model item for every element, attribute or JSON value, whether a bind names it or not */
function allItems(model) {
  const instance = model.getInstance('default');
  return nodesOf(instance.getDefaultContext()).map(node => ({
    node,
    item:
      model.getModelItem(node) ??
      model.adoptNode({ target: node, instanceId: 'default', ref: '.' }),
  }));
}

/** values and states of all elements, and the alerts of the invalid ones */
export function snapshot(model) {
  return allItems(model).map(({ node, item }) => ({
    path: item.path,
    value: isLeaf(node) ? item.value : null,
    relevant: item.relevant,
    readonly: item.readonly,
    required: item.required,
    valid: item.constraint,
    alerts: item.constraint ? [] : [...item.alerts].sort(),
  }));
}

/** the part of a snapshot changesets are about, by path */
export function mirror(model) {
  return Object.fromEntries(
    snapshot(model).map(({ path, alerts: _alerts, ...state }) => [path, state]),
  );
}

/** brings a mirror up to date with nothing but a changeset */
export function apply(copy, changes) {
  // no node appears or disappears by writing values: an `add` is about the model item only
  expect(changes.structure.filter(change => change.type === 'remove')).toEqual([]);
  changes.values.forEach(({ path, new: value }) => {
    if (copy[path].value !== null) copy[path].value = value;
  });
  changes.states.forEach(({ path, ...states }) => {
    Object.assign(copy[path], states);
  });
}
