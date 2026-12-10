<?php
/**
 * Database configuration.
 * Values come from environment variables (PUZZLE_DB_*). If the Codd server
 * does not let us set env vars, copy config.local.example.php to
 * config.local.php (git-ignored) and fill in the course-assigned values.
 * Credentials are NEVER committed to Git.
 */

function puzzle_db_config()
{
    $local = [];
    $localFile = __DIR__ . '/config.local.php';
    if (is_file($localFile)) {
        $local = require $localFile;
    }

    $keys = ['PUZZLE_DB_HOST', 'PUZZLE_DB_PORT', 'PUZZLE_DB_NAME', 'PUZZLE_DB_USER', 'PUZZLE_DB_PASS'];
    $cfg = [];
    foreach ($keys as $key) {
        $env = getenv($key);
        $cfg[$key] = ($env !== false && $env !== '') ? $env : (isset($local[$key]) ? $local[$key] : null);
    }
    if ($cfg['PUZZLE_DB_PORT'] === null) {
        $cfg['PUZZLE_DB_PORT'] = 3306;
    }
    return $cfg;
}
