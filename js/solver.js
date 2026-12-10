/**
 * solver.js - Elf algorithms (NO DOM access, testable in Node).
 * Author: Raif Njie (Team Reedmii)
 *
 *   bfs(tiles, size, budget)               optimal, but memory grows fast
 *   dfs(tiles, size, budget, depthLimit)   low memory, NOT optimal
 *   astar(tiles, size, budget)             optimal with Manhattan heuristic
 *   generate(size, difficulty, rng)        difficulty-targeted puzzle generation
 *
 * Shared representation
 *   state key ........ tiles.join(',')  (a string, used in the visited Map)
 *   path ............. list of TILE NUMBERS moved, in order (same format the
 *                      game sends to the server, so a path can be replayed)
 *   budget ........... max number of states EXPANDED. Hitting it is a CUTOFF:
 *                      status 'cutoff', path null, solutionLength null.
 *                      A cutoff is never reported as a solution.
 */
import { createSolved, isSolved, neighbors } from './puzzle.js';

// ------------------------------------------------------------------ heuristic

/** Distance of one tile from its home cell. */
function tileDistance(value, index, size) {
  const home = value - 1;
  return Math.abs(Math.floor(index / size) - Math.floor(home / size)) +
         Math.abs((index % size) - (home % size));
}

/** Sum of every tile's distance from home. 0 only when solved. Admissible for A*. */
export function manhattan(tiles, size) {
  let total = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] !== 0) total += tileDistance(tiles[i], i, size);
  }
  return total;
}

/** Change in Manhattan distance if the tile at `from` slides into the blank at `to`. */
function moveDelta(value, from, to, size) {
  return tileDistance(value, to, size) - tileDistance(value, from, size);
}

// ------------------------------------------------------------------ helpers

function slide(tiles, blank, index) {
  const next = tiles.slice();
  next[blank] = next[index];
  next[index] = 0;
  return next;
}

/** Walk parent links back to the start and return the tile path. */
function buildPath(parents, goalKey) {
  const path = [];
  let link = parents.get(goalKey);
  while (link) {
    path.push(link.tile);
    link = parents.get(link.parent);
  }
  return path.reverse();
}

function report(algorithm, budget, status, path, expanded, maxFrontier, t0, extra = {}) {
  const solved = status === 'solved';
  return {
    algorithm,
    budget,
    status,                                  // 'solved' | 'cutoff'
    path: solved ? path : null,
    solutionLength: solved ? path.length : null,
    statesExpanded: expanded,
    maxFrontier,                             // peak frontier size (memory proxy)
    elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
    ...extra,
  };
}

// ------------------------------------------------------------------ BFS

/**
 * Breadth-first search. Frontier = FIFO queue. Visited = Map(key -> parent link).
 * Explores level by level, so the first solution found is the shortest.
 */
export function bfs(start, size, budget) {
  const t0 = performance.now();
  const startKey = start.join(',');
  if (isSolved(start)) return report('bfs', budget, 'solved', [], 0, 1, t0);

  const parents = new Map([[startKey, null]]);
  const queue = [[start, startKey]];
  let head = 0;
  let expanded = 0;
  let maxFrontier = 1;

  while (head < queue.length) {
    if (expanded >= budget) {
      return report('bfs', budget, 'cutoff', null, expanded, maxFrontier, t0, { cutoffReason: 'budget' });
    }
    const [tiles, key] = queue[head];
    queue[head++] = null;                    // let the garbage collector free it
    expanded++;

    const blank = tiles.indexOf(0);
    for (const n of neighbors(blank, size)) {
      const child = slide(tiles, blank, n);
      const childKey = child.join(',');
      if (parents.has(childKey)) continue;
      parents.set(childKey, { parent: key, tile: tiles[n] });
      if (isSolved(child)) {
        return report('bfs', budget, 'solved', buildPath(parents, childKey), expanded, maxFrontier, t0);
      }
      queue.push([child, childKey]);
    }
    maxFrontier = Math.max(maxFrontier, queue.length - head);
  }
  return report('bfs', budget, 'cutoff', null, expanded, maxFrontier, t0, { cutoffReason: 'exhausted' });
}

