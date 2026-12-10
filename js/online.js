/**
 * online.js - connects the game to the PHP/MySQL API.
 * Author: Raif Njie (Team Reedmii)
 *
 * Data flow for a saved result (rubric D1 / F1):
 *   tile click -> app.js handleTileActivate -> puzzle.js move()
 *   -> 'puzzle:solved' event -> saveResult() here -> POST api/scores_save.php
 *   -> PHP replays the moves -> MySQL game_runs + scores (+ gifts, story, magic, theme)
 *   -> JSON response -> status message + leaderboard reload (GET api/scores_list.php)
 *
 * Fallback: when not logged in or the server fails, results stay in the
 * in-memory `visitResults` array ONLY. They are never written to the browser
 * and disappear on reload.
 */
import { api } from './api.js';
import { game, setHintAuthorizer, syncFromServer, setEarnedTheme } from './app.js';

const $ = (id) => document.getElementById(id);

const session = { user: null, profile: null, gifts: [], story: null };
const run = { token: 0, promise: null, runId: null, puzzleId: null };
const visitResults = [];             // visit-only, never persisted
let applyingPrefs = false;

const loggedIn = () => session.user !== null;

// ================================================================== helpers

function setMsg(id, message, kind = '') {
  const el = $(id);
  el.textContent = message;
  el.classList.toggle('error', kind === 'error');
  el.classList.toggle('success', kind === 'success');
}
const setSave = (message, kind) => setMsg('saveStatus', message, kind);

function fmtTime(sec) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

/** Builds a table row from plain values with textContent (no HTML injection). */
function tableRow(values) {
  const tr = document.createElement('tr');
  values.forEach((v) => {
    const td = document.createElement('td');
    td.textContent = v ?? '—';
    tr.appendChild(td);
  });
  return tr;
}

function fillTable(tbodyId, rows, emptyText, columns) {
  const body = $(tbodyId);
  body.innerHTML = '';
  if (!rows.length) {
    const tr = tableRow([emptyText]);
    tr.firstChild.colSpan = columns;
    body.appendChild(tr);
    return;
  }
  rows.forEach((r) => body.appendChild(tableRow(r)));
}

function errorText(r) {
  const fields = r.error.fields
    ? ' ' + Object.entries(r.error.fields).map(([k, v]) => `${k}: ${v}`).join('; ')
    : '';
  return r.error.message + fields;
}

// ================================================================== account

async function refreshMe() {
  const r = await api('auth_me.php');
  if (r.ok) {
    applyMe(r.data);
  } else {
    session.user = null;
    renderAccount();
    if (r.kind !== 'rejected') setMsg('authStatus', `Account server unavailable: ${r.error.message}`, 'error');
  }
  return r;
}

function applyMe(data) {
  session.user = data.user;
  session.profile = data.profile;
  session.gifts = data.gifts;
  session.story = data.story;
  renderAccount();
  renderGifts();
  renderStory();
  syncFromServer({ charms: data.profile.magicBalance });
  setEarnedTheme(data.profile.earnedTheme);
  applyPreferences(data.preferences);
}

function renderAccount() {
  $('loggedOut').hidden = loggedIn();
  $('loggedIn').hidden = !loggedIn();
  if (!loggedIn()) return;
  const p = session.profile;
  $('whoName').textContent = session.user.username;
  $('charmsOut').textContent = p.magicBalance;
  $('chapterOut').textContent = p.storyChapter;
  $('themeOut').textContent = p.earnedTheme === 'golden' ? 'Golden' : 'Workshop';
  $('themeReasonOut').textContent = p.themeReason
    ? `Theme rule input: ${p.themeReason}. (Pick "Auto" to see an earned Golden theme.)`
    : 'Beat par time without hints to earn the Golden theme.';
}

async function authenticate(endpoint) {
  const form = $('authForm');
  if (!form.reportValidity()) return;
  const body = { username: $('username').value.trim(), password: $('password').value };
  setMsg('authStatus', 'Contacting the workshop…');
  const r = await api(endpoint, { method: 'POST', body });
  if (!r.ok) {
    setMsg('authStatus', errorText(r), 'error');
    return;
  }
  $('password').value = '';
  await refreshMe();
  setMsg('authStatus', `Welcome, ${r.data.user.username}!`, 'success');
  if (game.status === 'ready' || game.status === 'playing') {
    setSave('This board was started before you logged in, so it is visit-only. Shuffle a new board to save results.');
  } else {
    setSave('Logged in. Shuffle a board and your result will be saved.');
  }
  loadAnalytics();
}

