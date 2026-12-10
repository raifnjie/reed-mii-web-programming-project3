<?php
/**
 * POST api/algorithm_save.php                                  (login required)
 * Body: { "puzzleId": 12, "runs": [
 *   { "algorithm": "astar", "budget": 200000, "statesExpanded": 37, "maxFrontier": 49,
 *     "elapsedMs": 0.42, "status": "solved", "solutionLength": 21, "path": [..tile numbers..] },
 *   { "algorithm": "bfs", ..., "status": "cutoff", "solutionLength": null, "path": null } ] }
 *
 * Rules (rubric C2/C3 + Elf anchor):
 *  - a 'cutoff' MUST have solutionLength null and path null -> stored as a cutoff only
 *  - a 'solved' path is replayed on the stored board; it must really solve it
 *  - solved paths go to solution_paths (shortest kept); cutoffs never do
 *  - nothing here touches game_runs or scores: a solver result is never a win
 * 201: { ok, data: { saved: n, algorithmRunIds: [...] } }
 */
require_once __DIR__ . '/helpers.php';
require_method('POST');
$userId = require_user();

$body = read_json_body(400000);
$v = new Validator($body);
$puzzleId = $v->int('puzzleId', 1, PHP_INT_MAX);
$v->check();
if (!isset($body['runs']) || !is_array($body['runs']) || count($body['runs']) < 1 || count($body['runs']) > 3) {
    fail(422, 'validation_failed', 'runs must be an array of 1 to 3 results.', ['runs' => 'invalid']);
}

$db = db();
$stmt = $db->prepare('SELECT size, start_state FROM puzzle_configs WHERE id = ? AND created_by = ?');
$stmt->bind_param('ii', $puzzleId, $userId);
$stmt->execute();
$puzzle = $stmt->get_result()->fetch_assoc();
if (!$puzzle) {
    fail(404, 'puzzle_not_found', 'That puzzle does not exist or is not yours.');
}
$size = (int)$puzzle['size'];
$start = parse_board($puzzle['start_state']);

// Validate every run before writing anything.
$clean = [];
foreach ($body['runs'] as $i => $run) {
    if (!is_array($run)) {
        fail(422, 'validation_failed', "runs[$i] must be an object.");
    }
    $r = new Validator($run);
    $item = [
        'algorithm' => $r->enum('algorithm', ['bfs', 'dfs', 'astar']),
        'budget'    => $r->int('budget', 1, 300000),
        'expanded'  => $r->int('statesExpanded', 0, 300000),
        'frontier'  => $r->int('maxFrontier', 0, 5000000),
        'ms'        => $r->number('elapsedMs', 0, 600000),
        'status'    => $r->enum('status', ['solved', 'cutoff']),
        'length'    => $r->nullableInt('solutionLength', 0, 5000),
    ];
    if ($r->errors) {
        fail(422, 'validation_failed', "runs[$i] has invalid fields.", $r->errors);
    }
    $path = array_key_exists('path', $run) ? $run['path'] : null;

    if ($item['status'] === 'cutoff') {
        if ($item['length'] !== null || $path !== null) {
            fail(422, 'cutoff_with_solution', "runs[$i] is a cutoff, so it cannot include a solution.");
        }
    } else {
        $p = (new Validator(['path' => $path]));
        $path = $p->intList('path', 1, $size * $size - 1, 5000);
        if ($p->errors || count($path) !== $item['length']) {
            fail(422, 'validation_failed', "runs[$i] path must list exactly solutionLength tile numbers.");
        }
        $final = replay_moves($start, $size, $path);
        if ($final === null || !is_solved_board($final)) {
            fail(422, 'invalid_solution', "runs[$i] path does not solve the stored board.");
        }
    }
    $item['path'] = $path;
    $clean[] = $item;
}

$ids = [];
$db->begin_transaction();
try {
    $insertRun = $db->prepare(
        'INSERT INTO algorithm_runs
           (puzzle_id, user_id, algorithm, budget, states_expanded, max_frontier, elapsed_ms, status, solution_length)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $insertPath = $db->prepare(
        'INSERT INTO solution_paths (puzzle_id, algorithm, path, length) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE path = IF(VALUES(length) < length, VALUES(path), path),
                                 length = LEAST(length, VALUES(length))'
    );
    foreach ($clean as $c) {
        $insertRun->bind_param('iisiiidsi', $puzzleId, $userId, $c['algorithm'], $c['budget'],
            $c['expanded'], $c['frontier'], $c['ms'], $c['status'], $c['length']);
        $insertRun->execute();
        $ids[] = $db->insert_id;

        if ($c['status'] === 'solved') {
            $pathText = implode(',', $c['path']);
            $insertPath->bind_param('issi', $puzzleId, $c['algorithm'], $pathText, $c['length']);
            $insertPath->execute();
            if ($c['algorithm'] === 'astar') {   // A* with Manhattan is optimal
                $stmt = $db->prepare('UPDATE puzzle_configs SET optimal_length = ? WHERE id = ? AND optimal_length IS NULL');
                $stmt->bind_param('ii', $c['length'], $puzzleId);
                $stmt->execute();
            }
        }
    }
    $db->commit();
} catch (mysqli_sql_exception $e) {
    $db->rollback();
    throw $e;
}

send_json(201, ['saved' => count($ids), 'algorithmRunIds' => $ids]);
