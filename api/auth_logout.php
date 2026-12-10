<?php
/**
 * POST api/auth_logout.php  -> 200 { ok: true, data: { loggedOut: true } }
 */
require_once __DIR__ . '/helpers.php';
require_method('POST');

start_session();
$_SESSION = [];
session_destroy();

send_json(200, ['loggedOut' => true]);
