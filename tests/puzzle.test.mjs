/**
 * Game-logic tests (rubric F2). Run:  node --test tests/*.test.mjs
 * Every test states its starting board, action, and expected result.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as P from '../js/puzzle.js';

const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/boards.json', import.meta.url)));
const ANCHOR = fixtures.anchor.tiles;   // [6,4,2,1,0,3,7,5,8], blank in the centre

test('legal move: a tile next to the blank moves and the count goes up by one', () => {
  // Start: anchor board, blank at index 4. Tile 4 (index 1) is directly above it.
  const before = { size: 3, tiles: ANCHOR.slice(), moves: 0 };
  const after = P.move(before, 1);
  assert.deepEqual(after.tiles, [6, 0, 2, 1, 4, 3, 7, 5, 8]);
  assert.equal(after.moves, 1);
});

test('invalid move: a non-adjacent tile is rejected and board + count are unchanged', () => {
  // Start: anchor board. Tile 6 (index 0, a corner) is not next to the centre blank.
  const before = { size: 3, tiles: ANCHOR.slice(), moves: 5 };
  const result = P.move(before, 0);
  assert.equal(result, null);
  assert.deepEqual(before.tiles, ANCHOR);
  assert.equal(before.moves, 5);
});

test('invalid move: clicking the blank itself or an index off the board is rejected', () => {
  const s = { size: 3, tiles: ANCHOR.slice(), moves: 0 };
  assert.equal(P.move(s, 4), null);
  assert.equal(P.move(s, -1), null);
  assert.equal(P.move(s, 9), null);
});

test('solved board: replaying the anchor solution ends solved after exactly 10 moves', () => {
  let s = { size: 3, tiles: ANCHOR.slice(), moves: 0 };
  assert.equal(P.isSolved(s.tiles), false);
  for (const tile of fixtures.anchor.solution) {
    s = P.move(s, s.tiles.indexOf(tile));
    assert.ok(s, `tile ${tile} should be movable`);
  }
  assert.equal(P.isSolved(s.tiles), true);
  assert.equal(s.moves, 10);
});

test('solvability: parity check agrees with the fixture for every size (40 boards)', () => {
  for (const b of fixtures.boards) {
    assert.equal(P.isSolvable(b.tiles, b.size), b.solvable, `${b.size}x${b.size} ${b.tiles.join(',')}`);
  }
});

test('shuffle: every walk shuffle at every size is a valid, solvable, unsolved board', () => {
  for (const size of P.BOARD_SIZES) {
    for (let seed = 1; seed <= 25; seed++) {
      const tiles = P.shuffleByWalk(size, 200, P.makeRng(seed));
      assert.ok(P.isValidBoard(tiles, size));
      assert.ok(P.isSolvable(tiles, size));
      assert.ok(!P.isSolved(tiles));
    }
  }
});

test('reproducible board: the same seed always produces the same board', () => {
  const a = P.shuffleByWalk(4, 150, P.makeRng(42));
  const b = P.shuffleByWalk(4, 150, P.makeRng(42));
  assert.deepEqual(a, b);
});

test('board sizes: each size has n*n-1 tiles and exactly one blank', () => {
  for (const size of P.BOARD_SIZES) {
    const t = P.createSolved(size);
    assert.equal(t.length, size * size);
    assert.equal(t.filter((v) => v === 0).length, 1);
  }
});

test('keyboard: arrow directions pick the tile that slides into the blank', () => {
  // Anchor blank is at the centre (index 4).
  assert.equal(P.indexForDirection(ANCHOR, 3, 'up'), 7);    // tile below slides up
  assert.equal(P.indexForDirection(ANCHOR, 3, 'down'), 1);
  assert.equal(P.indexForDirection(ANCHOR, 3, 'left'), 5);
  assert.equal(P.indexForDirection(ANCHOR, 3, 'right'), 3);
  // Solved board: blank bottom-right, nothing can slide left or up into it.
  assert.equal(P.indexForDirection(P.createSolved(3), 3, 'left'), -1);
  assert.equal(P.indexForDirection(P.createSolved(3), 3, 'up'), -1);
});
