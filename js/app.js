/**
 * app.js - state owner, rendering and input for the puzzle page.
 *
 *  STATE OWNER:  the `game` object below (nothing else changes it)
 *  TRANSITIONS:  P.move() in puzzle.js (pure, returns new state or null)
 *  RENDERING:    render() reads `game` and updates the DOM
 *  INPUT:        handleTileActivate() is the single path for clicks, Enter and arrows
 *
 * Other modules listen for these events on `document`:
 *   'puzzle:started'  detail { size, mode, seed, tiles }
 *   'puzzle:solved'   detail { size, mode, seed, moves, seconds, moveLog }
 *   'puzzle:reset'    detail { size }
 */
import * as P from './puzzle.js';
import * as S from './solver.js';
import * as Sound from './audio.js';
import { initLab } from './lab.js';

/** Magic hints allowed per run (reset on a new run or Reset). */
export const HINTS_PER_RUN = 3;
/** A* budget for a hint; larger boards fall back to a labeled greedy suggestion. */
const HINT_BUDGET = { 3: 50000, 4: 30000, 6: 20000, 8: 10000, 10: 10000 };

const $ = (id) => document.getElementById(id);
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// ------------------------------------------------------------------ state owner
export const game = {
  size: 4,
  mode: 'elf',
  difficulty: 'medium',
  seed: null,
  measure: null,                    // result of S.generate(): manhattan, optimalLength, ...
  startTiles: null,                 // the run's starting board (Reset target)
  hintsLeft: HINTS_PER_RUN,
  hintsUsed: 0,
  charms: 0,                        // banked snowflake charms (server-owned when logged in)
  board: { size: 4, tiles: P.createSolved(4), moves: 0 },
  moveLog: [],                      // tile numbers moved, in order (sent to the server)
  status: 'idle',                   // idle | ready | playing | solved
  startedAt: 0,
  elapsedMs: 0,
};

let tileEls = new Map();            // tile value -> <button>
let blankEl = null;
let timerId = null;
let earnedTheme = 'workshop';       // set from the player's profile (theme system)

/**
 * Decides whether a hint may be used. Default = visit-only local allowance.
 * online.js replaces it with a server call so the SERVER owns the allowance.
 * Must resolve to { ok: true, hintsLeft, charms?, note? } or { ok: false, message }.
 */
let hintAuthorizer = async () => (game.hintsLeft > 0
  ? { ok: true, hintsLeft: game.hintsLeft - 1, note: 'Visit-only hint (log in to use server magic).' }
  : { ok: false, message: 'No magic hints left for this run.' });

export function setHintAuthorizer(fn) { hintAuthorizer = fn; }

/** Lets online.js push server-owned values (hints, charms) into the HUD. */
export function syncFromServer({ hintsLeft, charms }) {
  if (hintsLeft !== undefined) game.hintsLeft = hintsLeft;
  if (charms !== undefined) game.charms = charms;
  renderHintButton();
}

// ------------------------------------------------------------------ lifecycle

/** Begin a new run from a given starting board. */
export function startRun(tiles, seed, measure) {
  stopTimer();
  game.board = { size: game.size, tiles: tiles.slice(), moves: 0 };
  game.startTiles = tiles.slice();
  game.seed = seed;
  game.measure = measure;
  game.moveLog = [];
  game.status = 'ready';
  game.elapsedMs = 0;
  game.hintsLeft = HINTS_PER_RUN;
  game.hintsUsed = 0;
  buildBoard();
  renderMeasure();
  Sound.setMood({ intensity: measure.manhattan / S.DIFFICULTY_BANDS[game.size].hard[1], tense: false });
  announce(`New ${game.difficulty} ${game.size} × ${game.size} board ready. The timer starts on your first move.`);
  emit('puzzle:started', {
    size: game.size, mode: game.mode, difficulty: game.difficulty, seed,
    tiles: tiles.slice(), measure,
  });
}

/** Difficulty-targeted generation, reproducible from the seed. */
function shuffle() {
  const typed = Number($('seed').value);
  const seed = Number.isInteger(typed) && typed >= 1 && typed <= 999999
    ? typed
    : 1 + Math.floor(Math.random() * 999999);
  game.difficulty = $('difficulty').value;
  const result = S.generate(game.size, game.difficulty, P.makeRng(seed));
  startRun(result.tiles, seed, result);
}

/**
 * Magic hint: A* (bounded) finds the best next move from the CURRENT board.
 * If A* hits its budget, a clearly labeled greedy suggestion is used instead.
 * The hint only highlights a tile; the player still makes the move.
 */
