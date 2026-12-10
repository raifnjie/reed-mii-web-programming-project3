<?php
/**
 * mysqli connection. Errors throw exceptions, which helpers.php turns into
 * a consistent JSON 503 response (no secrets are ever echoed).
 *
 * Application-scoped failure simulation (rubric F1/D3):
 *   create the empty file api/.simulate_db_down  -> every API call reports DB failure
 *   delete it                                    -> normal operation resumes
 * This never touches the shared Codd MySQL service.
 */
require_once __DIR__ . '/config.php';

function db()
{
    static $conn = null;
    if ($conn !== null) {
        return $conn;
    }

    if (is_file(__DIR__ . '/.simulate_db_down')) {
        throw new DbUnavailableException('Simulated database outage');
    }

    $cfg = puzzle_db_config();
    if (!$cfg['PUZZLE_DB_NAME'] || !$cfg['PUZZLE_DB_USER']) {
        throw new DbUnavailableException('Database is not configured');
    }

    mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);
    try {
        $conn = new mysqli(
            $cfg['PUZZLE_DB_HOST'],
            $cfg['PUZZLE_DB_USER'],
            $cfg['PUZZLE_DB_PASS'],
            $cfg['PUZZLE_DB_NAME'],
            (int)$cfg['PUZZLE_DB_PORT']
        );
    } catch (mysqli_sql_exception $e) {
        throw new DbUnavailableException('Database connection failed');
    }
    $conn->set_charset('utf8mb4');
    return $conn;
}

class DbUnavailableException extends Exception
{
}
