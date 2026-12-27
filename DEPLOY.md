# Hosting RoomSense: Vercel (Docker) + TiDB Cloud

Berkas yang dipakai: `Dockerfile.vercel`, `Caddyfile`, `vercel.json`, `.dockerignore`.

## 1. Uji lokal dengan TiDB (tidak menyentuh database development)

```bash
APP_KEY="$(php artisan key:generate --show)" docker compose -f docker/compose.tidb.yml up -d --build
```

```bash
docker compose -f docker/compose.tidb.yml exec app php -r '(new PDO("mysql:host=tidb;port=4000","root",""))->exec("CREATE DATABASE IF NOT EXISTS room_sense");'
```

```bash
docker compose -f docker/compose.tidb.yml exec app php artisan migrate --force
```

Perintah `docker compose` di atas juga memerlukan `APP_KEY` di shell (`export APP_KEY=...`).
Aplikasi terbuka di `http://127.0.0.1:18080`. Matikan dengan `docker compose -f docker/compose.tidb.yml down`.

## 2. Siapkan TiDB Cloud

1. Buka https://tidbcloud.com, daftar atau masuk.
2. Buat instance **Starter** (gratis). Pilih region AWS Singapore bila tersedia, dan jangan isi spending limit.
3. Buka **SQL Editor**, jalankan `CREATE DATABASE room_sense;`
4. Klik **Connect**, pilih akses publik, buat password, lalu catat host, port (4000), dan user (berawalan unik, misalnya `abc123.root`).

Buat berkas `.env.tidb` di folder proyek (sudah diabaikan Git). Jangan kirim isinya lewat chat.

```dotenv
APP_ENV=production
APP_KEY=
DB_CONNECTION=mysql
DB_HOST=
DB_PORT=4000
DB_DATABASE=room_sense
DB_USERNAME=
DB_PASSWORD=
MYSQL_ATTR_SSL_CA=/etc/ssl/certs/ca-certificates.crt
BROADCAST_CONNECTION=null
MAIL_MAILER=log
```

Isi `APP_KEY` dengan hasil `php artisan key:generate --show`. Lalu buat tabel dan data contoh dari laptop
(seeder butuh paket development, jadi tidak bisa dijalankan di dalam image produksi):

```bash
php artisan --env=tidb migrate --seed --force
```

**Wajib:** seeder membuat akun `admin@roomsense.com` dan akun demo dengan password `password`.
Ganti sebelum situs dibuka ke publik:

```bash
php artisan --env=tidb tinker --execute='foreach (App\Models\User::all() as $u) { $p = Illuminate\Support\Str::password(16); $u->update(["password" => Hash::make($p)]); echo $u->email." ".$p.PHP_EOL; }'
```

Simpan password yang tampil.

## 3. Environment variable di Vercel

Isi di Project Settings > Environment Variables. Yang bertanda rahasia diisi sendiri oleh pemilik proyek.

| Nama | Nilai |
| --- | --- |
| `APP_KEY` (rahasia) | sama dengan `.env.tidb` |
| `APP_URL` | alamat produksi, misalnya `https://room-sense.vercel.app` |
| `DB_CONNECTION` | `mysql` |
| `DB_HOST`, `DB_USERNAME` | dari halaman Connect TiDB |
| `DB_PASSWORD` (rahasia) | dari halaman Connect TiDB |
| `DB_PORT` | `4000` |
| `DB_DATABASE` | `room_sense` |
| `SESSION_DRIVER`, `CACHE_STORE` | `database` |
| `SESSION_SECURE_COOKIE` | `true` |
| `QUEUE_CONNECTION` | `sync` |
| `BROADCAST_CONNECTION` | `pusher` |
| `PUSHER_APP_ID`, `PUSHER_APP_KEY`, `PUSHER_APP_CLUSTER` | dari Pusher |
| `PUSHER_APP_SECRET` (rahasia) | dari Pusher |
| `VITE_PUSHER_APP_KEY`, `VITE_PUSHER_APP_CLUSTER` | sama dengan key dan cluster Pusher (dipakai saat build) |
| `MAIL_MAILER`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_FROM_ADDRESS` | dari Brevo |
| `MAIL_PASSWORD` (rahasia) | dari Brevo |

`MYSQL_ATTR_SSL_CA` sudah diatur di image.

Belum teruji: apakah Vercel meneruskan `VITE_*` ke build Docker. Cek setelah deploy pertama bahwa tidak ada
error `You must pass your app key` di console browser. Jika ada, JavaScript lain di halaman juga ikut mati.

## 4. Deploy otomatis dan rollback

Hubungkan repository GitHub ke proyek Vercel, lalu jadikan branch deployment sebagai **Production Branch**
(Settings > Environments > Production). Setiap push ke branch itu membuat deployment produksi baru; push ke
branch lain membuat preview. Untuk rollback, buka Deployments, pilih deployment lama, lalu **Instant Rollback**.
Rollback hanya mengembalikan aplikasi, bukan isi database. Migrasi baru dijalankan manual seperti di bagian 2.

## 5. Batasan di hosting

- Filesystem container tidak permanen: foto profil dan gambar ruangan yang **diunggah** akan hilang.
  Gambar dari seeder (URL luar) tetap tampil.
- Ukuran request maksimal 4,5 MB, sehingga unggahan besar ditolak.
- Tidak ada queue worker maupun scheduler. Aplikasi saat ini tidak membutuhkannya.
- Container Runtime Vercel masih berstatus Beta.
