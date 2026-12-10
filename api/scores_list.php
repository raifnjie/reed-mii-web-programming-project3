<?php
/**
 * GET api/scores_list.php?size=4&difficulty=medium&assisted=0&limit=10
 * Leaderboard for ONE comparison group (board size + difficulty + assisted).
 * Different groups are never mixed. Ranking: fewest moves, then fastest time,
 * then earliest finish, then score id, so ties always come out the same order.
 * 200: { ok, data: { group: {...}, scores: [ { rank, player, moves, seconds, imageMode, finishedAt } ] } }
 */
require_once __DIR__ . '/helpers.php';
require_method('GET');

$errors = [];
$size = isset($_GET['size']) ? filter_var($_GET['size'], FILTER_VALIDATE_INT) : null;
if (!in_array($size, BOARD_SIZES, true)) {
    $errors['size'] = 'must be one of: ' . implode(', ', BOARD_SIZES);
}
$difficulty = isset($_GET['difficulty']) ? $_GET['difficulty'] : null;
if (!in_array($difficulty, DIFFICULTIES, true)) {
    $errors['difficulty'] = 'must be one of: ' . implode(', ', DIFFICULTIES);
}
$assisted = isset($_GET['assisted']) ? $_GET['assisted'] : null;
if ($assisted !== '0' && $assisted !== '1') {
    $errors['assisted'] = 'must be 0 or 1';
}
$limit = isset($_GET['limit']) ? filter_var($_GET['limit'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 50]]) : 10;
if ($limit === false) {
    $errors['limit'] = 'must be between 1 and 50';
}
if ($errors) {
    fail(422, 'validation_failed', 'Invalid leaderboard filter.', $errors);
}

$assistedInt = (int)$assisted;
$stmt = db()->prepare(
    'SELECT u.username, s.moves, s.seconds, s.image_mode, s.created_at
       FROM scores s JOIN users u ON u.id = s.user_id
      WHERE s.size = ? AND s.difficulty = ? AND s.assisted = ?
      ORDER BY s.moves ASC, s.seconds ASC, s.created_at ASC, s.id ASC
      LIMIT ?'
);
$stmt->bind_param('isii', $size, $difficulty, $assistedInt, $limit);
$stmt->execute();
$result = $stmt->get_result();

$scores = [];
$rank = 1;
while ($row = $result->fetch_assoc()) {
    $scores[] = [
        'rank' => $rank++, 'player' => $row['username'],
        'moves' => (int)$row['moves'], 'seconds' => (int)$row['seconds'],
        'imageMode' => $row['image_mode'], 'finishedAt' => $row['created_at'],
    ];
}

send_json(200, [
    'group' => ['size' => $size, 'difficulty' => $difficulty, 'assisted' => $assistedInt === 1],
    'scores' => $scores,
]);
