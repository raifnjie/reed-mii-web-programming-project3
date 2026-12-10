/**
 * Regression pair for ONE invariant (rubric F2 / D2):
 *   "A rejected move never changes the board or the move count."
 *
 *   FAILING (before fix):  REGRESSION_TARGET=before node --test tests/regression.test.mjs
 *   PASSING (after fix):   node --test tests/regression.test.mjs
 *
 * The fix: move() in js/puzzle.js validates first (canMove) and returns a NEW
 * state object (tiles.slice()), so the caller's state is never mutated.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

const target = process.env.REGRESSION_TARGET === 'before'
  ? await import('./fixtures/move_before_fix.mjs')
  : await import('../js/puzzle.js');

test(`[${process.env.REGRESSION_TARGET || 'after'}] rejected move leaves board and move count unchanged`, () => {
  const startTiles = [6, 4, 2, 1, 0, 3, 7, 5, 8];          // anchor board, blank in the centre
  const state = { size: 3, tiles: startTiles.slice(), moves: 3 };
  const result = target.move(state, 0);                     // tile 6 in the corner: NOT adjacent

  assert.equal(result, null, 'illegal move must be rejected');
  assert.deepEqual(state.tiles, startTiles, 'board must be unchanged');
  assert.equal(state.moves, 3, 'move count must be unchanged');
});
