<?php
/**
 * POST api/scores_save.php                                   (login required)
 * Body: { "runId": 41, "moves": [15, 11, 7, ...], "seconds": 63 }
 *   moves = tile numbers in the order the player moved them
 *
 * Validation order:
 *   1. JSON shape and types (422)       2. run exists and is yours (404)
 *   3. run still active (409, blocks duplicate completions)
 *   4. replaying the moves on the STORED board must end solved (422)
 *   5. seconds cannot exceed real server time since the run started (422)
 *
 * One transaction then writes: game_runs (completed), scores, profile theme,
 * magic charm, gifts and story chapter. If anything fails, all of it rolls back.
 *
 * 201: { ok, data: { scoreId, moves, seconds, assisted, theme, themeReason,
 *                    newGifts: [...], magicBalance, charmEarned, storyChapter, storyUnlocked } }
 */
require_once __DIR__ . '/helpers.php';
require_method('POST');
$userId = require_user();

$v = new Validator(read_json_body(400000));
$runId   = $v->int('runId', 1, PHP_INT_MAX);
$moves   = $v->intList('moves', 1, 99, 50000);
$seconds = $v->int('seconds', 0, 86400);
$v->check();
if (count($moves) === 0) {
    fail(422, 'validation_failed', 'A completed run needs at least one move.', ['moves' => 'empty']);
}

$db = db();
$db->begin_transaction();
try {
    $stmt = $db->prepare(
        'SELECT r.status, r.hints_used, TIMESTAMPDIFF(SECOND, r.started_at, NOW()) AS elapsed,
                p.size, p.difficulty, p.image_mode, p.start_state
           FROM game_runs r JOIN puzzle_configs p ON p.id = r.puzzle_id
          WHERE r.id = ? AND r.user_id = ?
          FOR UPDATE'
    );
    $stmt->bind_param('ii', $runId, $userId);
    $stmt->execute();
    $run = $stmt->get_result()->fetch_assoc();

    if (!$run) {
        $db->rollback();
        fail(404, 'run_not_found', 'That run does not exist.');
    }
    if ($run['status'] !== 'active') {
        $db->rollback();
        fail(409, 'run_not_active', 'This run was already completed or abandoned. Nothing new was saved.');
    }

    $size = (int)$run['size'];
    $final = replay_moves(parse_board($run['start_state']), $size, $moves);
    if ($final === null || !is_solved_board($final)) {
        $db->rollback();
        fail(422, 'invalid_solution', 'Those moves do not solve this board. Nothing was saved.', ['moves' => 'replay failed']);
    }
    if ($seconds > (int)$run['elapsed'] + 5) {
        $db->rollback();
        fail(422, 'validation_failed', 'Reported time is longer than the run has existed.', ['seconds' => 'exceeds server time']);
    }

    $moveCount = count($moves);
    $assisted = (int)$run['hints_used'] > 0;
    $assistedInt = $assisted ? 1 : 0;

    // 1) complete the run
    $stmt = $db->prepare("UPDATE game_runs SET status = 'completed', moves = ?, seconds = ?, ended_at = NOW() WHERE id = ?");
    $stmt->bind_param('iii', $moveCount, $seconds, $runId);
    $stmt->execute();

    // 2) leaderboard row (UNIQUE run_id is a second guard against duplicates)
    $stmt = $db->prepare(
        'INSERT INTO scores (run_id, user_id, size, difficulty, image_mode, assisted, moves, seconds)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    $stmt->bind_param('iiissiii', $runId, $userId, $size, $run['difficulty'], $run['image_mode'],
        $assistedInt, $moveCount, $seconds);
    $stmt->execute();
    $scoreId = $db->insert_id;

    // 3) festive theme system: performance rule picks the theme
    list($theme, $reason) = theme_for_result($size, $seconds, $assisted);

    // 4) magic power-ups: an unassisted win earns one charm (capped)
    $stmt = $db->prepare('SELECT magic_balance, story_chapter FROM profiles WHERE user_id = ? FOR UPDATE');
    $stmt->bind_param('i', $userId);
    $stmt->execute();
    $profile = $stmt->get_result()->fetch_assoc();
    $magic = (int)$profile['magic_balance'];
    $charmEarned = !$assisted && $magic < MAGIC_CAP;
    if ($charmEarned) {
        $magic++;
        $stmt = $db->prepare("INSERT INTO magic_events (user_id, run_id, delta, reason) VALUES (?, ?, 1, 'unassisted_win')");
        $stmt->bind_param('ii', $userId, $runId);
        $stmt->execute();
    }

    // 5) story mode: completing the required size unlocks ONE next chapter
    $chapter = (int)$profile['story_chapter'];
    $storyUnlocked = false;
    $next = next_story_requirement($chapter);
    if ($next && $size >= $next['minSize']) {
        $chapter = $next['chapter'];
        $storyUnlocked = true;
    }

    $stmt = $db->prepare(
        'UPDATE profiles SET earned_theme = ?, theme_reason = ?, magic_balance = ?, story_chapter = ? WHERE user_id = ?'
    );
    $stmt->bind_param('ssiii', $theme, $reason, $magic, $chapter, $userId);
    $stmt->execute();

    // 6) gifts: INSERT IGNORE + UNIQUE(user_id, gift_code) means no duplicates
    $newGifts = [];
    $catalog = gift_catalog();
    $stmt = $db->prepare('INSERT IGNORE INTO user_gifts (user_id, gift_code, run_id) VALUES (?, ?, ?)');
    foreach (gifts_for_run($db, $userId, $size, $run['difficulty'], $assisted, $theme === 'golden') as $code) {
        $stmt->bind_param('isi', $userId, $code, $runId);
        $stmt->execute();
        if ($stmt->affected_rows === 1) {
            $newGifts[] = ['code' => $code] + $catalog[$code];
        }
    }

    $db->commit();
} catch (mysqli_sql_exception $e) {
    $db->rollback();
    if ($e->getCode() === 1062) {
        fail(409, 'run_not_active', 'This run already has a saved score.');
    }
    throw $e;
}

log_event($userId, 'run_complete', "run=$runId size=$size moves=$moveCount seconds=$seconds assisted=$assistedInt");

send_json(201, [
    'scoreId' => $scoreId, 'moves' => $moveCount, 'seconds' => $seconds, 'assisted' => $assisted,
    'theme' => $theme, 'themeReason' => $reason,
    'newGifts' => $newGifts,
    'magicBalance' => $magic, 'charmEarned' => $charmEarned,
    'storyChapter' => $chapter, 'storyUnlocked' => $storyUnlocked,
]);
