# Energy Monitoring System (EMS)

EMS adalah aplikasi pemantauan energi untuk Java Wood Pellet. Sistem membaca
power meter melalui Modbus TCP atau simulator, menyimpan telemetry di
PostgreSQL/TimescaleDB, lalu menyajikannya melalui dashboard web dan API.

## Fitur

- Ringkasan energi, pemantauan real-time, histori dan ekspor CSV.
- Power quality per meter/per fasa, status perangkat, alarm, dan acknowledge.
- Pengelolaan akun, perangkat, ambang alarm, serta audit log untuk admin.
- Akuisisi Modbus TCP dengan profil register per model atau simulator tanpa
  perangkat fisik.
- API REST dan WebSocket dengan autentikasi sesi.
- Agregasi histori, kompresi dan retensi data time-series.

## Arsitektur

```text
Power meter --Modbus TCP--> Acquisition worker --MQTT QoS 1--> Backend API
                                  ^                                |
Simulator -----------------------|                                +--> REST / WebSocket
                                                                   |
                                     PostgreSQL + TimescaleDB <----+

Frontend Next.js (dijalankan terpisah) --REST + WebSocket--> Backend API
Redis (internal) --pembatasan percobaan login bersama lintas worker--> Backend
```

`docker compose` menjalankan database, Redis, Mosquitto, backend API, dan
acquisition worker. Frontend dijalankan terpisah. Worker memuat ulang daftar
perangkat aktif dari database setiap 60 detik; perangkat pada gateway yang
sama dipoll berurutan, sedangkan gateway berbeda dapat dipoll paralel. Backend
mengolah telemetry MQTT, menyimpan pembacaan, mengevaluasi alarm, dan
mempublikasikan pembaruan real-time. Status online/offline ditentukan backend
dari waktu telemetry terakhir.

## Prasyarat

- Docker dan Docker Compose.
- Node.js/npm untuk menjalankan frontend.
- Python 3.12 untuk menjalankan backend atau tes secara lokal (sama dengan
  versi yang digunakan image backend).

## Menjalankan layanan

1. Buat `.env` dari contoh:

   ```powershell
   Copy-Item .env.example .env
   ```

2. Isi `.env` sebelum menjalankan Compose:
   - Atur password yang kuat dan berbeda untuk
     `MQTT_BACKEND_PASSWORD`, `MQTT_ACQUISITION_PASSWORD`, dan
     `MQTT_HEALTH_PASSWORD`.
   - Isi `JWT_SECRET` dengan string acak minimal 32 karakter. Contoh generator:

     ```powershell
     python -c "import secrets; print(secrets.token_urlsafe(48))"
     ```

   - Ganti `POSTGRES_PASSWORD` dari nilai lokal bawaannya, khususnya untuk
     lingkungan selain development. `.env` tidak boleh dimasukkan ke Git.

3. Bangun dan jalankan layanan:

   ```bash
   docker compose up -d --build
   ```

| Service | Alamat dari host | Keterangan |
|---|---|---|
| Backend API / Swagger | `http://localhost:4000` / `http://localhost:4000/docs` | Port dapat diubah dengan `BACKEND_PORT`. |
| PostgreSQL/TimescaleDB | `localhost:5432` | Database default `ems`; dapat diubah dengan variabel `POSTGRES_*`. |
| Mosquitto MQTT | `localhost:1883` | Hanya terikat ke loopback secara default; gunakan kredensial MQTT pada `.env`. |
| Redis | Tidak dipublikasikan ke host | Dipakai untuk health check dan pembatasan percobaan login. |
| Frontend | `http://localhost:3000` | Jalankan terpisah; lihat bagian frontend. |

Compose menjalankan backend dengan `ENVIRONMENT=production` secara default.
Backend tidak akan start bila `JWT_SECRET` kosong atau kurang dari 32 karakter.
Port MQTT hanya dibuka pada `127.0.0.1` secara default; jangan publikasikan ke
jaringan tanpa menyiapkan perlindungan transport yang sesuai. Redis tidak
dipublikasikan ke host.

Periksa status layanan dan API:

```bash
docker compose ps
curl http://localhost:4000/health
```

Health check melaporkan kondisi database, MQTT, dan Redis. Login memerlukan
Redis; bila Redis tidak tersedia, endpoint login gagal secara eksplisit dan
health check menandai layanan tidak sehat.

## Login dan hak akses

Tidak ada registrasi publik. Setelah layanan berjalan, buat admin pertama:

```bash
docker compose exec backend python -m app.cli create-admin
```

Password dimasukkan melalui prompt terminal dan tidak disimpan di repository.
Login ke dashboard, lalu buat akun lain di menu **Admin > Kelola Akun**.
Untuk mereset password admin:

```bash
docker compose exec backend python -m app.cli reset-password --username <nama>
```

