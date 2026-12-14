"""ConvertIt Configuration and Settings."""

from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables and .env file."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    PORT: int = 8000
    ENVIRONMENT: Literal["development", "production", "test"] = "development"
    ALLOWED_ORIGINS: list[str] | str = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
    ]
    ACCESS_CODE: str | None = None
    # Proxies in front of the app that append to X-Forwarded-For. None (unset) means
    # "auto": 2 on Render (Cloudflare edge + Render's proxy), 0 elsewhere. See
    # proxy_hops() and .env.example.
    TRUSTED_PROXY_HOPS: int | None = Field(default=None, ge=0, le=10)
    # Render sets RENDER=true in every service's environment.
    RENDER: bool = False
    # Header set by the edge proxy that always holds the real client IP and that
    # clients can't spoof (e.g. "true-client-ip" or "cf-connecting-ip" behind Cloudflare).
    # Takes precedence over X-Forwarded-For when present.
    CLIENT_IP_HEADER: str | None = None

    QUEUE_BACKEND: Literal["memory", "redis"] = "memory"
    REDIS_URL: str = "redis://localhost:6379/0"

    TMP_DIR: str = "/tmp/convertit"
    ENABLE_YOUTUBE: bool = True

    MAX_UPLOAD_MB: int = 25
    YT_MAX_DURATION_MIN: int = 60
    YT_MAX_FILESIZE_MB: int = 300
    YT_MAX_HEIGHT: int = 1080

    JOB_TIMEOUT_YOUTUBE_SEC: int = 900
    JOB_TIMEOUT_HEAVY_SEC: int = 180
    JOB_RESULT_TTL_MIN: int = 15
    JOB_RECORD_TTL_MIN: int = 60

    CONCURRENCY_HEAVY: int = 1
    CONCURRENCY_YOUTUBE: int = 1
    CONCURRENCY_LIGHT: int = 2

    MAX_QUEUE_LENGTH: int = 20
    MAX_ACTIVE_JOBS_PER_IP: int = 2
    RATE_LIMIT_PER_MIN: int = 60
    JOB_CREATES_PER_10MIN: int = 20

    MAX_TMP_DISK_MB: int = 2000
    MIN_FREE_MEM_MB: int = 300
    SHUTDOWN_GRACE_SEC: int = 30

    YT_COOKIES_FILE: str | None = None
    YT_PROXY: str | None = None

    GEMINI_API_KEY: str | None = None
    GEMINI_BASE_URL: str = "https://generativelanguage.googleapis.com/v1beta/openai/"
    GEMINI_MODEL: str = "gemini-3.1-flash-lite"

    @field_validator("ALLOWED_ORIGINS", mode="before")
    @classmethod
    def parse_allowed_origins(cls, value: object) -> list[str]:
        if isinstance(value, str):
            if value.startswith("[") and value.endswith("]"):
                import json

                parsed = json.loads(value)
                if isinstance(parsed, list):
                    return [str(item).strip() for item in parsed if str(item).strip()]
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        if isinstance(value, list):
            return [str(origin).strip() for origin in value if str(origin).strip()]
        return []

    def proxy_hops(self) -> int:
        """How many X-Forwarded-For entries (from the right) were added by our own proxies.

        On Render a request passes Cloudflare and then Render's proxy; the header
        reaches the app as "<client>, <cloudflare edge>" (anything further left is
        whatever the client sent), so the client is 2 from the right.
        """
        if self.TRUSTED_PROXY_HOPS is not None:
            return self.TRUSTED_PROXY_HOPS
        return 2 if self.RENDER else 0

    def validate_production(self) -> None:
        """Validate production constraints according to Section 9.3."""
        if self.ENVIRONMENT == "production":
            if not self.ALLOWED_ORIGINS:
                raise ValueError("ALLOWED_ORIGINS must not be empty in production.")
            if "*" in self.ALLOWED_ORIGINS:
                raise ValueError("ALLOWED_ORIGINS must not contain wildcard '*' in production.")


settings = Settings()
