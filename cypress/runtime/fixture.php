<?php

use App\Models\Booking;
use App\Models\Room;
use App\Models\User;
use App\Notifications\BookingApprovedNotification;
use Carbon\CarbonImmutable;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Str;

require __DIR__.'/bootstrap.php';

if (PHP_SAPI !== 'cli') {
    exit(1);
}

$action = $argv[1] ?? '';
[$app, $state, $db] = roomSenseE2eApplication($action === 'initialize');

if ($action === 'initialize') {
    if (Artisan::call('migrate', ['--force' => true]) !== 0) {
        throw new RuntimeException('An E2E migration failed.');
    }
    $db->getSchemaBuilder()->create('_roomsense_e2e_owner', function (Blueprint $table) {
        $table->string('owner');
    });
    $db->table('_roomsense_e2e_owner')->insert(['owner' => $state['owner']]);
}

if (in_array($action, ['initialize', 'check'], true)) {
    $migrations = array_map(fn ($file) => basename($file, '.php'), glob(database_path('migrations/*.php')));
    $applied = $db->table('migrations')->pluck('migration')->all();
    if (array_diff($migrations, $applied) || array_diff($applied, $migrations)) {
        throw new RuntimeException('E2E schema does not match the current migration inventory.');
    }
    echo json_encode([
        'application' => config('app.name'),
        'laravel' => $app->version(),
        'mode' => $app->environment(),
        'path' => $db->getDatabaseName(),
        'driver' => $db->getDriverName(),
        'sqlite' => $db->selectOne('select sqlite_version() as version')->version,
        'foreignKeys' => true,
        'migrationCount' => count($applied),
        'mail' => 'SMTP 127.0.0.1:18026',
        'registrationListeners' => count($app['events']->getListeners(Illuminate\Auth\Events\Registered::class)),
    ], JSON_THROW_ON_ERROR);
    exit;
}

$borrowerEmail = 'borrower@roomsense.test';
$registerEmail = 'roomsense.e2e.'.$state['id'].'@webmail.umm.ac.id';

if ($action === 'inspect') {
    echo json_encode([
        'registered' => User::where('email', $registerEmail)
            ->first(['name', 'email_verified_at', 'is_admin'])?->toArray(),
        'borrower' => User::where('email', $borrowerEmail)->first(['id', 'name', 'phone'])?->toArray(),
        'bookings' => Booking::orderBy('id')->get()->map(fn (Booking $booking) => [
            'id' => $booking->id,
            'room_id' => $booking->room_id,
            'user_id' => $booking->user_id,
            'status' => $booking->status,
            'purpose' => $booking->purpose,
            'start' => $booking->start_wib->format('Y-m-d H:i'),
            'end' => $booking->end_wib->format('Y-m-d H:i'),
            'cancelled_by' => $booking->cancelled_by,
            'cancelled_at' => $booking->cancelled_at !== null,
        ]),
        'resetCount' => $db->table('password_reset_tokens')->count(),
    ], JSON_THROW_ON_ERROR);
    exit;
}

$profile = $argv[2] ?? 'base';
if ($action !== 'seed' || !in_array($profile, ['base', 'conflict', 'history', 'cancel', 'mixed', 'read-only'], true)) {
    throw new RuntimeException('Unsupported E2E fixture action.');
}