async function useHint() {
  if (game.status !== 'ready' && game.status !== 'playing') {
    announce('Hints are available during a run. Press Shuffle first.');
    return;
  }
  const btn = $('hintBtn');
  btn.disabled = true;
  const startTiles = game.startTiles;
  const grant = await hintAuthorizer();
  btn.disabled = false;
  if (game.startTiles !== startTiles || game.status === 'solved') return;  // run changed while waiting
  if (!grant.ok) {
    announce(grant.message, true);
    renderHintButton();
    return;
  }
  game.hintsLeft = grant.hintsLeft;
  if (grant.charms !== undefined) game.charms = grant.charms;

  const search = S.astar(game.board.tiles, game.size, HINT_BUDGET[game.size]);
  let tile;
  let message;
  if (search.status === 'solved') {
    tile = search.path[0];
    message = `A* elf: move tile ${tile}. The board is ${search.solutionLength} moves from solved ` +
              `(${search.statesExpanded} states checked).`;
  } else {
    tile = S.greedyMove(game.board.tiles, game.size);
    message = `Greedy suggestion: move tile ${tile}. A* hit its ${search.budget}-state cutoff, ` +
              'so this is not a proven best move.';
  }
  game.hintsUsed++;
  renderHintButton();
  const el = tileEls.get(tile);
  tileEls.forEach((t) => t.classList.remove('hinted'));
  el.classList.add('hinted');
  el.focus({ preventScroll: true });
  announce(`${message} ${game.hintsLeft} ${game.hintsLeft === 1 ? 'hint' : 'hints'} left this run.` +
    (grant.note ? ` ${grant.note}` : ''));
  emit('puzzle:hint', { tile, status: search.status, hintsLeft: game.hintsLeft });
}

/** Reset restores the run's starting board, counters and timer. No completion is recorded. */
function reset() {
  if (!game.startTiles) {
    announce('Nothing to reset yet. Press Shuffle to start.');
    return;
  }
  stopTimer();
  game.board = { size: game.size, tiles: game.startTiles.slice(), moves: 0 };
  game.moveLog = [];
  game.status = 'ready';
  game.elapsedMs = 0;
  game.hintsLeft = HINTS_PER_RUN;
  game.hintsUsed = 0;
  buildBoard();
  announce('Board reset to its starting position. Moves, timer and hints restored.');
  emit('puzzle:reset', { size: game.size });
}

/** Changing size discards the current run completely (no state leakage). */
function changeSize(size) {
  stopTimer();
  game.size = size;
  game.board = { size, tiles: P.createSolved(size), moves: 0 };
  game.startTiles = null;
  game.seed = null;
  game.measure = null;
  game.moveLog = [];
  game.status = 'idle';
  game.elapsedMs = 0;
  game.hintsLeft = HINTS_PER_RUN;
  game.hintsUsed = 0;
  buildBoard();
  renderMeasure();
  announce(`Board size set to ${size} × ${size}. Press Shuffle to start.`);
}

function changeMode(mode) {
  game.mode = mode;
  buildBoard();
}

// ------------------------------------------------------------------ input (single path)

export function handleTileActivate(index) {
  if (game.status === 'idle') {
    announce('Press Shuffle to start a puzzle first.');
    return;
  }
  if (game.status === 'solved') {
    announce('This board is solved. Press Shuffle for a new one.');
    return;
  }

  const tile = game.board.tiles[index];
  const next = P.move(game.board, index);
  if (!next) {
    // Rejected: game.board and the move count are untouched.
    rejectFeedback(tile);
    return;
  }

  if (game.status === 'ready') {
    game.status = 'playing';
    startTimer();
  }
  game.board = next;
  game.moveLog.push(tile);
  tileEls.forEach((t) => t.classList.remove('hinted'));
  Sound.playMove();
  renderMove(tile);

  if (P.isSolved(game.board.tiles)) {
    completeRun();
  } else {
    announce(`Tile ${tile} moved. ${game.board.moves} ${game.board.moves === 1 ? 'move' : 'moves'}.`);
  }
}

function rejectFeedback(tile) {
  Sound.playInvalid();
  const el = tileEls.get(tile);
  if (el) {
    el.classList.remove('rejected');
    void el.offsetWidth;            // restart the shake animation
    el.classList.add('rejected');
  }
  announce(`Tile ${tile} can't move: it is not next to the empty space.`, true);
}

function onBoardClick(event) {
  const btn = event.target.closest('.tile');
  if (!btn) return;
  handleTileActivate(game.board.tiles.indexOf(Number(btn.dataset.value)));
}

