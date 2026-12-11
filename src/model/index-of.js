/**
 * The 1-based position an `at` names among `length` nodes: one out of range is the first or the
 * last, no number is the last. Page and model place a new node by it.
 *
 * @param {number|undefined} at
 * @param {number} length how many nodes there are, at least 1
 * @returns {number}
 */
export function clampedIndex(at, length) {
  const index = Math.floor(Number(at));
  if (at === undefined || Number.isNaN(index)) return length;
  return Math.min(Math.max(index, 1), length);
}
