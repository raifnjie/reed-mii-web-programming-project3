<?php
/**
 * GET api/analytics_list.php
 * Honest analytics computed from real MySQL rows (every group shows its sample size n).
 * 200: { ok, data: {
 *   algorithms: [ { size, algorithm, n, solved, cutoffs, avgExpanded, avgMs, avgFrontier, avgSolutionLength } ],
 *   puzzles:    [ { size, difficulty, runs, completed, abandoned, assistedShare, avgMoves, avgSeconds } ],
 *   pictures:   [ { imageMode, runs } ],
 *   me: { completed, avgMoves, avgSeconds } | null } }
 * Units: ms = milliseconds in the browser, seconds = player time, expanded = states.
 * avgSolutionLength only averages SOLVED runs (cutoffs have no length).
 */
require_once __DIR__ . '/helpers.php';
require_method('GET');

function fetch_all_rows($sql, $types = '', $params = [])
{
    $stmt = db()->prepare($sql);
    if ($types) {
        $stmt->bind_param($types, ...$params);
    }
    $stmt->execute();
    return $stmt->get_result()->fetch_all(MYSQLI_ASSOC);
}

$algorithms = fetch_all_rows(
    "SELECT p.size, a.algorithm, COUNT(*) AS n,
            SUM(a.status = 'solved') AS solved, SUM(a.status = 'cutoff') AS cutoffs,
            ROUND(AVG(a.states_expanded)) AS avgExpanded, ROUND(AVG(a.elapsed_ms), 2) AS avgMs,
            ROUND(AVG(a.max_frontier)) AS avgFrontier, ROUND(AVG(a.solution_length), 1) AS avgSolutionLength
       FROM algorithm_runs a JOIN puzzle_configs p ON p.id = a.puzzle_id
      GROUP BY p.size, a.algorithm
      ORDER BY p.size, FIELD(a.algorithm, 'bfs', 'dfs', 'astar')"
);

$puzzles = fetch_all_rows(
    "SELECT p.size, p.difficulty, COUNT(*) AS runs,
            SUM(r.status = 'completed') AS completed, SUM(r.status = 'abandoned') AS abandoned,
            ROUND(AVG(CASE WHEN r.status = 'completed' THEN r.hints_used > 0 END) * 100) AS assistedShare,
            ROUND(AVG(r.moves), 1) AS avgMoves, ROUND(AVG(r.seconds), 1) AS avgSeconds
       FROM game_runs r JOIN puzzle_configs p ON p.id = r.puzzle_id
      GROUP BY p.size, p.difficulty
      ORDER BY p.size, FIELD(p.difficulty, 'easy', 'medium', 'hard')"
);

$pictures = fetch_all_rows(
    "SELECT p.image_mode AS imageMode, COUNT(*) AS runs
       FROM game_runs r JOIN puzzle_configs p ON p.id = r.puzzle_id
      GROUP BY p.image_mode ORDER BY runs DESC"
);

start_session();
$me = null;
if (!empty($_SESSION['user_id'])) {
    $uid = (int)$_SESSION['user_id'];
    $rows = fetch_all_rows(
        "SELECT COUNT(*) AS completed, ROUND(AVG(moves), 1) AS avgMoves, ROUND(AVG(seconds), 1) AS avgSeconds
           FROM game_runs WHERE user_id = ? AND status = 'completed'",
        'i', [$uid]
    );
    $me = $rows[0];
}

send_json(200, ['algorithms' => $algorithms, 'puzzles' => $puzzles, 'pictures' => $pictures, 'me' => $me]);