// Only this disposable environment contains these tables' rows. Keep all changes atomic.
$fixture = $db->transaction(function () use ($db, $profile, $borrowerEmail, $registerEmail, $state) {
    foreach (['notifications', 'bookings', 'sessions', 'password_reset_tokens', 'cache', 'cache_locks', 'rooms', 'users'] as $table) {
        $db->table($table)->delete();
    }

    $borrower = User::factory()->create([
        'name' => 'Profil Awal QA', 'email' => $borrowerEmail,
        'password' => $state['fixturePassword'], 'phone' => '081234567890',
        'is_admin' => false, 'is_demo' => false,
    ]);
    $foreign = User::factory()->create([
        'name' => 'Peminjam Kontrol QA', 'email' => 'control@roomsense.test',
        'password' => $state['fixturePassword'], 'is_admin' => false, 'is_demo' => false,
    ]);
    $rooms = [];
    foreach ([
        'small' => ['Studio Satu', 'Utara', 19, true],
        'exact' => ['Aula Cakra', 'Timur', 20, true],
        'large' => ['Ruang Nusa', 'Timur', 35, true],
        'noMatch' => ['Studio Tujuh', 'Timur', 10, true],
        'inactive' => ['Aula Nonaktif', 'Timur', 50, false],
    ] as $key => [$name, $building, $capacity, $active]) {
        $room = Room::create(['name' => $name, 'building' => $building, 'capacity' => $capacity, 'is_active' => $active]);
        $rooms[$key] = ['id' => $room->id, 'name' => $room->name];
    }

    $now = CarbonImmutable::now('Asia/Jakarta');
    $day = $now->addDays(7);
    $date = $day->format('Y-m-d');
    $book = function (User $user, string $purpose, string $status, string $start, string $end, int $hoursAgo = 1) use ($date, $rooms, $now) {
        $utc = fn (string $time) => CarbonImmutable::parse("$date $time", 'Asia/Jakarta')->utc()->format('Y-m-d H:i:s');
        $booking = new Booking([
            'user_id' => $user->id, 'room_id' => $rooms['exact']['id'],
            'purpose' => $purpose, 'status' => $status,
            'start_time' => $utc($start), 'end_time' => $utc($end),
            'notes' => $purpose === 'QA Riwayat Lama' ? 'QA Catatan Keputusan' : null,
        ]);
        $booking->created_at = $now->subHours($hoursAgo)->utc();
        $booking->save();

        return $booking->id;
    };
    $bookingId = match ($profile) {
        'conflict' => $book($foreign, 'QA Approved Conflict', 'approved', '14:00', '16:00'),
        'history' => $book($borrower, 'QA Riwayat Terbaru', 'pending', '14:00', '15:00'),
        'cancel' => $book($borrower, 'QA Batalkan Pending', 'pending', '14:00', '15:00'),
        'mixed' => $book($borrower, 'QA Detail Notifikasi', 'approved', '14:00', '15:00'),
        default => null,
    };
    if ($profile === 'history') {
        $book($borrower, 'QA Riwayat Lama', 'approved', '12:00', '13:00', 4);
        $book($foreign, 'QA Riwayat Asing', 'approved', '10:00', '11:00');
    }

    $message = 'Peminjaman ruang telah disetujui untuk kegiatan simulasi Room Sense. Periksa rincian ruangan dan jadwal sebelum kegiatan berlangsung. Penanda akhir bukti Modul 5.';
    $notificationTime = $now->subHour()->startOfMinute();
    $notify = function (User $owner, string $title, bool $read, ?int $booking = null) use ($notificationTime, $message) {
        return $owner->notifications()->create([
            'id' => Str::uuid()->toString(),
            'type' => BookingApprovedNotification::class,
            'data' => ['title' => $title, 'message' => $message, 'booking_id' => $booking, 'event_status' => 'approved'],
            'created_at' => $notificationTime->utc(),
            'read_at' => $read ? $notificationTime->utc() : null,
        ])->id;
    };
    $unreadId = null;
    if (in_array($profile, ['mixed', 'read-only'], true)) {
        $notify($borrower, 'QA NOT READ', true);
        $notify($foreign, 'QA NOT FOREIGN', false);
    }
    if ($profile === 'mixed') {
        $unreadId = $notify($borrower, 'QA NOT UNREAD', false, $bookingId);
    }

    return [
        'user' => $borrower->only(['id', 'email', 'name', 'phone']),
        'rooms' => $rooms,
        'registerEmail' => $registerEmail,
        'date' => $date,
        'historyDate' => $day->format('D, j M Y'),
        'bookingId' => $bookingId,
        'notification' => [
            'id' => $unreadId, 'message' => $message,
            'when' => $notificationTime->format('d M Y, H:i').' WIB',
        ],
    ];
});

echo json_encode($fixture, JSON_THROW_ON_ERROR);
