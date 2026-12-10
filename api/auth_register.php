<?php
/**
 * POST api/auth_register.php
 * Body:  { "username": "elf_raif", "password": "at-least-8-chars" }
 * 201:   { ok: true, data: { user: { id, username } } }
 * 409:   username_taken     422: validation_failed
 * Creates users + profiles + preferences rows in ONE transaction.
 */
require_once __DIR__ . '/helpers.php';
require_method('POST');

$v = new Validator(read_json_body());
$username = $v->str('username', 3, 30, '/^[A-Za-z0-9_]+$/');
$password = $v->str('password', 8, 72);
$v->check();

$db = db();
$hash = password_hash($password, PASSWORD_DEFAULT);

$db->begin_transaction();
try {
    $stmt = $db->prepare('INSERT INTO users (username, password_hash) VALUES (?, ?)');
    $stmt->bind_param('ss', $username, $hash);
    $stmt->execute();
    $userId = $db->insert_id;

    $stmt = $db->prepare('INSERT INTO profiles (user_id, display_name) VALUES (?, ?)');
    $stmt->bind_param('is', $userId, $username);
    $stmt->execute();

    $stmt = $db->prepare('INSERT INTO preferences (user_id) VALUES (?)');
    $stmt->bind_param('i', $userId);
    $stmt->execute();

    $db->commit();
} catch (mysqli_sql_exception $e) {
    $db->rollback();
    if ($e->getCode() === 1062) { // duplicate key on uq_users_username
        fail(409, 'username_taken', 'That username is already taken.');
    }
    throw $e;
}

start_session();
session_regenerate_id(true);
$_SESSION['user_id'] = $userId;
log_event($userId, 'register');

send_json(201, ['user' => ['id' => $userId, 'username' => $username]]);