| Hak akses | Viewer | Admin |
|---|:-:|:-:|
| Overview, Real-time, History, Power Quality, Devices, dan melihat Alarms | Ya | Ya |
| Acknowledge alarm | Tidak | Ya |
| Kelola akun, perangkat, dan ambang alarm | Tidak | Ya |
| Lihat audit log | Tidak | Ya |
| Ganti password sendiri | Ya | Ya |

Sesi memakai JWT di cookie `httpOnly` (`SameSite=Lax`). Halaman monitoring,
endpoint data, dan WebSocket memerlukan login; health check dan endpoint
autentikasi tersedia untuk keperluan masing-masing tanpa sesi. Admin pertama
dikelola melalui CLI. Perubahan password, role, atau status akun dapat
mengakhiri sesi pengguna terkait.

Frontend dan backend harus diakses menggunakan hostname yang sama, misalnya
keduanya melalui `localhost` atau keduanya melalui `192.168.1.10`, agar cookie
sesi dapat digunakan. Untuk akses LAN, tambahkan origin frontend ke
`CORS_ORIGINS`. Jika aplikasi menggunakan HTTPS, aktifkan `COOKIE_SECURE=true`.

Pembatasan login memakai Redis dalam jendela 15 menit: maksimum 5 kegagalan
per pasangan IP/akun, 20 per IP, 10 per akun, dan 10.000 secara global.

## Akuisisi dan perangkat

Mode default adalah `ACQUISITION_MODE=simulator`; telemetry sintetis mengalir
melalui jalur MQTT dan backend yang sama tanpa membutuhkan meter fisik. Untuk
membaca meter sungguhan:

1. Atur `ACQUISITION_MODE=modbus` di `.env`, lalu jalankan ulang acquisition:

   ```bash
   docker compose up -d --build acquisition
   ```

2. Pastikan setiap perangkat aktif memiliki `modbus_host`, `modbus_port`,
   `modbus_address`, serta model yang sesuai di halaman **Admin > Kelola
   Device** atau database.
3. Verifikasi alamat gateway, slave ID, konektivitas jaringan, dan mapping
   register meter sebelum menggunakan data sebagai pembacaan operasional.

Profil Modbus yang tersedia saat ini:

- SIEMENS PAC3220
- LOVATO DMG510
- CEWE Elite440
- ACREL AMC96
- WEIDMULLER EM220

Model yang dipilih sebagai **Lainnya** dapat dicatat pada inventaris, tetapi
belum dapat dibaca pada mode Modbus sampai profil register-nya ditambahkan.
Tambahkan model dengan nama yang sama ke `PROFILES` dan `MODEL_CATALOG` di
`backend/app/acquisition/profiles.py`. Perangkat yang dinonaktifkan berhenti
dipoll setelah daftar perangkat dimuat ulang (maksimal sekitar 60 detik);
riwayat pembacaannya tetap tersimpan.

Role perangkat yang umum adalah `incoming`, `outcoming`, dan `distribution`.
Hanya meter `incoming` yang dijumlahkan sebagai total daya dan energi sistem;
role lain tetap tersedia untuk pemantauan per meter. Pilihan **Lainnya** untuk
role atau jalur merupakan metadata. Jalur fisik tidak mengganti protokol
akuisisi: worker tetap membaca melalui Modbus TCP ke host dan port perangkat.

## Menjalankan frontend

```bash
cd frontend
npm install
npm run dev
```

Buka `http://localhost:3000`. Secara default frontend mengakses API pada port
4000 di hostname yang sama dengan halaman. Atur `NEXT_PUBLIC_API_URL` jika API
berada pada origin lain. WebSocket menggunakan alamat API dengan skema `ws://`
atau `wss://`; atur `NEXT_PUBLIC_WS_URL` hanya jika alamat WebSocket berbeda.
Untuk akses LAN, host frontend dan backend harus cocok seperti penjelasan
cookie di atas.

Tanpa konfigurasi demo, kegagalan API atau ketiadaan data ditampilkan sebagai
error/keadaan kosong—frontend tidak mengarang pembacaan. Untuk presentasi
tanpa backend, aktifkan `NEXT_PUBLIC_DEMO_MODE=true` sebelum menjalankan atau
membangun frontend; UI akan menandai data fixture sebagai **Mode demo**.
Mode simulator berbeda: ia membutuhkan layanan backend, database, dan MQTT,
serta mengirim telemetry sintetis melalui sistem.

## API dan notifikasi

- Dokumentasi interaktif: `http://localhost:4000/docs`.
- Health check publik: `GET /health`.
- Data monitoring: `/api/devices`, `/api/readings`, `/api/energy`,
  `/api/summary/today`, dan `/api/alarms` (memerlukan login).
- Alarm: `POST /api/alarms/{id}/acknowledge` (admin).
- WebSocket real-time: `/ws` (memerlukan cookie sesi).
- Endpoint debug `POST /internal/ingest` tidak tersedia kecuali
  `INGEST_API_KEY` diisi; bila diaktifkan, request wajib mengirim header
  `X-API-Key`.