function onBoardKey(event) {
  const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[event.key];
  if (!dir) return;
  event.preventDefault();
  const index = P.indexForDirection(game.board.tiles, game.size, dir);
  if (index === -1) {
    announce(`No tile can slide ${dir}.`, true);
    Sound.playInvalid();
    return;
  }
  const value = game.board.tiles[index];
  handleTileActivate(index);
  const moved = tileEls.get(value);
  if (moved && game.status !== 'idle') moved.focus({ preventScroll: true });
}

// ------------------------------------------------------------------ completion

function completeRun() {
  stopTimer();
  game.status = 'solved';
  const seconds = Math.round(game.elapsedMs / 1000);
  renderStats();
  $('board').classList.add('solved');
  Sound.playVictory();
  celebrate();
  announce(`Solved! ${game.board.moves} moves in ${formatTime(seconds)}. Wonderful elf work!`);
  renderHintButton();
  emit('puzzle:solved', {
    size: game.size,
    mode: game.mode,
    difficulty: game.difficulty,
    seed: game.seed,
    moves: game.board.moves,
    seconds,
    hintsUsed: game.hintsUsed,
    assisted: game.hintsUsed > 0,
    moveLog: game.moveLog.slice(),
  });
}

function celebrate() {
  if (reducedMotion.matches) return;
  const box = $('celebration');
  box.innerHTML = '';
  for (let i = 0; i < 36; i++) {
    const s = document.createElement('span');
    s.textContent = i % 3 ? '❄' : '✦';
    s.style.left = `${Math.random() * 100}%`;
    s.style.animationDelay = `${Math.random() * 0.8}s`;
    box.appendChild(s);
  }
  setTimeout(() => { box.innerHTML = ''; }, 3500);
}

// ------------------------------------------------------------------ timer

function startTimer() {
  game.startedAt = performance.now();
  timerId = setInterval(() => {
    game.elapsedMs = performance.now() - game.startedAt;
    renderStats();
  }, 250);
}

function stopTimer() {
  if (timerId) {
    clearInterval(timerId);
    timerId = null;
    game.elapsedMs = performance.now() - game.startedAt;
  }
}

function formatTime(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = String(totalSeconds % 60).padStart(2, '0');
  return `${m}:${s}`;
}

// ------------------------------------------------------------------ rendering

