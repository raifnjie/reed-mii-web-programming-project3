<?php
/**
 * POST api/preferences_save.php
 * Body: { "colorScheme": "auto|day|night", "imageMode": "elf|reindeer|santa",
 *         "boardSize": 3|4|6|8|10, "soundOn": true|false }
 * 200:  { ok: true, data: { preferences: {...} } }
 */
require_once __DIR__ . '/helpers.php';
require_method('POST');
$userId = require_user();

$v = new Validator(read_json_body());
$scheme = $v->enum('colorScheme', ['auto', 'day', 'night']);
$mode   = $v->enum('imageMode', IMAGE_MODES);
$size   = $v->enum('boardSize', BOARD_SIZES);
$sound  = $v->boolean('soundOn');
$v->check();

$soundInt = $sound ? 1 : 0;
$stmt = db()->prepare(
    'UPDATE preferences SET color_scheme = ?, image_mode = ?, board_size = ?, sound_on = ? WHERE user_id = ?'
);
$stmt->bind_param('ssiii', $scheme, $mode, $size, $soundInt, $userId);
$stmt->execute();

send_json(200, ['preferences' => [
    'colorScheme' => $scheme, 'imageMode' => $mode, 'boardSize' => $size, 'soundOn' => $sound,
]]);
