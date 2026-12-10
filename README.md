# The Elf AI Workshop: a vintage holiday Fifteen Puzzle

**CSC 4370 Web Programming · Project 3 · Winter 2026**
**Team Reedmii:** Michael Tewabe & Raif Njie
**Selected version:** The Elf AI Workshop (BFS, DFS, A\*, difficulty-targeted generation)
**Academic track:** Undergraduate (four-feature set)

| Required link | URL |
|---|---|
| Codd application | `TODO: https://codd.cs.gsu.edu/~<id>/reed-mii-project3/` |
| GitHub repository | `TODO` |
| Presentation video (`Project3_Reedmii_CSC4370`) | `TODO` |

---

## 1. Overview

A Fifteen Puzzle themed as a vintage holiday workshop (palette W12 *Vintage Wrapping Paper*).
Players slide picture tiles (Elf, Reindeer or Santa) into order on 3×3, 4×4, 6×6, 8×8 or 10×10 boards.
Three "elf" search algorithms (**BFS, DFS and A\***) generate boards at a measured difficulty, give hints, and
can be compared side by side in the **Elf Algorithm Lab**. Results, gifts, story progress and algorithm
measurements are stored in **MySQL on Codd** through a **PHP JSON API**.

![Desktop, day theme, Elf picture, 4×4, with Algorithm Lab](docs/screenshots/desktop-1440-day-elf-4x4.png)

| Night theme, Santa picture, Lab comparison (1440px) | Reindeer picture, 10×10 (390px) |
|---|---|
| ![Night theme](docs/screenshots/desktop-1440-night-santa-3x3-lab.png) | ![Mobile](docs/screenshots/mobile-390-reindeer-10x10.png) |

## 2. Features

| Area | What it does |
|---|---|
| Gameplay (B1–B4) | One blank; only tiles next to it move. Rejected moves change nothing. Timer starts on the first move; one move per legal action; exactly one saved completion per run. Reset restores the start board, timer, counters and hint allowance. |
| Board sizes (B3) | 3×3, 4×4 (default), 6×6, 8×8, 10×10. Changing size discards the run (no state leakage). |
| Picture modes (A1) | Three original SVG illustrations (`images/`), each with its own frame colour. Every tile keeps a readable number badge. |
| Elf generation (B5/C2) | Boards are built from **legal moves only** (always solvable), steering toward a target **Manhattan distance** band per size and difficulty. On 3×3/4×4, A\* also proves the optimal solution length. A seed reproduces any board. |
| Elf Algorithm Lab (C2/C3) | Runs BFS, DFS (depth-limited) and A\* on the run's starting board with a state budget. Shows result, states expanded, peak frontier, time and solution length. A budget hit is a **cutoff**, never a solution or a win. |
| Accessibility (A3) | Semantic landmarks and headings, labelled controls, skip link, visible focus, `role="status"` announcements, keyboard play (Tab to movable tiles + Enter, or arrow keys), reduced-motion support, 44px touch targets. |
| Responsive (A2) | Single column at 390px and two columns from 1000px. The board scales by container width; tables scroll in labelled, focusable regions. |
| Audio (A4) | Generated Web Audio bell soundscape that starts only from the "Start music" button, can stop, never auto-plays after reload, and changes tempo/key with puzzle complexity and algorithm results (minor key after a cutoff). |
| Festive theme system (G) | Auto theme = time of day (06:00–17:59 day). An **unassisted solve at or under par** (3×3 30s, 4×4 120s, 6×6 480s, 8×8 1200s, 10×10 2400s) earns the **Golden** theme. Server-decided and stored with its inputs in `profiles.theme_reason`. An explicit Day/Night choice takes precedence. |
| Gift & reward system (G) | Six gifts awarded by the server after verified completions. `UNIQUE(user_id, gift_code)` blocks duplicates; the inventory is read back from MySQL. |
| Holiday magic power-ups (G) | Magic hints: 3 free per run (reset each run), then banked **snowflake charms** (earned by unassisted wins, cap 5). The server owns the balance; exhaustion returns `409 no_magic_left`. |
| Christmas story mode (G) | Five chapters. Completing a board of the required size unlocks the next one. Progress is stored in `profiles.story_chapter`, and opening a locked chapter returns `403` with progress unchanged. |
| Persistence (D/E) | Prepared statements everywhere, transactions for multi-row writes, server-side replay of every submitted solution, leaderboard per size + difficulty + assisted group. |
| Failure handling (D3/F1) | 8s client timeout; distinct messages for rejected input, timeout, network failure and database failure. When the server cannot save, the result stays in a **visit-only** table (memory only; disappears on reload). |

