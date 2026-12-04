/**
 * What happened to a model since somebody last asked.
 *
 * The model records which of its model items were touched or removed. A consumer either subscribes,
 * to hear about every touched item as it happens, or takes the collected changes as one changeset.
 * Nothing in here knows about the page.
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
 * @property {ValueChange[]} values items whose value differs from the one before the first change
 * @property {StateChange[]} states items whose states differ from the ones last reported, including
 *   those which inherit `relevant` or `readonly` from an ancestor
 * @property {{type: 'add'|'remove', path: string, value?: *}[]} structure model items which appeared
 *   (`add`, with their value) or whose node left its instance (`remove`)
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
    /** @type {string[]} */
    this._removed = [];
    /** @type {Object[]} */
    this._added = [];
    this._sweep = false;
    /** the states as of the last changeset that listed the item */
    this._reported = new WeakMap();
    this._listeners = new Set();
  }

  /**
   * @param {(item: Object, change?: {oldValue?: *, recomputed?: boolean, removed?: boolean}) => void}
   *   listener called for every touched or removed item
   * @returns {() => void} ends the subscription
   */
  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  /**
   * @param {Object} item the model item that was written to
   * @param {{oldValue?: *, recomputed?: boolean}} [change] `oldValue` if the value was written
   *   (what it was before), `recomputed` if the model recalculated a state
   */
  touch(item, change) {
    this.record(item, change);
    this._listeners.forEach(listener => listener(item, change));
  }

  /** like touch(), for what subscribers are not to hear about: it only shows up in the changeset */
  record(item, change) {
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
    this._added.push(item);
    this.touch(item);
  }

  /** @param {Object} item a model item whose node left its instance */
  remove(item) {
    this._touched.delete(item);
    this._removed.push(item.path);
    this._listeners.forEach(listener => listener(item, { removed: true }));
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
  _reportStates(item, changes) {
    const states = statesOf(item);
    const before = this._reported.get(item) ?? INITIAL_STATES;
    if (!STATES.some(name => states[name] !== before[name])) return false;
    changes.states.push({ path: item.path, ...states });
    this._reported.set(item, states);
    return states.relevant !== before.relevant || states.readonly !== before.readonly;
  }

  get isEmpty() {
    return this._touched.size === 0 && this._removed.length === 0;
  }

  /**
   * Returns everything recorded so far and starts over.
   *
   * @param {() => Iterable<Object>} [allItems] the items of the model. Asked for if `relevant` or
   *   `readonly` of an item changed, as their descendants inherit these without being touched
   * @returns {Changeset}
   */
  take(allItems) {
    const changes = { items: [], values: [], states: [], structure: [] };
    let sweep = this._sweep;
    this._sweep = false;
    this._touched.forEach(({ hasOld, old }, item) => {
      changes.items.push(item);
      if (hasOld) {
        const now = item.value;
        if (now !== old) changes.values.push({ path: item.path, old, new: now });
      }
      const inherited = this._reportStates(item, changes);
      sweep ||= inherited;
    });
    if (sweep && allItems) {
      Array.from(allItems()).forEach(item => {
        if (!this._touched.has(item)) this._reportStates(item, changes);
      });
    }
    changes.structure = [
      ...this._removed.map(path => ({ type: 'remove', path })),
      ...this._added.map(item => ({ type: 'add', path: item.path, value: item.value })),
    ];
    this._added = [];
    this._touched.clear();
    this._removed = [];
    return changes;
  }
}
