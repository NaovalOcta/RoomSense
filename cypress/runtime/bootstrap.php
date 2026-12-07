<?php

use Illuminate\Foundation\Bootstrap\LoadConfiguration;
use Illuminate\Foundation\Vite;
use Illuminate\Support\Facades\DB;

function roomSenseE2eApplication(bool $initializing = false): array
{
    $root = dirname(__DIR__, 2);
    $runs = realpath($root.'/.room-sense-e2e');
    $id = getenv('ROOM_SENSE_E2E_RUN');
    if ($runs === false || !is_string($id) || !preg_match('/\A[a-f0-9]{24}\z/', $id)) {
        throw new RuntimeException('A prepared Room Sense E2E run is required.');
    }
    $dir = $runs.DIRECTORY_SEPARATOR.$id;
    $dbFile = $dir.DIRECTORY_SEPARATOR.'room-sense.sqlite';
    $metadata = $dir.DIRECTORY_SEPARATOR.'state.json';
    if (realpath($dir) !== $dir || realpath($metadata) !== $metadata || realpath($dbFile) !== $dbFile
        || !is_file($dbFile) || ($initializing && filesize($dbFile) !== 0)) {
        throw new RuntimeException('The isolated E2E files are missing or invalid.');
    }
    $state = json_decode(file_get_contents($metadata), true, flags: JSON_THROW_ON_ERROR);
    if ($state['id'] !== $id || !preg_match('/\A[a-f0-9]{64}\z/', $state['owner'])) {
        throw new RuntimeException('The E2E state has an invalid ownership marker.');
    }

    require_once $root.'/vendor/autoload.php';
    // Suppress inherited or ordinary Laravel caches and environment files.
    $environment = [
        'APP_ENV' => 'e2e',
        'APP_CONFIG_CACHE' => $dir.'/config.php',
        'APP_EVENTS_CACHE' => $dir.'/events.php',
        'APP_ROUTES_CACHE' => $dir.'/routes.php',
    ];
    foreach ($environment as $name => $value) {
        putenv("$name=$value");
        $_ENV[$name] = $_SERVER[$name] = $value;
    }
    $app = require $root.'/bootstrap/app.php';
    $app->useEnvironmentPath($dir)->loadEnvironmentFrom('no-dotenv');
    $app->useStoragePath($dir.'/storage');
    foreach (['config.php', 'events.php', 'routes.php', 'no-dotenv', 'no-dotenv.e2e'] as $file) {
        if (file_exists($dir.'/'.$file)) {
            throw new RuntimeException('The E2E runtime must use uncached, isolated configuration.');
        }
    }
    $app->afterBootstrapping(LoadConfiguration::class, function ($app) use ($dbFile, $dir, $state) {
        $app['config']->set([
            'app.env' => 'e2e',
            'app.debug' => false,
            'app.name' => 'RoomSense',
            'app.key' => 'base64:'.base64_encode(hex2bin($state['owner'])),
            'app.url' => 'http://127.0.0.1:18085',
            'app.timezone' => 'UTC',
            'app.maintenance.driver' => 'file',
            'database.default' => 'sqlite',
            'database.connections' => ['sqlite' => [
                'driver' => 'sqlite', 'database' => $dbFile, 'prefix' => '',
                'foreign_key_constraints' => true, 'busy_timeout' => 5000,
            ]],
            'session.driver' => 'database',
            'session.connection' => 'sqlite',
            'session.table' => 'sessions',
            'session.cookie' => 'roomsense_e2e_session',
            'session.domain' => null,
            'session.secure' => false,
            'cache.default' => 'database',
            'cache.stores.database.connection' => 'sqlite',
            'cache.stores.database.table' => 'cache',
            'cache.limiter' => 'database',
            'auth.passwords.users.connection' => 'sqlite',
            'auth.passwords.users.table' => 'password_reset_tokens',
            'queue.default' => 'sync',
            'broadcasting.default' => 'null',
            'mail.default' => 'smtp',
            'mail.from' => ['address' => 'sender@roomsense.test', 'name' => 'RoomSense E2E'],
            'mail.mailers' => ['smtp' => [
                'transport' => 'smtp', 'scheme' => 'smtp', 'host' => '127.0.0.1',
                'port' => 18026, 'timeout' => 5, 'local_domain' => 'roomsense.test',
            ]],
            'view.compiled' => $dir.'/storage/framework/views',
            'logging.default' => 'single',
            'logging.channels.single.path' => $dir.'/storage/logs/laravel.log',
        ]);
    });

    $contract = PHP_SAPI === 'cli-server'
        ? Illuminate\Contracts\Http\Kernel::class
        : Illuminate\Contracts\Console\Kernel::class;
    $app->make($contract)->bootstrap();
    $db = DB::connection();
    $actual = collect($db->select('PRAGMA database_list'))->firstWhere('name', 'main');
    if (!$app->environment('e2e') || $db->getDriverName() !== 'sqlite'
        || realpath($actual->file ?? '') !== $dbFile
        || (int) $db->selectOne('PRAGMA foreign_keys')->foreign_keys !== 1
        || config('mail.mailers.smtp.host') !== '127.0.0.1' || config('mail.mailers.smtp.port') !== 18026
        || (!$initializing && $db->table('_roomsense_e2e_owner')->value('owner') !== $state['owner'])) {
        throw new RuntimeException('The effective Room Sense E2E target could not be verified.');
    }
    $app->make(Vite::class)->useHotFile($dir.'/no-vite-hot')->useBuildDirectory('build-e2e');

    return [$app, $state, $db];
}
