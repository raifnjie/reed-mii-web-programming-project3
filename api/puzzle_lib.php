<?php
/**
 * puzzle_lib.php - server-side puzzle rules and feature rules.
 * Author: Raif Njie (Team Reedmii)
 *
 * The server never trusts the browser's claim that a board was solved:
 * it replays the submitted moves against the stored starting board.
 */

const HINTS_PER_RUN = 3;   // per-run magic hint allowance (resets every run)
const MAGIC_CAP     = 5;   // max snowflake charms a player can bank

/** Par time in seconds per board size. Beating par earns the golden theme. */
const PAR_SECONDS = [3 => 30, 4 => 120, 6 => 480, 8 => 1200, 10 => 2400];

/** Story chapter => smallest board size that must be completed to unlock it. */
const STORY_REQUIREMENTS = [1 => null, 2 => 3, 3 => 4, 4 => 6, 5 => 8];

// ---------------------------------------------------------------- board rules

/** True when $tiles is a full permutation of 0..size*size-1. */
function is_valid_board($tiles, $size)
{
    if (!is_array($tiles) || count($tiles) !== $size * $size) {
        return false;
    }
    $seen = [];
    foreach ($tiles as $t) {
        if (!is_int($t) || $t < 0 || $t >= $size * $size || isset($seen[$t])) {
            return false;
        }
        $seen[$t] = true;
    }
    return true;
}

function is_solved_board($tiles)
{
    $n = count($tiles);
    for ($i = 0; $i < $n - 1; $i++) {
        if ($tiles[$i] !== $i + 1) {
            return false;
        }
    }
    return $tiles[$n - 1] === 0;
}

/** Same parity rule as puzzle.js isSolvable(). */
function is_solvable_board($tiles, $size)
{
    $list = array_values(array_filter($tiles, function ($t) { return $t !== 0; }));
    $inversions = 0;
    $count = count($list);
    for ($i = 0; $i < $count; $i++) {
        for ($j = $i + 1; $j < $count; $j++) {
            if ($list[$i] > $list[$j]) {
                $inversions++;
            }
        }
    }
    if ($size % 2 === 1) {
        return $inversions % 2 === 0;
    }
    $blankRowFromBottom = $size - intdiv(array_search(0, $tiles, true), $size);
    return ($inversions + $blankRowFromBottom) % 2 === 1;
}

function manhattan_distance($tiles, $size)
{
    $total = 0;
    foreach ($tiles as $i => $v) {
        if ($v === 0) {
            continue;
        }
        $home = $v - 1;
        $total += abs(intdiv($i, $size) - intdiv($home, $size)) + abs($i % $size - $home % $size);
    }
    return $total;
}

/**
 * Replays a list of tile numbers. Returns the final board, or null as soon as
 * one move is illegal (tile not adjacent to the blank).
 */
function replay_moves($tiles, $size, $moves)
{
    $pos = array_flip($tiles);           // tile value -> index
    foreach ($moves as $tile) {
        if (!is_int($tile) || $tile < 1 || !isset($pos[$tile])) {
            return null;
        }
        $from = $pos[$tile];
        $blank = $pos[0];
        $sameRow = intdiv($from, $size) === intdiv($blank, $size);
        $adjacent = ($sameRow && abs($from - $blank) === 1) || abs($from - $blank) === $size;
        if (!$adjacent) {
            return null;
        }
        $tiles[$blank] = $tile;
        $tiles[$from] = 0;
        $pos[$tile] = $blank;
        $pos[0] = $from;
    }
    return $tiles;
}

function parse_board($text)
{
    return array_map('intval', explode(',', $text));
}

// ---------------------------------------------------------------- festive theme system

/**
 * Performance rule: an UNASSISTED solve at or under par earns 'golden';
 * anything else earns 'workshop'. Boundary: seconds == par -> golden,
 * par + 1 -> workshop. Returns [theme, reason].
 */
