<?php

if (PHP_SAPI !== 'cli-server' || ($_SERVER['REMOTE_ADDR'] ?? null) !== '127.0.0.1'
    || ($_SERVER['HTTP_HOST'] ?? null) !== '127.0.0.1:18085') {
    http_response_code(403);
    exit;
}

$public = realpath(dirname(__DIR__, 2).'/public');
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$asset = is_string($path) ? realpath($public.$path) : false;
// Expose dedicated assets and the favicon only. Normal development storage stays outside this runner.
if ($asset && is_file($asset)
    && (str_starts_with($asset, $public.DIRECTORY_SEPARATOR.'build-e2e'.DIRECTORY_SEPARATOR)
        || $asset === $public.DIRECTORY_SEPARATOR.'favicon.ico')) {
    return false;
}

require __DIR__.'/bootstrap.php';
[$app, $state] = roomSenseE2eApplication();
header('X-RoomSense-E2E: '.$state['id']);
$app->handleRequest(Illuminate\Http\Request::capture());