async function logout() {
  await api('auth_logout.php', { method: 'POST', body: {} });
  session.user = null;
  session.profile = null;
  run.token++;
  run.runId = null;
  run.puzzleId = null;
  run.promise = null;
  syncFromServer({ charms: 0 });
  setEarnedTheme('workshop');
  renderAccount();
  renderGifts();
  renderStory();
  setMsg('authStatus', 'Logged out.');
  setSave('Logged out: results are visit-only until you log in again.');
}

// ------------------------------------------------------------------ preferences

function applyPreferences(prefs) {
  applyingPrefs = true;
  const set = (id, value) => {
    const el = $(id);
    if (el.value !== String(value)) {
      el.value = String(value);
      el.dispatchEvent(new Event('change'));
    }
  };
  set('colorScheme', prefs.colorScheme);
  set('imageMode', prefs.imageMode);
  if (game.status === 'idle') set('boardSize', prefs.boardSize);  // never wipe a run in progress
  applyingPrefs = false;
}

async function savePreferences() {
  if (!loggedIn() || applyingPrefs) return;
  const r = await api('preferences_save.php', {
    method: 'POST',
    body: {
      colorScheme: $('colorScheme').value,
      imageMode: $('imageMode').value,
      boardSize: Number($('boardSize').value),
      soundOn: $('soundBtn').getAttribute('aria-pressed') === 'true',
    },
  });
  if (!r.ok) setMsg('authStatus', `Preferences not saved: ${r.error.message}`, 'error');
}

// ================================================================== runs

function startServerRun(body) {
  const token = ++run.token;
  run.runId = null;
  if (!body.puzzleId) run.puzzleId = null;
  setSave('Registering this run with the server…');
  run.promise = api('runs_start.php', { method: 'POST', body }).then((r) => {
    if (token !== run.token) return r;               // a newer run replaced this one
    if (r.ok) {
      run.runId = r.data.runId;
      run.puzzleId = r.data.puzzleId;
      syncFromServer({ hintsLeft: r.data.hintsLeft, charms: r.data.magicBalance });
      setSave(`Run #${r.data.runId} registered. When you finish, the server will verify and save it.`, 'success');
    } else {
      setSave(`Run not registered: ${errorText(r)} This run is visit-only.`, 'error');
    }
    return r;
  });
}

document.addEventListener('puzzle:started', (e) => {
  if (!loggedIn()) {
    run.token++;
    run.runId = null;
    run.puzzleId = null;
    setSave('Not logged in: this run is visit-only and will not be saved.');
    return;
  }
  const d = e.detail;
  startServerRun({
    size: d.size,
    difficulty: d.difficulty,
    imageMode: d.mode,
    tiles: d.tiles,
    generatorSteps: d.measure.generatorSteps,
    optimalLength: d.measure.optimalLength,
  });
});

/** Reset = a fresh server run on the same stored puzzle (new hint allowance, no completion). */
document.addEventListener('puzzle:reset', () => {
  if (loggedIn() && run.puzzleId) startServerRun({ puzzleId: run.puzzleId });
});

document.addEventListener('puzzle:solved', (e) => saveResult(e.detail));

async function saveResult(d) {
  if (!loggedIn()) {
    keepVisitOnly(d, 'Not logged in');
    setSave('Solved, but you are not logged in, so this result is visit-only (NOT saved).');
    return;
  }
  const token = run.token;
  if (run.promise) await run.promise;
  if (token !== run.token) return;
  if (!run.runId) {
    keepVisitOnly(d, 'Run was never registered with the server');
    setSave('This result was NOT saved because the run was not registered. It is listed under "This visit only".', 'error');
    return;
  }

  setSave('Saving your result to MySQL…');
  const runId = run.runId;
  const r = await api('scores_save.php', {
    method: 'POST',
    body: { runId, moves: d.moveLog, seconds: d.seconds },
  });
  if (!r.ok) {
    keepVisitOnly(d, r.error.message);
    setSave(`NOT saved (${r.kind}): ${errorText(r)} It is listed under "This visit only".`, 'error');
    return;
  }

  run.runId = null;                                   // this run is now completed on the server
  const s = r.data;
  const parts = [`Saved to MySQL as score #${s.scoreId} (run #${runId}, ${s.assisted ? 'assisted' : 'unassisted'}).`];
  parts.push(`Theme: ${s.theme === 'golden' ? 'Golden earned' : 'Workshop'} (${s.themeReason}).`);
  if (s.charmEarned) parts.push(`+1 snowflake charm (now ${s.magicBalance}).`);
  if (s.newGifts.length) parts.push(`New gift${s.newGifts.length > 1 ? 's' : ''}: ${s.newGifts.map((g) => `${g.icon} ${g.name}`).join(', ')}.`);
  if (s.storyUnlocked) parts.push(`Story chapter ${s.storyChapter} unlocked!`);
  setSave(parts.join(' '), 'success');

  await refreshMe();
  $('lbSize').value = String(d.size);
  $('lbDifficulty').value = d.difficulty;
  $('lbAssisted').value = s.assisted ? '1' : '0';
  loadScores();
  loadAnalytics();
}