Pelaporan insiden dan notifikasi Telegram nonaktif secara default
(`ERROR_REPORTING_ENABLED=false`). Untuk mengaktifkannya, isi
`TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID`, atur
`ERROR_REPORTING_ENABLED=true`, lalu jalankan ulang backend dan acquisition.
Notifikasi alarm critical memakai fasilitas reporter yang sama, sehingga
notifikasi tersebut juga nonaktif saat sakelar ini `false`. Lihat
[README backend](backend/README.md) untuk detail perilaku, konfigurasi, dan
batasan notifikasi.

Alarm baru aktif setelah kondisi abnormal bertahan sekitar 30 detik dan
dibersihkan setelah kondisi normal bertahan sekitar 30 detik. Status perangkat
berubah menjadi warning setelah tidak ada telemetry lebih dari 30 detik dan
critical/offline setelah lebih dari 180 detik. Nilai ambang alarm dapat
dikelola admin; rincian aturan ada di [Inventaris Perhitungan](docs/calculations.md).

## Database dan migrasi

Untuk volume database baru, Compose menjalankan SQL dari `database/init/`:
extension, skema, dan seed awal 18 perangkat. Host Modbus di data seed adalah
placeholder dan harus disesuaikan dengan instalasi aktual.

File di `database/init/` hanya dijalankan saat volume database pertama kali
dibuat. Untuk database lama, **jangan jalankan ulang** file migrasi yang sudah
diterapkan. Periksa versi skema terlebih dahulu, lalu jalankan hanya migrasi
yang masih diperlukan secara berurutan dari `database/migrations/`:

`001-daily-energy-wib.sql` → `002-notification-state.sql` →
`003-aggregates-compression-retention.sql` →
`004-auth-device-management.sql` →
`005-device-role-transport-lainnya.sql` → `006-alarm-settings.sql` →
`007-lovato-capabilities.sql` → `008-amc96-capabilities.sql` →
`009-elite440-kvah-register.sql`.

Contoh (jalankan dari root repository di Bash/Git Bash; sesuaikan nama user
dan database bila berbeda):

```bash
docker compose exec -T db psql -U ems -d ems -v ON_ERROR_STOP=1 < database/migrations/001-daily-energy-wib.sql
```

Ulangi hanya untuk berkas yang belum diterapkan dan tetap ikuti urutan
migrasinya. Setelah database baru diinisialisasi dari `database/init/` atau
database lama sudah mencapai skema legacy yang sesuai, catat baseline
Alembic satu kali—revisi baseline ini tidak mengubah skema:

```bash
docker compose exec backend alembic upgrade head
```

Perubahan skema baru selanjutnya dibuat sebagai revisi Alembic dan ditinjau
sebelum diterapkan. Contoh membuat revisi dari container serta menyimpan
berkasnya ke workspace:

```bash
docker compose run --rm -v ./backend:/app backend alembic revision --autogenerate -m "deskripsi perubahan"
docker compose exec backend alembic upgrade head
```

Tinjau dan lengkapi revisi, terutama untuk objek TimescaleDB yang mungkin tidak
terdeteksi autogenerate. Jangan mengubah urutan atau menghapus revisi yang
sudah diterapkan.

Data mentah `readings` dan `phase_readings` dikompresi setelah 7 hari dan
dihapus setelah 90 hari. Continuous aggregate dipertahankan untuk histori.
Query raw dibatasi 7 hari dan setiap respons time-series dibatasi maksimal
20.000 titik. Hari operasional dan agregasi harian memakai zona waktu
`Asia/Jakarta` (WIB). Histori energi pendek dibaca dari agregat 1 menit;
rentang panjang memakai agregat harian untuk hari lengkap dan agregat 15 menit
untuk tepi rentang. Untuk detail sumber data dan perhitungan, lihat
[Inventaris Perhitungan](docs/calculations.md) dan [Data Model](docs/data-model.md).

Untuk membuat backup database saat service aktif:

```powershell
py .\scripts\backup_db.py
```

Backup custom-format disimpan di `backups/` (diabaikan Git). Lihat
[dokumentasi scripts](scripts/README.md) untuk opsi lainnya.

## Pengujian

Tes backend:

```bash
cd backend
pip install -r requirements-dev.txt
pytest
```

Build frontend:

```bash
cd frontend
npm install
npm run build
```

## Dokumentasi

- [Arsitektur sistem](docs/architecture.md)
- [Model data](docs/data-model.md)
- [Spesifikasi parameter](docs/parameter-specification.md)
- [Inventaris perhitungan](docs/calculations.md)
- [Rancangan deteksi losses](docs/loss-detection-design.md)
- [Dokumen UAT](docs/UAT.md)
- [Flowchart program](docs/program-flowchart.md) · [diagram draw.io](docs/program-flowcharts.drawio)
- [Matriks hak akses dan diagram user role](docs/user-role.md)
- [Laporan audit](docs/audit-report.md)
- [Dokumentasi backend](backend/README.md)
- [Dokumentasi scripts](scripts/README.md)
