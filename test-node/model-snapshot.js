// What a client can see of a model, and what it makes of changesets.

// XML elements with their attributes, and JSON lenses
const nodesOf = node => [
  node,
  ...Array.from(node.attributes ?? []),
  ...Array.from(node.children).flatMap(nodesOf),
];
const isLeaf = node =>
  node.__jsonlens__
    ? typeof node.value !== 'object' || node.value === null
    : !node.children?.length;

/** a model item for every element, attribute or JSON value, whether a bind names it or not */
function allItems(model, instanceIds) {
  return instanceIds.flatMap(id =>
    nodesOf(model.getInstance(id).getDefaultContext()).map(node => ({
      node,
      item: model.itemOf(node),
    })),
  );
}

/** values and states of all elements, and the alerts of the invalid ones */
export function snapshot(model, isContainer = () => false, instanceIds = ['default']) {
  return allItems(model, instanceIds).map(({ node, item }) => ({
    path: item.path,
    value: isLeaf(node) && !isContainer(item.path) ? item.value : null,
    relevant: item.relevant,
    readonly: item.readonly,
    required: item.required,
    valid: item.constraint,
    alerts: item.constraint ? [] : [...item.alerts].sort(),
  }));
}

/** the part of a snapshot changesets are about, by path */
export function mirror(model, isContainer, instanceIds) {
  return Object.fromEntries(
    snapshot(model, isContainer, instanceIds).map(({ path, alerts: _alerts, ...state }) => [
      path,
      state,
    ]),
  );
}

const START = { relevant: true, readonly: false, required: false, valid: true };

/**
 * brings a mirror up to date with nothing but a changeset
 *
 * @param {Object} copy
 * @param {Object} changes
 * @param {(path: string) => boolean} [isContainer] paths whose value a mirror does not follow
 */
export function apply(copy, changes, isContainer = () => false) {
  // the structure in the order a client applies it; all moves at once
  changes.structure
    .filter(change => change.type === 'remove')
    .forEach(({ path }) => {
      expect(copy).toHaveProperty([path]);
      delete copy[path];
    });
  const moves = changes.structure.filter(change => change.type === 'move');
  const moved = moves.map(({ from }) => copy[from]);
  moves.forEach(({ from }) => delete copy[from]);
  moves.forEach(({ path }, index) => {
    copy[path] = moved[index];
  });
  changes.structure
    .filter(change => change.type === 'add')
    .forEach(({ path, value }) => {
      const container = isContainer(path) || (typeof value === 'object' && value !== null);
      copy[path] = { value: container ? null : value, ...START };
    });
  // an entry for a node the client did not know introduces it
  changes.values.forEach(({ path, new: value }) => {
    copy[path] ??= { value: isContainer(path) ? null : value, ...START };
    if (copy[path].value !== null) copy[path].value = value;
  });
  changes.states.forEach(({ path, ...states }) => {
    copy[path] ??= { value: null, ...START };
    Object.assign(copy[path], states);
  });
}
