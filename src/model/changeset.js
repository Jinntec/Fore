/**
 * What happened to a model since somebody last asked.
 *
 * The model records which of its model items were touched or removed, and its client takes the
 * collected changes as one changeset: the model calls nobody. A model has one such client, on a page
 * that is its `fx-fore`.
 *
 * @typedef {Object} ValueChange
 * @property {string} path
 * @property {*} old
 * @property {*} new
 *
 * @typedef {Object} StateChange
 * @property {string} path
 * @property {boolean} relevant
 * @property {boolean} readonly
 * @property {boolean} required
 * @property {boolean} valid
 *
 * @typedef {Object} Changeset
 * @property {Object[]} items the touched model items, in the order they were first touched
 * @property {Object[]} removed the model items whose node left its instance
 * @property {ValueChange[]} values items whose value differs from the one before the first change
 * @property {StateChange[]} states items whose states differ from the ones last reported, including
 *   those which inherit `relevant` or `readonly` from an ancestor
 * @property {{type: 'add'|'remove'|'move', path: string, from?: string, value?: *}[]} structure
 *   model items whose node left its instance (`remove`, with the path it had), whose path changed
 *   because nodes were inserted or removed before it (`move`, `from` the old `path`), and which
 *   appeared (`add`, with their value). A client applies them in this order, and all moves at once:
 *   one item may move to where another one was. `values` and `states` use the new paths.
 * @property {string[]} structureNames the local names of the elements nodes were inserted into or
 *   removed from, and of those inserted or removed: what a ref which matches child nodes by name may
 *   have to be evaluated again for
 * @property {boolean} restructured whether nodes were inserted, removed or moved somewhere in the
 *   data, also those without a model item: `structure` only knows model items. A client which shows
 *   nodes as rows (a repeat) looks for what to add or remove when this is true
 */

const STATES = ['relevant', 'readonly', 'required', 'valid'];

/** the states of a model item no bind has said anything about yet */
const INITIAL_STATES = Object.freeze({
  relevant: true,
  readonly: false,
  required: false,
  valid: true,
});

function statesOf(item) {
  return {
    relevant: !!item.relevant,
    readonly: !!item.readonly,
    required: !!item.required,
    valid: !!item.constraint,
  };
}

export class ChangeRecorder {
  constructor() {
    /** @type {Map<Object, {hasOld: boolean, old: *}>} */
    this._touched = new Map();
    /** @type {Object[]} */
    this._removed = [];
    /** @type {Object[]} */
    this._added = [];
    /** @type {Map<Object, string>} the path an item had when the last changeset was taken */
    this._moved = new Map();
    /** @type {Map<Object, string>} */
    this._removedPaths = new Map();
    /** @type {Set<Object>} items made since the last changeset which the client did not ask for */
    this._born = new Set();
    this._sweep = false;
    this._restructured = false;
    /** @type {Set<string>} */
    this._structureNames = new Set();
    /** the states as of the last changeset that listed the item */
    this._reported = new WeakMap();
  }

  /**
   * @param {Object} item the model item that was written to
   * @param {{oldValue?: *}} [change] `oldValue` if the value was written: what it was before
   */
  touch(item, change) {
    let entry = this._touched.get(item);
    if (!entry) {
      entry = { hasOld: false, old: undefined };
      this._touched.set(item, entry);
    }
    if (change && 'oldValue' in change && !entry.hasOld) {
      entry.hasOld = true;
      entry.old = change.oldValue;
    }
  }

  /**
   * @param {Object} item an item whose states its client reads from the model itself: changes are
   *   reported from these on
   */
  know(item) {
    this._reported.set(item, statesOf(item));
  }

  /** @param {Object} item a new model item, to be listed in `structure` */
  add(item) {
    this._born.add(item);
    this._added.push(item);
    this.touch(item);
  }