// ------------------------------------------------------------------ DFS

/**
 * Depth-first search with a depth limit. Frontier = LIFO stack.
 * Visited = Map(key -> shallowest depth seen), so a state is only re-explored
 * when reached by a shorter route. Finds *a* solution, not the shortest one.
 */
export function dfs(start, size, budget, depthLimit = 40) {
  const t0 = performance.now();
  const startKey = start.join(',');
  if (isSolved(start)) return report('dfs', budget, 'solved', [], 0, 1, t0);

  const parents = new Map([[startKey, null]]);
  const bestDepth = new Map([[startKey, 0]]);
  const stack = [[start, startKey, 0]];
  let expanded = 0;
  let maxFrontier = 1;

  while (stack.length) {
    if (expanded >= budget) {
      return report('dfs', budget, 'cutoff', null, expanded, maxFrontier, t0, { cutoffReason: 'budget', depthLimit });
    }
    const [tiles, key, depth] = stack.pop();
    if (depth > bestDepth.get(key)) continue;  // stale entry: a shorter route was found later
    expanded++;
    if (depth >= depthLimit) continue;

    const blank = tiles.indexOf(0);
    for (const n of neighbors(blank, size)) {
      const child = slide(tiles, blank, n);
      const childKey = child.join(',');
      const seen = bestDepth.get(childKey);
      if (seen !== undefined && seen <= depth + 1) continue;
      bestDepth.set(childKey, depth + 1);
      parents.set(childKey, { parent: key, tile: tiles[n] });
      if (isSolved(child)) {
        return report('dfs', budget, 'solved', buildPath(parents, childKey), expanded, maxFrontier, t0, { depthLimit });
      }
      stack.push([child, childKey, depth + 1]);
    }
    maxFrontier = Math.max(maxFrontier, stack.length);
  }
  return report('dfs', budget, 'cutoff', null, expanded, maxFrontier, t0, { cutoffReason: 'depth', depthLimit });
}

// ------------------------------------------------------------------ A*

