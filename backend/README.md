# Backend EMS

FastAPI + PostgreSQL/TimescaleDB + MQTT (Mosquitto) + akuisisi Modbus (`pymodbus`).

## Tanggung jawab

- Worker akuisisi membaca meter (Modbus TCP) atau mode simulator
- Decode register per model (skala, word order, float vs integer)
- Publish JSON engineering ke MQTT
- API subscribe MQTT, hitung PF & kVAh, simpan ke TimescaleDB
- REST + WebSocket untuk frontend

## Struktur

```
backend/
|- app/
|  |- main.py              FastAPI (REST + WebSocket)
|  |- api/                 endpoint
|  |- services/            ingest, MQTT, query
|  |- acquisition/         pymodbus + profil + decoder
|  |- models.py            SQLAlchemy
|  `- schemas.py           kontrak JSON (camelCase)
|- tests/
|- Dockerfile
|- requirements.txt       dependency runtime (versi dikunci)
`- requirements-dev.txt   + pytest (tidak masuk image)
```

## Endpoint

```
GET  /health
GET  /api/devices
GET  /api/devices/{device_code}
GET  /api/devices/{device_code}/latest
GET  /api/readings?device=&from=&to=&bucket=5m&role=incoming
GET  /api/summary/today
WS   /ws
POST /internal/ingest          # debug tanpa MQTT; nonaktif kecuali INGEST_API_KEY diisi (header X-API-Key)
```

`bucket`: `raw` | `1m` | `5m` | `15m` | `1h` | `1d`

Total daya/energi hanya menjumlahkan meter `role=incoming`.

## Menjalankan (Docker, disarankan)

Dari root repo:

```bash
docker compose up --build
```

- API: http://localhost:4000/docs
- Postgres: localhost:5432
- MQTT: localhost:1883

Mode default akuisisi: `simulator` (tidak butuh meter fisik).
Untuk poll meter sungguhan:

```bash
ACQUISITION_MODE=modbus docker compose up --build
```

Backend membaca `ENVIRONMENT` (default `development`). Di `production`,
`JWT_SECRET` (minimal 32 karakter) wajib diisi; backend menolak start bila
kosong. `docker compose` di root repo menjalankan backend dengan
`ENVIRONMENT=production`, jadi isi `JWT_SECRET` di `.env` terlebih dahulu.

Sesuaikan `modbus_host` / `modbus_address` di tabel `devices`.

Histori simulasi 30 hari (interval 15 menit, termasuk per fasa) **tidak lagi
dimuat otomatis** agar tidak tercampur dengan data meter asli. Untuk mengisinya
secara manual pada database pengembangan, jalankan dari root repository:

```bash
docker compose exec -T db psql -U ems -d ems -v ON_ERROR_STOP=1 < scripts/seed-history.sql
docker compose up --build -d acquisition
```

Skrip tersebut hanya untuk demo/pengembangan; jangan jalankan pada database
produksi atau database yang menyimpan data meter sungguhan. Ganti `ems` pada
perintah jika nama user/database di `.env` berbeda.

## Menjalankan lokal tanpa Docker API

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 4000
python -m app.acquisition
```

Database, Mosquitto, dan Redis tetap lewat `docker compose up db mqtt redis`.
Redis dipakai untuk pembatasan login bersama lintas worker dan tidak
dipublikasikan ke host. Backend yang dijalankan langsung di host memerlukan
Redis yang dapat dijangkau melalui `REDIS_URL` (default
`redis://localhost:6379/0`); login mengembalikan HTTP 503 bila Redis tidak
tersedia. Dalam jendela 15 menit, throttle membatasi 5 kegagalan per kombinasi
IP/akun, 20 per IP, 10 per akun, dan 10.000 secara global. Broker MQTT wajib
login; gunakan akun sesuai konfigurasi di `.env`.

## Error log

Error backend, database, MQTT, dan acquisition dicatat pada log aplikasi.
Nilai kredensial disamarkan sebelum dicatat. Pelaporan error jaringan dari
frontend ke backend dinonaktifkan secara default; atur
`ERROR_REPORTING_ENABLED=true` di `.env` untuk mengaktifkan endpoint yang
dibatasi per alamat IP. Laporan tersebut hanya masuk ke log backend.

Lihat log dengan:

```powershell
docker compose logs -f backend acquisition
```

## Tes

```bash
cd backend
pip install -r requirements-dev.txt
pytest
```