/** Full rebuild: used for a new run, reset, size or picture change. */
function buildBoard() {
  const board = $('board');
  const n = game.size;
  board.innerHTML = '';
  board.classList.remove('solved');
  board.style.setProperty('--n', n);
  board.dataset.mode = game.mode;
  tileEls = new Map();

  for (const value of game.board.tiles) {
    if (value === 0) {
      blankEl = document.createElement('div');
      blankEl.className = 'blank';
      blankEl.setAttribute('aria-hidden', 'true');
      board.appendChild(blankEl);
      continue;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'tile';
    btn.dataset.value = value;
    const home = value - 1;                              // where this piece belongs
    const x = (home % n) / (n - 1) * 100;
    const y = Math.floor(home / n) / (n - 1) * 100;
    btn.style.backgroundImage = `url("images/${game.mode}.svg")`;
    btn.style.backgroundSize = `${n * 100}% ${n * 100}%`;
    btn.style.backgroundPosition = `${x}% ${y}%`;
    btn.innerHTML = `<span class="num" aria-hidden="true">${value}</span>`;
    board.appendChild(btn);
    tileEls.set(value, btn);
  }
  if (game.status === 'solved') board.classList.add('solved');
  renderMovable();
  renderStats();
}

/** A single move: swap the tile and blank in the DOM, then animate (FLIP). */
function renderMove(value) {
  const el = tileEls.get(value);
  const hadFocus = document.activeElement === el;
  const first = el.getBoundingClientRect();

  // swap DOM positions of tile and blank
  const marker = document.createComment('');
  el.replaceWith(marker);
  blankEl.replaceWith(el);
  marker.replaceWith(blankEl);

  if (!reducedMotion.matches) {
    const last = el.getBoundingClientRect();
    el.style.transition = 'none';
    el.style.transform = `translate(${first.left - last.left}px, ${first.top - last.top}px)`;
    void el.offsetWidth;
    el.style.transition = '';
    el.style.transform = '';
  }
  if (hadFocus) el.focus({ preventScroll: true });
  renderMovable();
  renderStats();
}

/**
 * Highlight movable tiles and keep keyboard Tab stops on them only
 * (2-4 stops instead of up to 99 on a 10 × 10 board).
 */
function renderMovable() {
  const movable = new Set(
    game.status === 'ready' || game.status === 'playing'
      ? P.movableIndexes(game.board.tiles, game.size).map((i) => game.board.tiles[i])
      : []
  );
  const n = game.size;
  game.board.tiles.forEach((value, index) => {
    if (value === 0) return;
    const el = tileEls.get(value);
    const can = movable.has(value);
    el.classList.toggle('movable', can);
    el.tabIndex = can ? 0 : -1;
    const row = Math.floor(index / n) + 1;
    const col = (index % n) + 1;
    el.setAttribute('aria-label', `Tile ${value}, row ${row}, column ${col}${can ? ', can move' : ''}`);
  });
}

function renderHintButton() {
  const btn = $('hintBtn');
  const charms = game.charms ? ` + ${game.charms} ❄` : '';
  btn.textContent = `Magic hint (${game.hintsLeft} left${charms})`;
  // Stays enabled at 0 during a run so the server's "no magic left" rejection can be shown.
  btn.disabled = game.status !== 'ready' && game.status !== 'playing';
}

/** Shows how the generated board's difficulty was measured and verified. */
function renderMeasure() {
  const out = $('measureOut');
  const m = game.measure;
  if (!m) {
    out.textContent = 'Difficulty is measured when a board is generated.';
    return;
  }
  const proof = m.optimalLength !== null
    ? `A* proved the shortest solution is ${m.optimalLength} moves`
    : (S.VERIFY_BUDGET[game.size]
        ? `A* could not prove the shortest solution within ${S.VERIFY_BUDGET[game.size]} states`
        : `boards this size are too large to verify with A*`);
  out.textContent = `${m.difficulty[0].toUpperCase() + m.difficulty.slice(1)}: measured Manhattan distance ` +
    `${m.manhattan} (target band ${m.band[0]}–${m.band[1]}), made with ${m.generatorSteps} strategic moves; ${proof}.`;
}

function renderStats() {
  renderHintButton();
  $('timeOut').textContent = formatTime(Math.floor(game.elapsedMs / 1000));
  $('movesOut').textContent = game.board.moves;
  $('boardOut').textContent = `${game.size} × ${game.size}`;
  $('seedOut').textContent = game.seed ?? '—';
}

export function announce(message, isError = false) {
  const el = $('status');
  el.textContent = message;
  el.classList.toggle('error', isError);
}

function emit(name, detail) {
  document.dispatchEvent(new CustomEvent(name, { detail }));
}

// ------------------------------------------------------------------ theme & sound

/**
 * Theme precedence (highest first):
 *   1. the player's explicit choice: Day or Night
 *   2. 'auto' + an earned performance theme ('golden', from the server)
 *   3. 'auto' -> time of day: 06:00-17:59 is day, otherwise night
 */
export function applyColorScheme(choice) {
  let theme = choice;
  if (choice === 'auto') {
    const hour = new Date().getHours();
    theme = earnedTheme === 'golden' ? 'golden' : (hour >= 6 && hour < 18 ? 'day' : 'night');
  }
  document.documentElement.dataset.theme = theme;
}

export function setEarnedTheme(theme) {
  earnedTheme = theme;
  applyColorScheme($('colorScheme').value);
}

function toggleSound() {
  const btn = $('soundBtn');
  if (Sound.isPlaying()) {
    Sound.stopMusic();
    btn.textContent = 'Start music';
    btn.setAttribute('aria-pressed', 'false');
  } else {
    Sound.setMood({ intensity: Math.min(1, game.size / 10), tense: false });
    Sound.startMusic();
    btn.textContent = 'Stop music';
    btn.setAttribute('aria-pressed', 'true');
  }
}

// ------------------------------------------------------------------ wiring

function init() {
  $('board').addEventListener('click', onBoardClick);
  $('board').addEventListener('keydown', onBoardKey);
  $('setupForm').addEventListener('submit', (e) => { e.preventDefault(); shuffle(); });
  $('resetBtn').addEventListener('click', reset);
  $('hintBtn').addEventListener('click', useHint);
  initLab(game);
  $('boardSize').addEventListener('change', (e) => changeSize(Number(e.target.value)));
  $('imageMode').addEventListener('change', (e) => changeMode(e.target.value));
  $('colorScheme').addEventListener('change', (e) => applyColorScheme(e.target.value));
  $('soundBtn').addEventListener('click', toggleSound);

  applyColorScheme($('colorScheme').value);
  game.mode = $('imageMode').value;
  changeSize(Number($('boardSize').value));
}

init();
