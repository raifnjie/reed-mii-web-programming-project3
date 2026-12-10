<?php
/**
 * GET api/auth_me.php
 * 200: { ok: true, data: { user, profile, preferences, gifts, story, rules } }
 * 401: not_authenticated
 * Used on page load to restore the player's server-owned state.
 */
require_once __DIR__ . '/helpers.php';
require_method('GET');

$userId = require_user();

$stmt = db()->prepare(
    'SELECT u.id, u.username,
            p.display_name, p.story_chapter, p.magic_balance, p.earned_theme, p.theme_reason,
            pr.color_scheme, pr.image_mode, pr.board_size, pr.sound_on
       FROM users u
       JOIN profiles p     ON p.user_id = u.id
       JOIN preferences pr ON pr.user_id = u.id
      WHERE u.id = ?'
);
$stmt->bind_param('i', $userId);
$stmt->execute();
$row = $stmt->get_result()->fetch_assoc();

if (!$row) {
    fail(401, 'not_authenticated', 'Please log in first.');
}

// Gift inventory: every catalog gift, marked earned or locked.
$stmt = db()->prepare('SELECT gift_code, earned_at FROM user_gifts WHERE user_id = ?');
$stmt->bind_param('i', $userId);
$stmt->execute();
$earned = [];
foreach ($stmt->get_result()->fetch_all(MYSQLI_ASSOC) as $g) {
    $earned[$g['gift_code']] = $g['earned_at'];
}
$gifts = [];
foreach (gift_catalog() as $code => $info) {
    $gifts[] = ['code' => $code, 'earnedAt' => isset($earned[$code]) ? $earned[$code] : null] + $info;
}

$chapter = (int)$row['story_chapter'];
$titles = [];
foreach (story_chapters() as $n => $c) {
    $titles[] = ['chapter' => $n, 'title' => $n <= $chapter ? $c['title'] : null, 'unlocked' => $n <= $chapter];
}

send_json(200, [
    'gifts' => $gifts,
    'story' => ['unlockedChapter' => $chapter, 'chapters' => $titles, 'next' => next_story_requirement($chapter)],
    'rules' => ['hintsPerRun' => HINTS_PER_RUN, 'magicCap' => MAGIC_CAP, 'parSeconds' => PAR_SECONDS],
    'user' => ['id' => (int)$row['id'], 'username' => $row['username']],
    'profile' => [
        'displayName'  => $row['display_name'],
        'storyChapter' => (int)$row['story_chapter'],
        'magicBalance' => (int)$row['magic_balance'],
        'earnedTheme'  => $row['earned_theme'],
        'themeReason'  => $row['theme_reason'],
    ],
    'preferences' => [
        'colorScheme' => $row['color_scheme'],
        'imageMode'   => $row['image_mode'],
        'boardSize'   => (int)$row['board_size'],
        'soundOn'     => (bool)$row['sound_on'],
    ],
]);
