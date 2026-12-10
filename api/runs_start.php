<?php
/**
 * POST api/runs_start.php                       (login required)
 * New puzzle:  { "size": 4, "difficulty": "medium", "imageMode": "elf",
 *                "tiles": [..16 ints..], "generatorSteps": 22, "optimalLength": 24|null }
 * Replay/Reset: { "puzzleId": 12 }   (restart a puzzle you generated)
 * 201: { ok, data: { runId, puzzleId, hintsLeft, magicBalance } }
 *
 * The server recomputes Manhattan distance and checks solvability itself.
 * Any other active run of this player is marked 'abandoned' (never completed).
 */
require_once __DIR__ . '/helpers.php';
require_method('POST');
$userId = require_user();

$body = read_json_body();
$v = new Validator($body);
$db = db();

if (array_key_exists('puzzleId', $body)) {
    $puzzleId = $v->int('puzzleId', 1, PHP_INT_MAX);
    $v->check();
    $stmt = $db->prepare('SELECT id FROM puzzle_configs WHERE id = ? AND created_by = ?');
    $stmt->bind_param('ii', $puzzleId, $userId);
    $stmt->execute();
    if (!$stmt->get_result()->fetch_assoc()) {
        fail(404, 'puzzle_not_found', 'That puzzle does not exist or is not yours.');
    }
    $newPuzzle = null;
} else {
    $size       = $v->enum('size', BOARD_SIZES);
    $difficulty = $v->enum('difficulty', DIFFICULTIES);
    $imageMode  = $v->enum('imageMode', IMAGE_MODES);
    $steps      = $v->int('generatorSteps', 0, 20000);
    $optimal    = $v->nullableInt('optimalLength', 0, 500);
    $tiles      = $size ? $v->intList('tiles', 0, $size * $size - 1, $size * $size) : null;
    $v->check();

    if (!is_valid_board($tiles, $size)) {
        fail(422, 'validation_failed', 'Board must contain every tile exactly once.', ['tiles' => 'not a valid board']);
    }
    if (!is_solvable_board($tiles, $size)) {
        fail(422, 'validation_failed', 'That board is not solvable.', ['tiles' => 'fails the parity check']);
    }
    if (is_solved_board($tiles)) {
        fail(422, 'validation_failed', 'A run cannot start on a solved board.', ['tiles' => 'already solved']);
    }
    $newPuzzle = [
        'size' => $size, 'difficulty' => $difficulty, 'imageMode' => $imageMode,
        'state' => implode(',', $tiles), 'manhattan' => manhattan_distance($tiles, $size),
        'steps' => $steps, 'optimal' => $optimal,
    ];
}

$db->begin_transaction();
try {
    $stmt = $db->prepare(
        "UPDATE game_runs SET status = 'abandoned', ended_at = NOW() WHERE user_id = ? AND status = 'active'"
    );
    $stmt->bind_param('i', $userId);
    $stmt->execute();

    if ($newPuzzle) {
        $stmt = $db->prepare(
            'INSERT INTO puzzle_configs
               (created_by, size, difficulty, image_mode, start_state, manhattan, optimal_length, generator_steps)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $stmt->bind_param(
            'iisssiii',
            $userId, $newPuzzle['size'], $newPuzzle['difficulty'], $newPuzzle['imageMode'],
            $newPuzzle['state'], $newPuzzle['manhattan'], $newPuzzle['optimal'], $newPuzzle['steps']
        );
        $stmt->execute();
        $puzzleId = $db->insert_id;
    }

    $hints = HINTS_PER_RUN;
    $stmt = $db->prepare('INSERT INTO game_runs (user_id, puzzle_id, hints_left) VALUES (?, ?, ?)');
    $stmt->bind_param('iii', $userId, $puzzleId, $hints);
    $stmt->execute();
    $runId = $db->insert_id;

    $db->commit();
} catch (Exception $e) {
    $db->rollback();
    throw $e;
}

$stmt = $db->prepare('SELECT magic_balance FROM profiles WHERE user_id = ?');
$stmt->bind_param('i', $userId);
$stmt->execute();
$magic = (int)$stmt->get_result()->fetch_assoc()['magic_balance'];

log_event($userId, 'run_start', $newPuzzle
    ? "size={$newPuzzle['size']} mode={$newPuzzle['imageMode']} diff={$newPuzzle['difficulty']}"
    : "restart puzzle=$puzzleId");

send_json(201, [
    'runId' => $runId, 'puzzleId' => $puzzleId,
    'hintsLeft' => HINTS_PER_RUN, 'magicBalance' => $magic,
]);
