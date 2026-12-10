<?php
/**
 * POST api/hint_use.php   { "runId": 41 }          (login required)
 * Holiday magic power-up. The SERVER owns the allowance:
 *   1. use one of the run's free hints (HINTS_PER_RUN, reset every run), else
 *   2. spend one banked snowflake charm (earned by unassisted wins), else
 *   3. 409 no_magic_left  -> nothing changes.
 * 200: { ok, data: { hintsLeft, magicBalance, source: "allowance"|"charm" } }
 */
require_once __DIR__ . '/helpers.php';
require_method('POST');
$userId = require_user();

$v = new Validator(read_json_body());
$runId = $v->int('runId', 1, PHP_INT_MAX);
$v->check();

$db = db();
$db->begin_transaction();
try {
    // Lock the run and profile rows so two quick clicks cannot spend the same hint.
    $stmt = $db->prepare('SELECT status, hints_left FROM game_runs WHERE id = ? AND user_id = ? FOR UPDATE');
    $stmt->bind_param('ii', $runId, $userId);
    $stmt->execute();
    $run = $stmt->get_result()->fetch_assoc();
    if (!$run) {
        $db->rollback();
        fail(404, 'run_not_found', 'That run does not exist.');
    }
    if ($run['status'] !== 'active') {
        $db->rollback();
        fail(409, 'run_not_active', 'Hints can only be used during an active run.');
    }

    $stmt = $db->prepare('SELECT magic_balance FROM profiles WHERE user_id = ? FOR UPDATE');
    $stmt->bind_param('i', $userId);
    $stmt->execute();
    $magic = (int)$stmt->get_result()->fetch_assoc()['magic_balance'];
    $hintsLeft = (int)$run['hints_left'];

    if ($hintsLeft > 0) {
        $source = 'allowance';
        $hintsLeft--;
        $stmt = $db->prepare('UPDATE game_runs SET hints_left = hints_left - 1, hints_used = hints_used + 1 WHERE id = ?');
        $stmt->bind_param('i', $runId);
        $stmt->execute();
    } elseif ($magic > 0) {
        $source = 'charm';
        $magic--;
        $stmt = $db->prepare('UPDATE game_runs SET hints_used = hints_used + 1 WHERE id = ?');
        $stmt->bind_param('i', $runId);
        $stmt->execute();
        $stmt = $db->prepare('UPDATE profiles SET magic_balance = magic_balance - 1 WHERE user_id = ?');
        $stmt->bind_param('i', $userId);
        $stmt->execute();
        $stmt = $db->prepare("INSERT INTO magic_events (user_id, run_id, delta, reason) VALUES (?, ?, -1, 'spent_on_hint')");
        $stmt->bind_param('ii', $userId, $runId);
        $stmt->execute();
    } else {
        $db->rollback();
        fail(409, 'no_magic_left', 'No hints or snowflake charms left. Win a puzzle without hints to earn a charm.');
    }
    $db->commit();
} catch (mysqli_sql_exception $e) {
    $db->rollback();
    throw $e;
}

log_event($userId, 'hint_used', "run=$runId source=$source");
send_json(200, ['hintsLeft' => $hintsLeft, 'magicBalance' => $magic, 'source' => $source]);
