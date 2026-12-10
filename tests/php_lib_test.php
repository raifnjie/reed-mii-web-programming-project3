<?php
/**
 * Server-rule tests (no database needed). Run:  php tests/php_lib_test.php
 * Uses the same fixtures as the JS tests, so PHP and JS must agree.
 */
require __DIR__ . '/../api/puzzle_lib.php';

$pass = 0;
$fail = 0;
function check($name, $cond)
{
    global $pass, $fail;
    echo ($cond ? 'PASS ' : 'FAIL ') . $name . PHP_EOL;
    $cond ? $pass++ : $fail++;
}

$fx = json_decode(file_get_contents(__DIR__ . '/fixtures/boards.json'), true);
$anchor = $fx['anchor']['tiles'];

// --- board rules (mirror of puzzle.js) ---
check('anchor board is valid', is_valid_board($anchor, 3));
check('duplicate tile is an invalid board', !is_valid_board([1, 1, 2, 3, 4, 5, 6, 7, 0], 3));
check('string tile is an invalid board (no coercion)', !is_valid_board(['1', 2, 3, 4, 5, 6, 7, 8, 0], 3));

$agree = true;
foreach ($fx['boards'] as $b) {
    if (is_solvable_board($b['tiles'], $b['size']) !== $b['solvable']) {
        $agree = false;
        echo "  mismatch: {$b['size']}x{$b['size']} " . implode(',', $b['tiles']) . PHP_EOL;
    }
}
check('PHP parity check agrees with JS on all 40 fixture boards', $agree);

// --- server move replay (used by scores_save.php and algorithm_save.php) ---
$final = replay_moves($anchor, 3, $fx['anchor']['solution']);
check('replaying the anchor solution ends solved', $final !== null && is_solved_board($final));
check('one move short is NOT solved', !is_solved_board(replay_moves($anchor, 3, array_slice($fx['anchor']['solution'], 0, 9))));
check('illegal move (tile 6 in the corner) makes replay fail', replay_moves($anchor, 3, [6]) === null);
check('row wrap-around is not adjacent (3 -> blank at next row start)',
    replay_moves([1, 2, 3, 0, 4, 5, 6, 7, 8], 3, [3]) === null);
check('Manhattan distance of anchor is 10', manhattan_distance($anchor, 3) === 10);

// --- festive theme system: threshold boundary ---
list($t1) = theme_for_result(4, PAR_SECONDS[4], false);
list($t2) = theme_for_result(4, PAR_SECONDS[4] + 1, false);
list($t3) = theme_for_result(4, 10, true);
check('theme boundary: seconds == par (120) -> golden', $t1 === 'golden');
check('theme boundary: seconds == par + 1 (121) -> workshop', $t2 === 'workshop');
check('theme: assisted run never earns golden', $t3 === 'workshop');

// --- story mode requirements ---
$next = next_story_requirement(1);
check('chapter 2 requires a 3x3 or larger', $next['chapter'] === 2 && $next['minSize'] === 3);
check('after the last chapter there is no next requirement', next_story_requirement(5) === null);

echo PHP_EOL . "$pass passed, $fail failed" . PHP_EOL;
exit($fail ? 1 : 0);
