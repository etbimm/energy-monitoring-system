from functools import lru_cache

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../.env"), extra="ignore")

    database_url: str = "postgresql+asyncpg://ems:ems@localhost:5432/ems"
    redis_url: str = "redis://localhost:6379/0"

    # Mode aplikasi: "development" atau "production". Di production, backend
    # menolak start bila JWT_SECRET belum diisi (lihat validator di bawah).
    environment: str = "development"

    mqtt_host: str = "localhost"
    mqtt_port: int = 1883
    mqtt_username: str | None = None
    mqtt_password: str | None = None
    mqtt_topic_prefix: str = "ems"

    telegram_bot_token: str | None = None
    telegram_chat_id: str | None = None
    error_reporting_enabled: bool = False

    # Endpoint debug /internal/ingest nonaktif bila kosong. Bila diisi,
    # request wajib membawa header `X-API-Key` dengan nilai ini.
    ingest_api_key: str | None = None

    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Login: sesi disimpan sebagai JWT di cookie httpOnly. Bila JWT_SECRET
    # kosong, secret acak dibuat saat start (semua sesi hilang tiap restart).
    jwt_secret: str | None = None
    jwt_expire_minutes: int = 480
    session_cookie_name: str = "ems_session"
    # True bila dashboard diakses lewat HTTPS.
    cookie_secure: bool = False

    poll_interval: int = 5
    acquisition_mode: str = "simulator"  # simulator | modbus
    modbus_timeout: float = 2.0

    # Zona waktu lokal pabrik untuk batas "hari ini" dan bucket harian.
    timezone: str = "Asia/Jakarta"

    # Alarm baru aktif bila kondisi abnormal bertahan >= on_delay, dan baru
    # normal bila kondisi normal (di luar deadband) bertahan >= off_delay.
    alarm_on_delay_seconds: int = 30
    alarm_off_delay_seconds: int = 30

    offline_warning_seconds: int = 30
    offline_critical_seconds: int = 180

    @field_validator("mqtt_username", "mqtt_password", "ingest_api_key", "jwt_secret", mode="before")
    @classmethod
    def empty_to_none(cls, value: str | None) -> str | None:
        if value == "":
            return None
        return value

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value: str) -> str:
        import re
        from zoneinfo import ZoneInfo

        if not re.fullmatch(r"[A-Za-z0-9_+\-/]+", value):
            raise ValueError("timezone tidak valid")
        ZoneInfo(value)
        return value

    @property
    def tz(self):
        from zoneinfo import ZoneInfo

        return ZoneInfo(self.timezone)

    @field_validator("jwt_secret")
    @classmethod
    def strong_jwt_secret(cls, value: str | None) -> str | None:
        if value is not None and len(value) < 32:
            raise ValueError("JWT_SECRET minimal 32 karakter")
        return value

    @field_validator("environment")
    @classmethod
    def normalize_environment(cls, value: str) -> str:
        value = value.strip().lower()
        if not value:
            raise ValueError("ENVIRONMENT tidak boleh kosong")
        if value not in {"development", "dev", "production", "prod"}:
            raise ValueError("ENVIRONMENT harus 'development' atau 'production'")
        return value

    @property
    def is_production(self) -> bool:
        return self.environment in {"production", "prod"}

    @model_validator(mode="after")
    def require_jwt_secret_in_production(self) -> "Settings":
        # Di production, secret acak sementara tidak boleh dipakai: setiap
        # restart akan melogout semua user dan token tidak bisa diverifikasi
        # lintas replika. Gagalkan start agar kesalahan konfigurasi cepat terlihat.
        if self.is_production and not self.jwt_secret:
            raise ValueError(
                "JWT_SECRET wajib diisi (minimal 32 karakter) saat "
                "ENVIRONMENT=production. Isi nilainya di .env sebelum menjalankan backend."
            )
        return self

    @field_validator("jwt_expire_minutes")
    @classmethod
    def positive_expiry(cls, value: int) -> int:
        if value < 5:
            raise ValueError("JWT_EXPIRE_MINUTES minimal 5")
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