  /** @param {Object} item a model item whose node left its instance */
  remove(item) {
    this._touched.delete(item);
    this._removed.push(item);
    // what the client never heard of is not removed for it
    if (this._born.delete(item)) this._added = this._added.filter(added => added !== item);
    // the path the client knows it by
    else this._removedPaths.set(item, this._moved.get(item) ?? item.path);
    this._moved.delete(item);
  }

  /**
   * @param {Object} item a model item made for an operation, which the client did not ask for: it
   *   learns of it from the values and states listed for it, if any
   */
  born(item) {
    this._born.add(item);
    // its states are reported against the defaults, which is what the client assumes
    this._reported.delete(item);
  }

  /**
   * @param {Object} item a model item whose path changes
   * @param {string} from the path it had
   */
  move(item, from) {
    if (this._born.has(item)) return;
    if (!this._moved.has(item)) this._moved.set(item, from);
  }

  /**
   * nodes were inserted, removed or moved, see `Changeset.restructured`
   * @param {Iterable<string>} [names] the local names of the nodes involved
   */
  restructure(names = []) {
    this._restructured = true;
    for (const name of names) this._structureNames.add(name);
  }

  /** items appeared which may inherit states: the next changeset has to look at all of them */
  requestSweep() {
    this._sweep = true;
  }

  /**
   * Lists the states of an item if they differ from the ones last reported.
   *
   * @returns {boolean} whether a state differs which descendants inherit
   */
  _reportStates(item, changes, listed) {
    const states = statesOf(item);
    const before = this._reported.get(item) ?? INITIAL_STATES;
    if (!STATES.some(name => states[name] !== before[name])) return false;
    changes.states.push({ path: item.path, ...states });
    listed.add(item);
    this._reported.set(item, states);
    return states.relevant !== before.relevant || states.readonly !== before.readonly;
  }

  get isEmpty() {
    return (
      this._touched.size === 0 &&
      this._removed.length === 0 &&
      this._moved.size === 0 &&
      !this._restructured
    );
  }

  /**
   * Returns everything recorded so far and starts over.
   *
   * @param {() => Iterable<Object>} [allItems] the items of the model. Asked for if `relevant` or
   *   `readonly` of an item changed, as their descendants inherit these without being touched
   * @returns {Changeset}
   */
  take(allItems) {
    const changes = {
      items: [],
      removed: this._removed,
      values: [],
      states: [],
      structure: [],
      structureNames: [...this._structureNames],
      restructured: this._restructured,
    };
    this._restructured = false;
    this._structureNames.clear();
    const listed = new Set();
    let sweep = this._sweep;
    this._sweep = false;
    this._touched.forEach(({ hasOld, old }, item) => {
      changes.items.push(item);
      if (hasOld) {
        const now = item.value;
        if (now !== old) changes.values.push({ path: item.path, old, new: now });
      }
      const inherited = this._reportStates(item, changes, listed);
      sweep ||= inherited;
    });
    if (sweep && allItems) {
      Array.from(allItems()).forEach(item => {
        if (!this._touched.has(item)) this._reportStates(item, changes, listed);
      });
    }
    // an item the client did not ask for is introduced by an `add` if the changeset mentions it
    this._born.forEach(item => {
      if (!this._added.includes(item) && (this._touched.has(item) || listed.has(item))) {
        this._added.push(item);
      }
    });
    const added = new Set(this._added);
    changes.structure = [
      ...this._removed
        .filter(item => this._removedPaths.has(item))
        .map(item => ({ type: 'remove', path: this._removedPaths.get(item) })),
      ...Array.from(this._moved)
        .filter(([item, from]) => from !== item.path && !added.has(item))
        .map(([item, from]) => ({ type: 'move', from, path: item.path })),
      ...this._added.map(item => ({ type: 'add', path: item.path, value: item.value })),
    ];
    this._added = [];
    this._moved.clear();
    this._removedPaths.clear();
    this._born.clear();
    this._touched.clear();
    this._removed = [];
    return changes;
  }
}
