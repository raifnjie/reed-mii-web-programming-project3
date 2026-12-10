/**
 * Elf algorithm tests (rubric C2/C3 + Elf anchor). Run:  node --test tests/*.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as P from '../js/puzzle.js';
import * as S from '../js/solver.js';

const fixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/boards.json', import.meta.url)));
const ANCHOR = fixtures.anchor.tiles;

function replays(tiles, size, path) {
  let s = { size, tiles: tiles.slice(), moves: 0 };
  for (const t of path) {
    s = P.move(s, s.tiles.indexOf(t));
    if (!s) return false;
  }
  return P.isSolved(s.tiles);
}

test('anchor board: BFS, DFS and A* all solve it; BFS and A* find the optimal 10 moves', () => {
  const bfs = S.bfs(ANCHOR, 3, 200000);
  const dfs = S.dfs(ANCHOR, 3, 200000, 20);
  const astar = S.astar(ANCHOR, 3, 200000);
  for (const r of [bfs, dfs, astar]) {
    assert.equal(r.status, 'solved', r.algorithm);
    assert.ok(replays(ANCHOR, 3, r.path), `${r.algorithm} path must replay to solved`);
  }
  assert.equal(bfs.solutionLength, 10);
  assert.equal(astar.solutionLength, 10);
  assert.ok(dfs.solutionLength >= 10, 'DFS is not guaranteed optimal');
  assert.ok(astar.statesExpanded < bfs.statesExpanded, 'A* should expand fewer states than BFS');
});

test('forced cutoff: a low budget records a cutoff with no path and no solution length', () => {
  for (const r of [S.bfs(ANCHOR, 3, 5), S.dfs(ANCHOR, 3, 5, 20), S.astar(ANCHOR, 3, 3)]) {
    assert.equal(r.status, 'cutoff', r.algorithm);
    assert.equal(r.path, null);
    assert.equal(r.solutionLength, null);
    assert.ok(r.statesExpanded <= r.budget);
  }
});

test('A* is optimal: matches BFS length on 20 generated 3x3 boards', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const g = S.generate(3, 'hard', P.makeRng(seed));
    assert.equal(S.astar(g.tiles, 3, 200000).solutionLength, S.bfs(g.tiles, 3, 500000).solutionLength);
  }
});

test('difficulty generation: every size/difficulty lands in its measured band and is solvable', () => {
  for (const size of P.BOARD_SIZES) {
    for (const diff of ['easy', 'medium', 'hard']) {
      for (let seed = 1; seed <= 10; seed++) {
        const g = S.generate(size, diff, P.makeRng(seed));
        assert.equal(g.manhattan, S.manhattan(g.tiles, size), 'reported distance must be measured');
        assert.ok(g.manhattan >= g.band[0] && g.manhattan <= g.band[1], `${size} ${diff} seed ${seed}`);
        assert.ok(P.isSolvable(g.tiles, size));
        assert.ok(!P.isSolved(g.tiles));
      }
    }
  }
});

test('difficulty is ordered: average proven optimal length rises easy < medium < hard (4x4)', () => {
  const avg = (diff) => {
    let total = 0;
    for (let seed = 1; seed <= 10; seed++) total += S.generate(4, diff, P.makeRng(seed)).optimalLength;
    return total / 10;
  };
  const e = avg('easy'); const m = avg('medium'); const h = avg('hard');
  assert.ok(e < m && m < h, `easy ${e} < medium ${m} < hard ${h}`);
});

test('greedy hint move is always a legal move', () => {
  for (const size of P.BOARD_SIZES) {
    const g = S.generate(size, 'hard', P.makeRng(7));
    const tile = S.greedyMove(g.tiles, size);
    assert.ok(P.canMove(g.tiles, size, g.tiles.indexOf(tile)));
  }
});