## 3. Architecture & data flow

```
 index.html / css/style.css           (structure, themes, responsive layout)
        │ click / Enter / arrow key
        ▼
 js/app.js  handleTileActivate()  ── single input path; owns the `game` state object
        │ calls
        ▼
 js/puzzle.js  move(state, index) ── pure, no DOM; returns NEW state or null (rejected)
        │ render(): buildBoard / renderMove (FLIP animation) / announce()
        │ on solved: dispatches 'puzzle:solved' { moves, seconds, moveLog, ... }
        ▼
 js/online.js  saveResult() ─► js/api.js api() ─► POST api/scores_save.php
                                                     │ validate → lock run → replay moves on the
                                                     │ STORED board → one transaction:
                                                     ▼
                     MySQL: game_runs, scores, profiles, magic_events, user_gifts
                                                     │
 js/online.js  loadScores() ◄─ GET api/scores_list.php ◄─┘   (leaderboard re-rendered)

 js/solver.js (BFS / DFS / A* / generate) ─► js/lab.js ─► 'algorithm:run' ─► POST api/algorithm_save.php
                                                                         ─► algorithm_runs, solution_paths
```

**Responsibility boundaries.** `puzzle.js` and `solver.js` never touch the DOM, so they run under Node tests.
`app.js` is the only owner of client game state. `online.js` is the only module that talks to the API.
PHP never trusts the browser: it re-validates boards and replays moves before writing.

### Architecture anchor (Elf)

| Item | Value |
|---|---|
| Recorded board | 3×3, Medium, seed **2026** → `[6,4,2,1,0,3,7,5,8]` (blank in the centre) |
| State shape | `{ size: 3, tiles: number[9], moves: number }`, row-major, `0` = blank |
| Invariant | `tiles` is always a permutation with one blank, and a rejected move changes neither `tiles` nor `moves` |
| Enforcing function | `move()` in [js/puzzle.js](js/puzzle.js) (validates with `canMove`, returns a new object) |
| Example transition | click tile 4 (index 1) → `[6,0,2,1,4,3,7,5,8]`, moves 0 → 1; click tile 6 (corner) → rejected, unchanged |
| Event handler → state owner → validation → endpoint → table | `onBoardClick` → `game` in `app.js` → `P.move()` → `api/scores_save.php` (`replay_moves()`) → `scores` / `game_runs` |
| Shared tractable board | All three algorithms on the anchor board (budget 200,000, DFS depth 20): see §7 |
| Forced cutoff | Low budget on the same board (BFS/DFS 5, A\* 3; or type a small budget in the Lab): all report `cutoff`, `path: null`, `solutionLength: null`; `algorithm_save.php` rejects a cutoff that claims a solution (`422 cutoff_with_solution`) |

## 4. File structure

```
index.html              page markup (semantic sections, live regions)
css/style.css           W12 palette, day/night/golden themes, responsive + reduced motion
images/                 elf.svg, reindeer.svg, santa.svg (original artwork)
js/puzzle.js            pure board logic (moves, parity, seeded shuffle)
js/solver.js            BFS, DFS, A*, Manhattan heuristic, difficulty-targeted generation
js/app.js               state owner, rendering, input, timer, hints, themes
js/lab.js               Elf Algorithm Lab panel
js/audio.js             generated soundscape (Web Audio)
js/api.js               fetch wrapper: timeout + failure classification
js/online.js            account, runs, saving, leaderboard, gifts, story, analytics, visit-only fallback
api/                    PHP endpoints (see §5) + helpers.php, db.php, config.php, puzzle_lib.php
database/schema.sql     hand-written MySQL schema (11 tables)
tests/                  Node tests, PHP rule tests, Codd API test script, fixtures
docs/JOURNAL.md         development journal
```

