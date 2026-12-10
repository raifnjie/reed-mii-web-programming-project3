<?php
/**
 * GET api/story_read.php?chapter=3                            (login required)
 * Christmas story mode. Chapters are released only when unlocked by play.
 * 200: { ok, data: { chapter, title, text, unlockedChapter } }
 * 403: chapter_locked  -> read-only request, progress is NOT changed
 */
require_once __DIR__ . '/helpers.php';
require_method('GET');
$userId = require_user();

$chapters = story_chapters();
$chapter = isset($_GET['chapter'])
    ? filter_var($_GET['chapter'], FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => count($chapters)]])
    : false;
if ($chapter === false) {
    fail(422, 'validation_failed', 'chapter must be a number from 1 to ' . count($chapters) . '.', ['chapter' => 'invalid']);
}

$stmt = db()->prepare('SELECT story_chapter FROM profiles WHERE user_id = ?');
$stmt->bind_param('i', $userId);
$stmt->execute();
$unlocked = (int)$stmt->get_result()->fetch_assoc()['story_chapter'];

if ($chapter > $unlocked) {
    $req = next_story_requirement($unlocked);
    fail(403, 'chapter_locked', "Chapter $chapter is still wrapped. " . ($req ? $req['text'] : ''),
        ['unlockedChapter' => $unlocked]);
}

send_json(200, [
    'chapter' => $chapter,
    'title' => $chapters[$chapter]['title'],
    'text' => $chapters[$chapter]['text'],
    'unlockedChapter' => $unlocked,
]);
