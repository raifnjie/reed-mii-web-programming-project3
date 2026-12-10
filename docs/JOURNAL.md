# Development Journal: The Elf AI Workshop (Team Reedmii)

**Team:** Michael Tewabe, Raif Njie · **Version:** Elf AI Workshop · **Track:** Undergraduate

> **Assistance attribution.** The code in this repository was first produced by an AI assistant
> (Claude, Anthropic), working step by step at Raif Njie's direction. The course allows AI use. The team's job is to
> review, test, deploy on Codd and explain every part. Entries marked *(AI-assisted)* record what the assistant
> generated and how the team checked it. Entries marked *(Team)* are left for the team to write in their own words.

Dates marked `TODO` should be replaced with the real dates from your commit history.

---

## 1. Planning: proposal → rubric alignment *(AI-assisted)*  ·  Date: TODO

- We started from our proposal (Elf AI Workshop, undergraduate track).
- **Change from the proposal:** the proposal listed four features that differ from the rubric's four
  undergraduate G features. We built the rubric's set to follow the class requirements:
  - festive theme system
  - gift & reward system
  - holiday magic power-ups
  - Christmas story mode
- We kept the proposal's ownership split (Michael: JS/HTML/CSS/schema; Raif: PHP API/algorithms).
- **Decision:** plain ES modules with no build step or framework, so every file can be opened and explained.

## 2. Step 1: schema and API foundation *(AI-assisted)*  ·  Date: TODO

- Hand-wrote `database/schema.sql` with 11 InnoDB tables and no `CREATE DATABASE`/`USE` (it loads into
  the assigned Codd database). The rubric's integrity rules live in the database itself:
  - `UNIQUE(run_id)` on scores
  - `UNIQUE(user_id, gift_code)` on gifts
  - a CHECK that a cutoff stores no solution length
- `api/helpers.php`: one JSON envelope, one `fail()` for errors, and a `Validator` that rejects input and never coerces it.
- Credentials come only from environment variables or a git-ignored `api/config.local.php`.
- **Decision:** the DB-down demo uses an app-scoped flag file (`api/.simulate_db_down`), because the
  rules forbid stopping shared Codd services.
- **Fix:** the first version of the JSON-body check had an unclear operator-precedence condition. We rewrote it
  with an explicit `$isObject` variable so that JSON lists are rejected.

## 3. Step 2: game logic and algorithms *(AI-assisted)*  ·  Date: TODO

- `js/puzzle.js` is pure: `move()` returns a **new** state, or `null` when the move is rejected. Because of that, a rejected
  move cannot change the board or the move count.
- Parity rule: odd width → even inversions; even width → inversions + blank row counted from the bottom
  must be odd. Fixtures cover 40 boards across every size.
- `js/solver.js`:
  - BFS (FIFO queue)
  - DFS (depth-limited stack)
  - A\* (min-heap + Manhattan distance)
  - all three share one `report()` shape
  - a budget hit returns `status: 'cutoff'` with `path: null`
- **Failed approach:** our first agreement test compared BFS and A\* on a 4×4 board. BFS hit the
  200,000-state budget on a 28-move board, so the test failed. This was not a bug; BFS really is that expensive.
  We moved the agreement test to a tractable 3×3 **anchor board** (seed 2026) and kept the 4×4 result
  as evidence for the trade-off discussion.
- **Finding:** DFS (depth limit 40) almost always cuts off on 4×4, so the Lab reports it honestly as a cutoff.
- Difficulty generation uses legal moves only (so every board is solvable) and steers toward a Manhattan band per size.
  A\* proves the optimal length on 3×3/4×4.

## 4. Step 3: interface *(AI-assisted)*  ·  Date: TODO

- `js/app.js` owns the state, and every input goes through one path (`handleTileActivate`): click, Enter on a focused tile,
  or the arrow keys.