## 5. API contract

All responses are JSON: success `{ "ok": true, "data": {...} }`, failure
`{ "ok": false, "error": { "code", "message", "fields"? } }`. POST bodies must be `application/json`.

| Method & path | Auth | Request | Success | Failures |
|---|---|---|---|---|
| `POST api/auth_register.php` | – | `username` (3–30, `[A-Za-z0-9_]`), `password` (8–72) | 201 `user` | 400 malformed, 409 `username_taken`, 422 |
| `POST api/auth_login.php` | – | `username`, `password` | 200 `user` | 401 `bad_credentials`, 422 |
| `POST api/auth_logout.php` | – | `{}` | 200 | – |
| `GET api/auth_me.php` | ✔ | – | 200 `user, profile, preferences, gifts, story, rules` | 401 |
| `POST api/preferences_save.php` | ✔ | `colorScheme`, `imageMode`, `boardSize`, `soundOn` | 200 | 401, 422 |
| `POST api/runs_start.php` | ✔ | new: `size, difficulty, imageMode, tiles[], generatorSteps, optimalLength\|null` · restart: `puzzleId` | 201 `runId, puzzleId, hintsLeft, magicBalance` | 404, 422 (invalid/unsolvable/solved board) |
| `POST api/hint_use.php` | ✔ | `runId` | 200 `hintsLeft, magicBalance, source` | 404, 409 `run_not_active` / `no_magic_left` |
| `POST api/scores_save.php` | ✔ | `runId`, `moves[]` (tile numbers), `seconds` | 201 `scoreId, theme, themeReason, newGifts[], magicBalance, charmEarned, storyChapter, storyUnlocked` | 400, 404, 409 `run_not_active`, 422 `invalid_solution` / `validation_failed` |
| `GET api/scores_list.php?size&difficulty&assisted&limit` | – | query | 200 `group, scores[]` | 422 |
| `POST api/algorithm_save.php` | ✔ | `puzzleId`, `runs[]` (1–3 results) | 201 `saved, algorithmRunIds` | 404, 422 `cutoff_with_solution` / `invalid_solution` |
| `GET api/analytics_list.php` | – | – | 200 `algorithms, puzzles, pictures, me` | – |
| `GET api/story_read.php?chapter=n` | ✔ | query | 200 `chapter, title, text` | 403 `chapter_locked`, 422 |

Any endpoint can return **503 `db_unavailable`** (nothing read or saved) or **500 `server_error`**
(details only in the server log, never in the response).

## 6. Database (Codd MySQL)

Hand-written in [database/schema.sql](database/schema.sql), with no `CREATE DATABASE`/`USE` statements:

| Requirement | Tables |
|---|---|
| Users, authentication, profiles, preferences | `users` (bcrypt hash), `profiles`, `preferences` |
| Game sessions | `game_runs` (status active/completed/abandoned, moves, seconds, hints) |
| Puzzle storage | `puzzle_configs` (start state, difficulty, measured Manhattan, proven optimal length), `solution_paths` |
| Leaderboard | `scores` (`UNIQUE(run_id)`; index on size, difficulty, assisted, moves, seconds, created_at) |
| Analytics | `algorithm_runs` (CHECK: cutoff ⇒ no solution length), `analytics_events`, `magic_events` |
| Gifts | `user_gifts` (`UNIQUE(user_id, gift_code)`) |

### Codd setup (reproducible)

1. Copy the project to your assigned Codd web directory (keep filename case).
2. Load the schema with the MySQL CLI **into your assigned database**:
   `mysql -u <assigned_user> -p <assigned_database> < database/schema.sql`
3. Configure the connection using the course method. Either set the environment variables
   `PUZZLE_DB_HOST`, `PUZZLE_DB_PORT`, `PUZZLE_DB_NAME`, `PUZZLE_DB_USER`, `PUZZLE_DB_PASS`, **or**
   copy `api/config.local.example.php` to `api/config.local.php` and fill in the assigned values.
   That file is git-ignored; never commit or record real credentials.
