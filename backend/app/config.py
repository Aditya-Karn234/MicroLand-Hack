"""Environment-driven settings. Never hardcode secrets: copy .env.example to .env."""

from functools import lru_cache
from zoneinfo import ZoneInfo

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    database_url: str = "sqlite:///./aayumitra.db"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash"  # accurate
    gemini_fast_model: str = "gemini-3.5-flash-lite"  # ~2s; used when the accurate one is slow
    llm_timeout_seconds: float = 15.0
    # Reading a photo takes ~11s even with low thinking; seniors see "Reading the prescription…" meanwhile.
    llm_scan_timeout_seconds: float = 30.0

    jwt_secret: str = "change-me-in-production"
    caregiver_token_minutes: int = 15

    # All schedule times (HH:MM) are wall-clock times in this zone.
    app_timezone: str = "Asia/Kolkata"

    cors_origins: str = (
        "http://localhost:5174,http://127.0.0.1:5174,http://localhost:4173,capacitor://localhost,http://localhost,https://localhost"
    )

    demo_mode: bool = True
    # Real numbers for a live "Call Caregiver" demo go in backend/.env (git-ignored), never in code.
    demo_caregiver_name: str = "Rahul (son)"
    demo_caregiver_phone: str = "+919800000001"
    demo_doctor_phone: str = "+919800000002"

    # Missed-dose policy (CLAUDE.md §5.2.5)
    snooze_minutes: int = 15
    max_snoozes: int = 3
    missed_after_minutes: int = 60

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.app_timezone)

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def sqlalchemy_url(self) -> str:
        url = self.database_url
        # Render/Supabase hand out postgres:// URLs; SQLAlchemy needs an explicit driver.
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