- Only movable tiles are Tab stops; one `role="status"` region announces moves and rejections.
- Moves use the FLIP animation technique, and it is turned off under `prefers-reduced-motion`.
- Audio is generated with Web Audio (no audio files) and starts only from a button press.
- **Bug found → fixed (genuine):** after shuffling a new board, the **Elf Algorithm Lab still showed the
  previous board's results**, which made the comparison misleading. Fix: `lab.js` clears its table on
  `puzzle:started`. *Candidate for D2 if the team reproduces it with commits.*
- **Bug found → fixed:** the button rows were squeezed into one grid column and stacked narrowly. Fix:
  `.button-row { grid-column: 1 / -1; }`.
- **Bug found → fixed:** long Lab table headers were clipped at 390px, so we let the headers wrap.
- **Misdiagnosis:** 10×10 screenshots showed blank tiles. We first suspected the background-position maths, but
  the cause was screenshot timing (the SVGs had not loaded yet). Fix: preload the three SVGs in `index.html`.

## 5. Step 4: connecting to the API *(AI-assisted)*  ·  Date: TODO

- `js/api.js` uses an 8s `AbortController` timeout and sorts failures into rejected / unavailable / server /
  timeout / network, so the user sees a specific message.
- `scores_save.php` replays the submitted moves on the **stored** start board before accepting a
  score, all inside one transaction that covers the run, score, theme, charm, story and gifts.
- The visit-only fallback lives in memory only (no localStorage), so it disappears on reload, as the
  rules require.
- **Fix:** a 503 on *read* endpoints said "nothing was saved". We changed it to "Nothing was read or saved."
- **Observation:** the first 503 took about 5.7s. This was only the cold start of `php -S`; later requests took about 10ms.

## 6. Step 5: tests and documentation *(AI-assisted)*  ·  Date: 2026-12-09

- `npm test` runs 16 Node tests plus 14 PHP checks, and all of them pass locally.
- **Regression pair:** `tests/regression.test.mjs` checks the invariant "a rejected move leaves the board and move count
  unchanged". It passes against the current `move()` and fails against `tests/fixtures/move_before_fix.mjs`.
  *Honesty note: that "before" file is a reconstructed mutating version, not a commit from our history. For D2 the team
  should show a real bug with its before/after commits (for example the Lab stale-results bug above).*
- **Fix:** `node --test tests/` does not work on Node 24, so we switched to the `tests/*.test.mjs` glob.
- **Fix:** empty status boxes showed as thin bars, so we added `.status:empty` to collapse them while keeping the live region
  in the DOM.
- `tests/api_test.sh` was dry-run without a database: the non-DB checks passed and the DB checks returned 503 as
  designed. **The full run must happen on Codd** (see §8).

## 7. D3 trade-off: measured comparison

Anchor board `[6,4,2,1,0,3,7,5,8]` (3×3, seed 2026), budget 200,000, DFS depth 20:

| Elf | States expanded | Solution | Notes |
|---|---|---|---|
| A\* | 10 | 10 (optimal) | Manhattan distance points the search straight at the goal |
| BFS | 350 | 10 (optimal) | optimal, but explores every shallower state |
| DFS | 16,002 | 20 (not optimal) | small memory (frontier 20), but wanders and returns a longer path |

On a 28-move 4×4 board, BFS cut off at 200,000 states (frontier ~191k) while A\* solved it in 737 expansions.
**Choice:** the hints and the difficulty proof use A\*. BFS and DFS stay in the Lab for comparison.

## 8. Still to do (team)

- [ ] Load `database/schema.sql` on Codd with the MySQL CLI, and create `api/config.local.php`.
- [ ] Run `bash tests/api_test.sh <Codd URL>` and paste the output into README §7.
- [ ] Record the `.simulate_db_down` failure and recovery demo.
- [ ] Commit in small steps to the team GitHub repo, and fill in the real dates above.
- [ ] Fill in the implementer column (README §8) and the answer-index timestamps (README §10).

## 9. Reflections *(Team)*

- **Michael:** TODO: what you reviewed or changed, what you learned, what you would do differently.
- **Raif:** TODO: same.
- **What we would improve:** for example, moving the searches into a Web Worker so a large BFS does not freeze the page.