4. Verify that PHP has `mysqli` and `mbstring` (`php -m`).
5. Open the Codd URL, then run `bash tests/api_test.sh <Codd app URL>` and confirm rows with the CLI, e.g.
   `SELECT id, run_id, size, moves, seconds FROM scores ORDER BY id DESC LIMIT 5;`
6. **Failure demo (application-scoped):** `touch api/.simulate_db_down` → the app shows explicit
   "NOT saved" messages and visit-only results; `rm api/.simulate_db_down` → normal reads/writes resume.
   Shared Codd services are never stopped.

## 7. Tests & results

| Command | What it covers | Latest result (local, 2026-12-09) |
|---|---|---|
| `node --test tests/*.test.mjs` | legal move, invalid move unchanged, solved board, parity on 40 boards, shuffle solvability at all sizes, seed reproducibility, keyboard directions, BFS/DFS/A\* on the anchor, forced cutoff, A\* = BFS optimality, difficulty bands, regression (after) | **16/16 pass** |
| `php tests/php_lib_test.php` | server board validation, PHP↔JS parity agreement, move replay (incl. row wrap-around), theme threshold boundary (120s golden / 121s workshop), story requirements | **14/14 pass** |
| `REGRESSION_TARGET=before node --test tests/regression.test.mjs` | regression pair: same invariant test against the pre-fix `move()` | **fails as expected** (`board must be unchanged`) |
| `bash tests/api_test.sh <Codd URL>` | every endpoint against real MySQL: malformed JSON 400, invalid fields 422, unsolvable board 422, hint exhaustion 409, wrong solution 422, valid save 201, duplicate 409, cutoff-with-solution 422, locked chapter 403 | `TODO: run on Codd and paste the result` |

**Measured comparison on the anchor board** (`[6,4,2,1,0,3,7,5,8]`, budget 200,000, DFS depth 20, Chrome):

| Elf | Result | States expanded | Peak frontier | Time (ms) | Solution |
|---|---|---|---|---|---|
| BFS | solved | 350 | 211 | 1.3 | 10 moves (optimal) |
| DFS | solved | 16,002 | 20 | 30.2 | 20 moves (not optimal) |
| A\* | solved | 10 | 13 | 0.1 | 10 moves (optimal) |

On a 4×4 board needing 28 moves, BFS hit the 200,000-state cutoff (peak frontier 191,456) while A\* solved it in 737 expansions.

## 8. Feature evidence (five-check contract)

| Rubric / feature | Trigger | State owner & readback | Failure case | Test / artifact | Implementer & source |
|---|---|---|---|---|---|
| B1 legal moves | click / Enter / arrow | `game.board` in `app.js` | non-adjacent tile → unchanged board & count | `puzzle.test.mjs`, `regression.test.mjs` | TODO · `js/puzzle.js` `move()` |
| B2 solvable shuffle + reset | Shuffle / Reset | `game.startTiles`; `puzzle_configs.start_state` | unsolvable board → `runs_start` 422 | parity tests (JS+PHP), `api_test.sh` | TODO · `js/solver.js` `generate()` |
| C2 BFS/DFS/A\* | Run all three elves | `algorithm_runs` | low budget → cutoff, no solution stored | `solver.test.mjs`, `api_test.sh` | TODO · `js/solver.js`, `api/algorithm_save.php` |
| D1/E2 save & list | solving a board | `scores`, `game_runs` → leaderboard reload | wrong moves 422, duplicate 409 | `api_test.sh` | TODO · `api/scores_save.php`, `api/scores_list.php` |
| G theme system | solve under/over par | `profiles.earned_theme`, `theme_reason` | 121s on 4×4 → workshop | `php_lib_test.php` boundary | TODO · `api/puzzle_lib.php` `theme_for_result()` |
| G gifts | qualifying solve | `user_gifts` → Gift Inventory | repeat → no duplicate (`INSERT IGNORE` + UNIQUE) | `api_test.sh` + CLI query | TODO · `api/scores_save.php` |
| G magic power-ups | Magic hint | `game_runs.hints_left`, `profiles.magic_balance` | 4th hint → 409 `no_magic_left` | `api_test.sh` | TODO · `api/hint_use.php` |
| G story mode | completing the required size | `profiles.story_chapter` → Story panel | locked chapter → 403, progress unchanged | `api_test.sh` | TODO · `api/story_read.php` |
| F1 resilience | `api/.simulate_db_down` | visit-only table (memory) | 503 → "NOT saved", gone on reload | video timestamp TODO | TODO · `js/online.js`, `api/db.php` |