function theme_for_result($size, $seconds, $assisted)
{
    $par = PAR_SECONDS[$size];
    if (!$assisted && $seconds <= $par) {
        return ['golden', "Unassisted {$size}x{$size} in {$seconds}s (par {$par}s)"];
    }
    $why = $assisted ? 'hints were used' : "{$seconds}s is over par {$par}s";
    return ['workshop', "{$size}x{$size} run: $why"];
}

// ---------------------------------------------------------------- gift & reward system

function gift_catalog()
{
    return [
        'first_snowflake' => ['name' => 'First Snowflake',   'icon' => '❄', 'rule' => 'Complete your first puzzle'],
        'unaided_elf'     => ['name' => 'Unaided Elf',       'icon' => '🧝', 'rule' => 'Complete a puzzle without hints'],
        'speedy_sleigh'   => ['name' => 'Speedy Sleigh',     'icon' => '🛷', 'rule' => 'Beat par time without hints'],
        'hard_cookie'     => ['name' => 'Hard Gingerbread',  'icon' => '🍪', 'rule' => 'Complete a Hard puzzle'],
        'big_workshop'    => ['name' => 'Big Workshop Bell', 'icon' => '🔔', 'rule' => 'Complete a 6×6 or larger board'],
        'three_pictures'  => ['name' => 'Picture Collector', 'icon' => '🖼', 'rule' => 'Complete puzzles in all three pictures'],
    ];
}

/** Gift codes earned by a just-completed run (duplicates are blocked by the DB). */
function gifts_for_run($db, $userId, $size, $difficulty, $assisted, $golden)
{
    $codes = ['first_snowflake'];
    if (!$assisted) {
        $codes[] = 'unaided_elf';
    }
    if ($golden) {
        $codes[] = 'speedy_sleigh';
    }
    if ($difficulty === 'hard') {
        $codes[] = 'hard_cookie';
    }
    if ($size >= 6) {
        $codes[] = 'big_workshop';
    }
    $stmt = $db->prepare(
        "SELECT COUNT(DISTINCT s.image_mode) AS modes FROM scores s WHERE s.user_id = ?"
    );
    $stmt->bind_param('i', $userId);
    $stmt->execute();
    if ((int)$stmt->get_result()->fetch_assoc()['modes'] >= 3) {
        $codes[] = 'three_pictures';
    }
    return $codes;
}

// ---------------------------------------------------------------- Christmas story mode

function story_chapters()
{
    return [
        1 => ['title' => 'The Broken Toy Map',
              'text'  => 'On the first of December, the workshop map of every toy shelf slips off the wall and shatters into tiles. Head Elf Juniper asks you to help piece it back together before the night shift arrives.'],
        2 => ['title' => 'The Reindeer Roster',
              'text'  => 'With the map restored, Juniper discovers the reindeer roster has been scrambled too. Each stall card is in the wrong place, and the reindeer are refusing to fly until it is fixed.'],
        3 => ['title' => 'Santa\'s Missing Spectacles',
              'text'  => 'Santa cannot read the Nice List without his spectacles. The elves track the trail of cocoa footprints to the study, where the picture frames have been shuffled to hide the clue.'],
        4 => ['title' => 'The Great Workshop Wall',
              'text'  => 'The clue leads to the Great Workshop Wall, a giant mosaic of every toy ever built. Someone has mixed it up on purpose, and only a patient puzzler can see the message hidden inside.'],
        5 => ['title' => 'Christmas Eve Launch',
              'text'  => 'The hidden message reads: "Thank you, helper." It was Santa all along, testing who would keep going. The sleigh lifts off on time, and your name is painted on the workshop door.'],
    ];
}

/** Text describing what unlocks the chapter after $current (or null at the end). */
function next_story_requirement($current)
{
    $next = $current + 1;
    if (!isset(STORY_REQUIREMENTS[$next])) {
        return null;
    }
    $s = STORY_REQUIREMENTS[$next];
    return ['chapter' => $next, 'minSize' => $s, 'text' => "Complete a {$s}×{$s} (or larger) puzzle to unlock chapter $next."];
}
