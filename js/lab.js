/**
 * lab.js - Elf Algorithm Lab panel.
 * Author: Raif Njie (Team Reedmii)
 *
 * Runs BFS, DFS and A* on the SAME recorded starting board (game.startTiles),
 * shows measured results, and emits 'algorithm:run' so the API layer (Step 4)
 * can store each measurement in the algorithm_runs table.
 *
 * The lab never changes the player's board, move count, or run status:
 * a lab solution is analytics, not a win.
 */
import * as S from './solver.js';
import * as Sound from './audio.js';

const $ = (id) => document.getElementById(id);
const NAMES = { bfs: 'BFS', dfs: 'DFS', astar: 'A*' };
const MAX_BUDGET = 300000;

/** Lets the browser paint the "running" message before a blocking search. */
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 20));

export function initLab(game) {
  // A new board makes old measurements stale, so clear them.
  document.addEventListener('puzzle:started', (event) => {
    $('labBody').innerHTML = '<tr><td colspan="6">No runs on this board yet.</td></tr>';
    setStatus(`Ready: ${event.detail.size} × ${event.detail.size} starting board, seed ${event.detail.seed}.`);
  });

  $('labForm').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!game.startTiles) {
      setStatus('Shuffle a board first. The elves always use the run\'s starting board.', true);
      return;
    }

    const budget = Number($('budget').value);
    const depthLimit = Number($('depthLimit').value);
    if (!Number.isInteger(budget) || budget < 1 || budget > MAX_BUDGET) {
      setStatus(`Budget must be a whole number from 1 to ${MAX_BUDGET}.`, true);
      return;
    }
    if (!Number.isInteger(depthLimit) || depthLimit < 1 || depthLimit > 80) {
      setStatus('DFS depth limit must be a whole number from 1 to 80.', true);
      return;
    }

    const tiles = game.startTiles.slice();
    const size = game.size;
    const runBtn = $('labRunBtn');
    runBtn.disabled = true;

    const results = [];
    for (const algo of ['bfs', 'dfs', 'astar']) {
      setStatus(`${NAMES[algo]} elf is searching…`);
      await nextFrame();
      let r;
      if (algo === 'bfs') r = S.bfs(tiles, size, budget);
      else if (algo === 'dfs') r = S.dfs(tiles, size, budget, depthLimit);
      else r = S.astar(tiles, size, budget);
      results.push(r);
      renderTable(results, budget);
    }
    runBtn.disabled = false;

    const cutoffs = results.filter((r) => r.status === 'cutoff').length;
    const busiest = Math.max(...results.map((r) => r.statesExpanded));
    Sound.setMood({ intensity: busiest / budget, tense: cutoffs > 0 });

    setStatus(
      `Done on ${size} × ${size} board [${tiles.join(',')}]. ` +
      `${3 - cutoffs} solved, ${cutoffs} cut off. Cutoffs are recorded as cutoffs, never as solutions.`
    );
    document.dispatchEvent(new CustomEvent('algorithm:run', {
      detail: { size, tiles, budget, depthLimit, results },
    }));
  });
}

function renderTable(results, budget) {
  const body = $('labBody');
  body.innerHTML = '';
  const most = Math.max(1, ...results.map((r) => r.statesExpanded));
  for (const r of results) {
    const tr = document.createElement('tr');
    const solved = r.status === 'solved';
    const reason = r.cutoffReason === 'depth'
      ? `depth limit ${r.depthLimit} reached`
      : (r.cutoffReason === 'exhausted' ? 'search space exhausted' : `budget ${budget} reached`);
    const pct = Math.max(2, Math.round((r.statesExpanded / most) * 100));
    tr.innerHTML = `
      <th scope="row">${NAMES[r.algorithm]}</th>
      <td class="${solved ? 'ok' : 'cut'}">${solved ? 'Solved' : `Cutoff: ${reason}`}</td>
      <td><span class="bar" style="width:${pct}%" aria-hidden="true"></span>${r.statesExpanded.toLocaleString()}</td>
      <td>${r.maxFrontier.toLocaleString()}</td>
      <td>${r.elapsedMs}</td>
      <td>${solved ? `${r.solutionLength} moves` : '— (no solution)'}</td>`;
    body.appendChild(tr);
  }
}

function setStatus(message, isError = false) {
  const el = $('labStatus');
  el.textContent = message;
  el.classList.toggle('error', isError);
}