## 9. Known limitations (honest)

- Searches run on the browser's main thread; a 200,000-state BFS can pause the page for about half a second. A Web Worker would fix this.
- DFS almost never solves 4×4 or larger within budget, even with a depth limit. This is shown as a cutoff, not hidden.
- Hints on 6×6+ use a labelled greedy suggestion because bounded A\* cuts off; difficulty on 6×6+ is measured by Manhattan distance only (not proven optimal).
- The server rejects a reported time *longer* than the run has existed, but cannot prove a player did not report a *shorter* time.
- No password reset or login rate limiting. CSRF protection relies on SameSite=Lax cookies plus required JSON bodies.
- Visit-only results are intentionally not synchronised later (course rule).

## 10. Presentation answer index

Fill in timestamps after recording. Suggested split follows each member's ownership in the proposal.

| Speaker (level) | Question | Contribution / evidence | Source location | Timestamp |
|---|---|---|---|---|
| Michael (U) | CQ1-U Puzzle logic | anchor board, legal + rejected move, parity | `js/puzzle.js` | TODO |
| Raif (U) | CQ2-U Data flow | solve → payload → PHP → UI message | `js/online.js` `saveResult`, `api/scores_save.php` | TODO |
| Raif (U) | CQ3-U Persistence | prepared write + fresh Codd CLI read | `api/scores_save.php`, schema | TODO |
| Raif (U) | CQ4-U Validation | malformed JSON / wrong moves rejected, row unchanged | `api/helpers.php` `Validator` | TODO |
| Michael (U) | CQ5-U Accessibility | keyboard-only move, live region | `index.html`, `js/app.js` | TODO |
| Michael (U) | CQ6-U Responsive | 390px vs 1440px, reduced motion | `css/style.css` | TODO |
| Michael (U) | CQ7-U Planning | proposal → sprint → change | `docs/JOURNAL.md` | TODO |
| Michael (U) | CQ8-U Iteration | commit + regression pair | `tests/regression.test.mjs` | TODO |
| Raif (U) | CQ9-U Collaboration | handoff between JS events and API layer | `js/online.js` | TODO |
| Raif (U) | CQ10-U Architecture (Elf focus) | where the solver separates cutoff from solution | `js/solver.js` `report()`, `api/algorithm_save.php` | TODO |
| Raif (U) | CQ11-U Release | Codd setup + test script | README §6, `tests/api_test.sh` | TODO |
| Raif (U) | D1 Full feature trace | §3 diagram, live save + CLI read | as above | TODO |
| Michael (U) | D2 Bug & fix | real bug + commits + failing/passing test | journal entry | TODO |
| Raif (U) | D3 Trade-off | BFS vs A\* measurements (§7) | `js/solver.js` | TODO |
| Raif (U) | D4 Data integrity | duplicate completion 409 / DB-down fallback | `api/scores_save.php` | TODO |
| Michael (U) | D5 Fragile area | main-thread search → Web Worker plan | `js/lab.js` | TODO |

## 11. Contributions & assistance

Planned ownership (from the proposal): **Michael Tewabe**: JavaScript game logic, HTML/CSS interface, MySQL schema.
**Raif Njie**: PHP API layer, Elf algorithms, difficulty-targeted generation, stored solution paths.

**Assistance attribution:** the initial implementation of this repository was produced with an AI assistant
(Claude, Anthropic) directed by Raif Njie. Each team member reviewed, tested and is responsible for explaining
the code they present. See [docs/JOURNAL.md](docs/JOURNAL.md) for the dated log, verification performed,
and the changes made after review. `TODO (team): update the implementer column in §8 with final ownership.`