function keepVisitOnly(d, why) {
  visitResults.push({ size: d.size, moves: d.moves, seconds: d.seconds, hints: d.hintsUsed, why });
  fillTable('visitBody',
    visitResults.map((v) => [`${v.size} × ${v.size}`, v.moves, fmtTime(v.seconds), v.hints, v.why]),
    'None.', 5);
}

// ------------------------------------------------------------------ hints (server-owned allowance)

setHintAuthorizer(async () => {
  const local = () => (game.hintsLeft > 0
    ? { ok: true, hintsLeft: game.hintsLeft - 1, note: 'Visit-only hint: this run is not on the server.' }
    : { ok: false, message: 'No magic hints left for this run.' });

  if (!loggedIn()) return local();
  if (run.promise) await run.promise;
  if (!run.runId) return local();

  const r = await api('hint_use.php', { method: 'POST', body: { runId: run.runId } });
  if (!r.ok) return { ok: false, message: errorText(r) };
  session.profile.magicBalance = r.data.magicBalance;
  renderAccount();
  return {
    ok: true,
    hintsLeft: r.data.hintsLeft,
    charms: r.data.magicBalance,
    note: r.data.source === 'charm' ? 'Spent 1 snowflake charm.' : 'Server allowance updated.',
  };
});

// ------------------------------------------------------------------ algorithm lab -> MySQL

document.addEventListener('algorithm:run', async (e) => {
  const d = e.detail;
  const append = (text) => { $('labStatus').textContent += ` ${text}`; };
  if (!loggedIn() || !run.puzzleId || String(d.tiles) !== String(game.startTiles)) {
    append('Not saved: log in and shuffle a board first to store measurements.');
    return;
  }
  const r = await api('algorithm_save.php', {
    method: 'POST',
    body: {
      puzzleId: run.puzzleId,
      runs: d.results.map((x) => ({
        algorithm: x.algorithm, budget: x.budget, statesExpanded: x.statesExpanded,
        maxFrontier: x.maxFrontier, elapsedMs: x.elapsedMs, status: x.status,
        solutionLength: x.solutionLength, path: x.path,
      })),
    },
  });
  append(r.ok ? `Saved ${r.data.saved} measurements to MySQL (puzzle #${run.puzzleId}).` : `NOT saved: ${errorText(r)}`);
  if (r.ok) loadAnalytics();
});

// ================================================================== leaderboard

async function loadScores() {
  const q = `size=${$('lbSize').value}&difficulty=${$('lbDifficulty').value}&assisted=${$('lbAssisted').value}&limit=10`;
  setMsg('lbStatus', 'Loading scores from MySQL…');
  const r = await api(`scores_list.php?${q}`);
  if (!r.ok) {
    fillTable('scoresBody', [], 'Server leaderboard unavailable.', 6);
    setMsg('lbStatus', `Server leaderboard unavailable: ${r.error.message} Results from this visit are shown below and are NOT saved.`, 'error');
    return;
  }
  const g = r.data.group;
  fillTable('scoresBody',
    r.data.scores.map((s) => [s.rank, s.player, s.moves, fmtTime(s.seconds), s.imageMode, s.finishedAt]),
    'No saved scores in this group yet.', 6);
  $('scoresCaption').textContent =
    `Saved MySQL scores: ${g.size} × ${g.size}, ${g.difficulty}, ${g.assisted ? 'assisted' : 'unassisted'}`;
  setMsg('lbStatus', `Loaded ${r.data.scores.length} saved score(s) from MySQL.`);
}

