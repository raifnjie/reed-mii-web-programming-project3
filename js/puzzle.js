/**
 * puzzle.js - pure Fifteen Puzzle logic (NO DOM access, testable in Node).
 *
 * Board state shape:
 *   { size: 4, tiles: [1,2,...,15,0], moves: 0 }
 *   tiles is row-major; 0 is the single blank.
 *
 * Invariant: tiles is always a permutation of 0..size*size-1 with exactly one 0,
 * and every board reachable through move() stays solvable.
 */

export const BOARD_SIZES = [3, 4, 6, 8, 10];

/** Solved board for a size: [1, 2, ..., n*n-1, 0]. */
export function createSolved(size) {
  const tiles = [];
  for (let i = 1; i < size * size; i++) tiles.push(i);
  tiles.push(0);
  return tiles;
}

export function isSolved(tiles) {
  for (let i = 0; i < tiles.length - 1; i++) {
    if (tiles[i] !== i + 1) return false;
  }
  return tiles[tiles.length - 1] === 0;
}

/** Indexes of cells orthogonally adjacent to index. */
export function neighbors(index, size) {
  const row = Math.floor(index / size);
  const col = index % size;
  const result = [];
  if (row > 0) result.push(index - size);
  if (row < size - 1) result.push(index + size);
  if (col > 0) result.push(index - 1);
  if (col < size - 1) result.push(index + 1);
  return result;
}

/** Validation: a tile may move only if it sits next to the blank. */
export function canMove(tiles, size, index) {
  if (index < 0 || index >= tiles.length || tiles[index] === 0) return false;
  return neighbors(index, size).includes(tiles.indexOf(0));
}

/** Indexes of every tile that can legally move right now. */
export function movableIndexes(tiles, size) {
  return neighbors(tiles.indexOf(0), size);
}

/**
 * The ONLY state transition. Returns a NEW state, or null for an illegal move
 * (the caller's state is never mutated, so a rejected move changes nothing).
 */
export function move(state, index) {
  if (!canMove(state.tiles, state.size, index)) return null;
  const tiles = state.tiles.slice();
  const blank = tiles.indexOf(0);
  tiles[blank] = tiles[index];
  tiles[index] = 0;
  return { size: state.size, tiles, moves: state.moves + 1 };
}

/**
 * Keyboard helper. Direction is where the TILE travels:
 * "left" moves the tile to the right of the blank into the blank.
 * Returns the index of that tile, or -1 if there is none.
 */
export function indexForDirection(tiles, size, direction) {
  const blank = tiles.indexOf(0);
  const row = Math.floor(blank / size);
  const col = blank % size;
  if (direction === 'left' && col < size - 1) return blank + 1;
  if (direction === 'right' && col > 0) return blank - 1;
  if (direction === 'up' && row < size - 1) return blank + size;
  if (direction === 'down' && row > 0) return blank - size;
  return -1;
}

/** Number of pairs (a, b) where a appears before b but a > b (blank ignored). */
export function countInversions(tiles) {
  const list = tiles.filter((t) => t !== 0);
  let inversions = 0;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (list[i] > list[j]) inversions++;
    }
  }
  return inversions;
}

/**
 * Parity rule (solved = blank in the bottom-right corner):
 *  - odd width  (3x3): solvable when inversions is even.
 *  - even width (4,6,8,10): solvable when inversions + (blank row counted
 *    from the bottom, starting at 1) is odd.
 */
export function isSolvable(tiles, size) {
  const inversions = countInversions(tiles);
  if (size % 2 === 1) return inversions % 2 === 0;
  const blankRowFromBottom = size - Math.floor(tiles.indexOf(0) / size);
  return (inversions + blankRowFromBottom) % 2 === 1;
}

/** Checks the board invariant: a full permutation with one blank. */
export function isValidBoard(tiles, size) {
  if (!Array.isArray(tiles) || tiles.length !== size * size) return false;
  const seen = new Set(tiles);
  if (seen.size !== tiles.length) return false;
  return tiles.every((t) => Number.isInteger(t) && t >= 0 && t < size * size);
}

/** Small seeded RNG (mulberry32) so a seed reproduces the exact same board. */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Shuffle by applying `steps` random LEGAL moves from the solved board.
 * Because only legal moves are used, the result is always solvable.
 * It never immediately undoes the previous move.
 */
export function shuffleByWalk(size, steps, rng) {
  let tiles = createSolved(size);
  let previousBlank = -1;
  for (let i = 0; i < steps; i++) {
    const blank = tiles.indexOf(0);
    const options = neighbors(blank, size).filter((n) => n !== previousBlank);
    const pick = options[Math.floor(rng() * options.length)];
    tiles[blank] = tiles[pick];
    tiles[pick] = 0;
    previousBlank = blank;
  }
  if (isSolved(tiles)) return shuffleByWalk(size, steps + 1, rng);
  return tiles;
}

export function serialize(tiles) {
  return tiles.join(',');
}

export function parseBoard(text, size) {
  const tiles = String(text).split(',').map((s) => Number(s.trim()));
  return isValidBoard(tiles, size) ? tiles : null;
}
