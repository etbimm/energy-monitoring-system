-- Hapus status insiden eksternal yang tidak lagi digunakan.
--
-- Jalankan:
--   docker exec -i ems-db-1 psql -U ems -d ems < database/migrations/010-drop-notification-state.sql

DROP TABLE IF EXISTS notification_state;
