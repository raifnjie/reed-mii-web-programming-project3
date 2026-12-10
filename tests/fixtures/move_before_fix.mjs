/**
 * REGRESSION FIXTURE: the "before" version of move().
 * Bug: it swapped tiles IN PLACE and bumped the counter before validating,
 * so a rejected move still changed the caller's board and move count.
 * Used only by tests/regression.test.mjs with REGRESSION_TARGET=before.
 */
import { neighbors } from '../../js/puzzle.js';

export function move(state, index) {
  const blank = state.tiles.indexOf(0);
  state.moves += 1;                                   // BUG: counted before validation
  state.tiles[blank] = state.tiles[index];            // BUG: mutates caller's board
  state.tiles[index] = 0;
  if (!neighbors(index, state.size).includes(blank)) return null;
  return state;
}
