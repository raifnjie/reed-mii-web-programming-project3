<?php
/**
 * Shared API helpers: JSON responses, error contract, session auth, validation.
 *
 * Every response uses the same shape:
 *   success: { "ok": true,  "data": {...} }
 *   failure: { "ok": false, "error": { "code": "...", "message": "...", "fields": {...} } }
 */
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/puzzle_lib.php';

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');

// Never let PHP print HTML warnings into our JSON.
ini_set('display_errors', '0');

set_exception_handler(function ($e) {
    if ($e instanceof DbUnavailableException) {
        fail(503, 'db_unavailable', 'The workshop database is unavailable. Nothing was read or saved.');
    }
    error_log('[elf-api] ' . get_class($e) . ': ' . $e->getMessage());
    fail(500, 'server_error', 'Unexpected server error. Nothing was saved.');
});

// ---------------------------------------------------------------- responses

function send_json($status, $data)
{
    http_response_code($status);
    echo json_encode(['ok' => true, 'data' => $data]);
    exit;
}

function fail($status, $code, $message, $fields = null)
{
    http_response_code($status);
    $err = ['code' => $code, 'message' => $message];
    if ($fields) {
        $err['fields'] = $fields;
    }
    echo json_encode(['ok' => false, 'error' => $err]);
    exit;
}

function require_method($method)
{
    if ($_SERVER['REQUEST_METHOD'] !== $method) {
        header('Allow: ' . $method);
        fail(405, 'method_not_allowed', "Use $method for this endpoint.");
    }
}

/** Reads a JSON object body. Malformed JSON is rejected, never coerced. */
function read_json_body($maxBytes = 20000)
{
    $type = isset($_SERVER['CONTENT_TYPE']) ? $_SERVER['CONTENT_TYPE'] : '';
    if (stripos($type, 'application/json') !== 0) {
        fail(415, 'unsupported_media_type', 'Send the request body as application/json.');
    }
    $raw = file_get_contents('php://input');
    if (strlen($raw) > $maxBytes) {
        fail(413, 'payload_too_large', 'Request body is too large.');
    }
    $data = json_decode($raw, true);
    $isObject = is_array($data) && ($data === [] || array_keys($data) !== range(0, count($data) - 1));
    if (json_last_error() !== JSON_ERROR_NONE || !$isObject) {
        fail(400, 'malformed_json', 'Request body must be a valid JSON object.');
    }
    return $data;
}

// ---------------------------------------------------------------- sessions / auth

function start_session()
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    session_name('ELFSESSID');
    session_set_cookie_params([
        'lifetime' => 0,
        'path'     => '/',
        'secure'   => !empty($_SERVER['HTTPS']),
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
    session_start();
}

/** Returns the logged-in user id or stops with 401. */
function require_user()
{
    start_session();
    if (empty($_SESSION['user_id'])) {
        fail(401, 'not_authenticated', 'Please log in first.');
    }
    return (int)$_SESSION['user_id'];
}

// ---------------------------------------------------------------- validation
// Each validator records a field error instead of silently coercing input.

class Validator
{
    public $data;
    public $errors = [];

    public function __construct($data)
    {
        $this->data = $data;
    }

    public function int($key, $min, $max)
    {
        if (!array_key_exists($key, $this->data)) {
            $this->errors[$key] = 'required';
            return null;
        }
        $v = $this->data[$key];
        if (!is_int($v)) {
            $this->errors[$key] = 'must be an integer';
            return null;
        }
        if ($v < $min || $v > $max) {
            $this->errors[$key] = "must be between $min and $max";
            return null;
        }
        return $v;
    }

    public function str($key, $minLen, $maxLen, $pattern = null)
    {
        if (!array_key_exists($key, $this->data)) {
            $this->errors[$key] = 'required';
            return null;
        }
        $v = $this->data[$key];
        if (!is_string($v)) {
            $this->errors[$key] = 'must be a string';
            return null;
        }
        $len = mb_strlen($v);
        if ($len < $minLen || $len > $maxLen) {
            $this->errors[$key] = "length must be $minLen-$maxLen";
            return null;
        }
        if ($pattern !== null && !preg_match($pattern, $v)) {
            $this->errors[$key] = 'contains invalid characters';
            return null;
        }
        return $v;
    }

    public function enum($key, $allowed)
    {
        if (!array_key_exists($key, $this->data)) {
            $this->errors[$key] = 'required';
            return null;
        }
        $v = $this->data[$key];
        if (!is_string($v) && !is_int($v) || !in_array($v, $allowed, true)) {
            $this->errors[$key] = 'must be one of: ' . implode(', ', $allowed);
            return null;
        }
        return $v;
    }

    /** null is allowed; anything else must be an integer in range. */
    public function nullableInt($key, $min, $max)
    {
        if (array_key_exists($key, $this->data) && $this->data[$key] === null) {
            return null;
        }
        return $this->int($key, $min, $max);
    }

    /** Integer or decimal number (JSON numbers like 12.5). */
    public function number($key, $min, $max)
    {
        $v = array_key_exists($key, $this->data) ? $this->data[$key] : null;
        if (!is_int($v) && !is_float($v)) {
            $this->errors[$key] = 'must be a number';
            return null;
        }
        if ($v < $min || $v > $max) {
            $this->errors[$key] = "must be between $min and $max";
            return null;
        }
        return $v;
    }

    /** A JSON array of integers, each in range, with a maximum length. */
    public function intList($key, $min, $max, $maxLen)
    {
        $v = array_key_exists($key, $this->data) ? $this->data[$key] : null;
        if (!is_array($v) || ($v !== [] && array_keys($v) !== range(0, count($v) - 1))) {
            $this->errors[$key] = 'must be an array of integers';
            return null;
        }
        if (count($v) > $maxLen) {
            $this->errors[$key] = "may contain at most $maxLen items";
            return null;
        }
        foreach ($v as $item) {
            if (!is_int($item) || $item < $min || $item > $max) {
                $this->errors[$key] = "items must be integers from $min to $max";
                return null;
            }
        }
        return $v;
    }

    public function boolean($key)
    {
        if (!array_key_exists($key, $this->data) || !is_bool($this->data[$key])) {
            $this->errors[$key] = 'must be true or false';
            return null;
        }
        return $this->data[$key];
    }

    /** Stops with 422 if any field failed. */
    public function check()
    {
        if ($this->errors) {
            fail(422, 'validation_failed', 'Some fields are invalid. Nothing was saved.', $this->errors);
        }
    }
}

// ---------------------------------------------------------------- small utils

const BOARD_SIZES = [3, 4, 6, 8, 10];
const IMAGE_MODES = ['elf', 'reindeer', 'santa'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];

function log_event($userId, $type, $detail = null)
{
    $stmt = db()->prepare('INSERT INTO analytics_events (user_id, event_type, detail) VALUES (?, ?, ?)');
    $stmt->bind_param('iss', $userId, $type, $detail);
    $stmt->execute();
}