/** Minimal binary min-heap ordered by f, then h (prefers nodes closer to the goal). */
class MinHeap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  less(a, b) { return a.f < b.f || (a.f === b.f && a.h < b.h); }
  push(node) {
    const items = this.items;
    items.push(node);
    let i = items.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(items[i], items[p])) break;
      [items[i], items[p]] = [items[p], items[i]];
      i = p;
    }
  }
  pop() {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < items.length && this.less(items[l], items[m])) m = l;
        if (r < items.length && this.less(items[r], items[m])) m = r;
        if (m === i) break;
        [items[i], items[m]] = [items[m], items[i]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * A* search. Frontier = min-heap on f = g + h, h = Manhattan distance.
 * Visited = Map(key -> best g). Manhattan never overestimates, so the
 * first time the goal is popped the path is optimal.
 */
export function astar(start, size, budget) {
  const t0 = performance.now();
  const startKey = start.join(',');
  const h0 = manhattan(start, size);
  const open = new MinHeap();
  open.push({ tiles: start, key: startKey, g: 0, h: h0, f: h0, blank: start.indexOf(0) });
  const bestG = new Map([[startKey, 0]]);
  const parents = new Map([[startKey, null]]);
  let expanded = 0;
  let maxFrontier = 1;

  while (open.size) {
    const node = open.pop();
    if (node.g > bestG.get(node.key)) continue;  // stale heap entry
    if (node.h === 0) {
      return report('astar', budget, 'solved', buildPath(parents, node.key), expanded, maxFrontier, t0);
    }
    if (expanded >= budget) {
      return report('astar', budget, 'cutoff', null, expanded, maxFrontier, t0, { cutoffReason: 'budget' });
    }
    expanded++;

    for (const n of neighbors(node.blank, size)) {
      const value = node.tiles[n];
      const g = node.g + 1;
      const child = slide(node.tiles, node.blank, n);
      const childKey = child.join(',');
      const known = bestG.get(childKey);
      if (known !== undefined && known <= g) continue;
      bestG.set(childKey, g);
      parents.set(childKey, { parent: node.key, tile: value });
      const h = node.h + moveDelta(value, n, node.blank, size);
      open.push({ tiles: child, key: childKey, g, h, f: g + h, blank: n });
    }
    maxFrontier = Math.max(maxFrontier, open.size);
  }
  return report('astar', budget, 'cutoff', null, expanded, maxFrontier, t0, { cutoffReason: 'exhausted' });
}

// ------------------------------------------------------------------ hint helper

/** Movable tile whose move lowers Manhattan distance the most (used when A* cuts off). */
export function greedyMove(tiles, size) {
  const blank = tiles.indexOf(0);
  let best = null;
  for (const n of neighbors(blank, size)) {
    const delta = moveDelta(tiles[n], n, blank, size);
    if (!best || delta < best.delta) best = { tile: tiles[n], delta };
  }
  return best.tile;
}

// ------------------------------------------------------------------ generation

/**
 * Difficulty is MEASURED as Manhattan distance (sum of tile distances from home).
 * Each size has a band per difficulty; the generator targets a value inside it.
 * On 3x3 and 4x4, A* additionally tries to prove the optimal solution length.
 */
export const DIFFICULTY_BANDS = {
  3: { easy: [4, 7], medium: [8, 12], hard: [13, 18] },
  4: { easy: [8, 14], medium: [15, 24], hard: [25, 34] },
  6: { easy: [20, 45], medium: [46, 90], hard: [91, 140] },
  8: { easy: [40, 100], medium: [101, 200], hard: [201, 300] },
  10: { easy: [60, 160], medium: [161, 320], hard: [321, 480] },
};

/** A* budget used to verify generated boards (only small boards are tractable). */
export const VERIFY_BUDGET = { 3: 50000, 4: 30000 };

/**
 * Strategic generation: start solved and make legal moves (so the board is
 * always solvable). With probability 0.85 the elf picks a move that pushes a
 * tile FURTHER from home; otherwise any legal move (adds variety). It stops as
 * soon as the measured Manhattan distance reaches the chosen target.
 */
export function generate(size, difficulty, rng) {
  const [lo, hi] = DIFFICULTY_BANDS[size][difficulty];
  const target = lo + Math.floor(rng() * (hi - lo + 1));
  const tiles = createSolved(size);
  let h = 0;
  let previousBlank = -1;
  let steps = 0;

  while (h < target && steps < 20000) {
    const blank = tiles.indexOf(0);
    const options = neighbors(blank, size).filter((n) => n !== previousBlank);
    const harder = options.filter((n) => moveDelta(tiles[n], n, blank, size) > 0);
    const pool = harder.length && rng() < 0.85 ? harder : options;
    const pick = pool[Math.floor(rng() * pool.length)];
    h += moveDelta(tiles[pick], pick, blank, size);
    tiles[blank] = tiles[pick];
    tiles[pick] = 0;
    previousBlank = blank;
    steps++;
  }

  let optimalLength = null;
  let verifyExpanded = null;
  if (VERIFY_BUDGET[size]) {
    const check = astar(tiles, size, VERIFY_BUDGET[size]);
    verifyExpanded = check.statesExpanded;
    if (check.status === 'solved') optimalLength = check.solutionLength;
  }

  return {
    tiles,
    difficulty,
    manhattan: h,
    target,
    band: [lo, hi],
    generatorSteps: steps,
    optimalLength,          // null = A* could not prove it within VERIFY_BUDGET
    verifyExpanded,
  };
}