// ================================================================== gifts & story

function renderGifts() {
  const list = $('giftList');
  list.innerHTML = '';
  if (!loggedIn()) {
    list.innerHTML = '<li>Log in to see your gifts.</li>';
    return;
  }
  session.gifts.forEach((g) => {
    const li = document.createElement('li');
    li.className = g.earnedAt ? 'earned' : 'locked';
    li.innerHTML = '<span class="icon" aria-hidden="true"></span><strong></strong><br><span class="hint-text"></span>';
    li.querySelector('.icon').textContent = g.icon;
    li.querySelector('strong').textContent = g.name;
    li.querySelector('.hint-text').textContent = g.earnedAt ? `Earned ${g.earnedAt}` : `Locked: ${g.rule}`;
    list.appendChild(li);
  });
}

function renderStory() {
  const list = $('chapterList');
  list.innerHTML = '';
  $('storyText').textContent = '';
  if (!loggedIn()) {
    $('storyNext').textContent = 'Log in to follow the story.';
    return;
  }
  const st = session.story;
  $('storyNext').textContent = st.next
    ? `Unlocked: chapter ${st.unlockedChapter}. Next: ${st.next.text}`
    : 'Every chapter is unlocked. Merry Christmas!';
  st.chapters.forEach((c) => {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = c.unlocked ? `Read: ${c.title}` : `Chapter ${c.chapter} (wrapped). Try to open`;
    btn.addEventListener('click', () => readChapter(c.chapter));
    li.appendChild(btn);
    list.appendChild(li);
  });
}

async function readChapter(n) {
  const out = $('storyText');
  const r = await api(`story_read.php?chapter=${n}`);
  out.innerHTML = '';
  if (r.ok) {
    const h = document.createElement('h3');
    h.textContent = `Chapter ${r.data.chapter}: ${r.data.title}`;
    const p = document.createElement('p');
    p.textContent = r.data.text;
    out.append(h, p);
  } else {
    const p = document.createElement('p');
    const unlocked = r.error.fields ? r.error.fields.unlockedChapter : '?';
    p.textContent = `${r.error.message} Your progress is unchanged (chapter ${unlocked} unlocked).`;
    out.append(p);
  }
}

// ================================================================== analytics

async function loadAnalytics() {
  const r = await api('analytics_list.php');
  if (!r.ok) {
    $('pictureOut').textContent = `Analytics unavailable: ${r.error.message}`;
    return;
  }
  const d = r.data;
  fillTable('algoBody', d.algorithms.map((a) => [
    `${a.size} × ${a.size}`, { bfs: 'BFS', dfs: 'DFS', astar: 'A*' }[a.algorithm], a.n, a.solved, a.cutoffs,
    a.avgExpanded, a.avgMs, a.avgSolutionLength ?? '— (none solved)',
  ]), 'No algorithm runs saved yet.', 8);
  fillTable('puzzleBody', d.puzzles.map((p) => [
    `${p.size} × ${p.size}`, p.difficulty, p.runs, p.completed, p.abandoned,
    p.assistedShare ?? '—', p.avgMoves, p.avgSeconds,
  ]), 'No runs saved yet.', 8);
  const pics = d.pictures.map((p) => `${p.imageMode}: ${p.runs}`).join(', ');
  const me = d.me ? ` You: ${d.me.completed} completed run(s), avg ${d.me.avgMoves ?? '—'} moves, avg ${d.me.avgSeconds ?? '—'} s.` : '';
  $('pictureOut').textContent = `Picture popularity (runs started): ${pics || 'none yet'}.${me}`;
  if (d.me) $('completedOut').textContent = d.me.completed;
}

// ================================================================== wiring

function init() {
  $('authForm').addEventListener('submit', (e) => { e.preventDefault(); authenticate('auth_login.php'); });
  $('registerBtn').addEventListener('click', () => authenticate('auth_register.php'));
  $('logoutBtn').addEventListener('click', logout);
  $('scoreFilter').addEventListener('submit', (e) => { e.preventDefault(); loadScores(); });
  $('analyticsBtn').addEventListener('click', loadAnalytics);
  ['colorScheme', 'imageMode', 'boardSize'].forEach((id) => $(id).addEventListener('change', savePreferences));
  $('soundBtn').addEventListener('click', savePreferences);

  refreshMe();
  loadScores();
  loadAnalytics();
}

init();
