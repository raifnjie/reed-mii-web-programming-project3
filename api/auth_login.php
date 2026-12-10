<?php
/**
 * POST api/auth_login.php
 * Body:  { "username": "...", "password": "..." }
 * 200:   { ok: true, data: { user: { id, username } } }
 * 401:   bad_credentials (same message whether user or password is wrong)
 */
require_once __DIR__ . '/helpers.php';
require_method('POST');

$v = new Validator(read_json_body());
$username = $v->str('username', 3, 30, '/^[A-Za-z0-9_]+$/');
$password = $v->str('password', 1, 72);
$v->check();

$stmt = db()->prepare('SELECT id, username, password_hash FROM users WHERE username = ?');
$stmt->bind_param('s', $username);
$stmt->execute();
$user = $stmt->get_result()->fetch_assoc();

if (!$user || !password_verify($password, $user['password_hash'])) {
    fail(401, 'bad_credentials', 'Username or password is incorrect.');
}

$userId = (int)$user['id'];
$stmt = db()->prepare('UPDATE users SET last_login_at = NOW() WHERE id = ?');
$stmt->bind_param('i', $userId);
$stmt->execute();

start_session();
session_regenerate_id(true);
$_SESSION['user_id'] = $userId;
log_event($userId, 'login');

send_json(200, ['user' => ['id' => $userId, 'username' => $user['username']]]);
