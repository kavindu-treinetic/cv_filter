"""Application settings, read from environment variables and .env files."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_DIR = BACKEND_DIR.parent


class Settings(BaseSettings):
    # later files win: backend/.env overrides <repo>/.env; real env vars override both
    model_config = SettingsConfigDict(
        env_file=(REPO_DIR / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "CV Filter API"

    # MongoDB
    mongo_uri: str = "mongodb://localhost:27017"
    mongo_db: str = "cv_filter"

    # Auth
    jwt_secret: str = "change-me"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 480

    # LLM (Ollama)
    ollama_url: str = "http://localhost:11434"
    ollama_model: str = "gemma4:26b"
    ollama_num_ctx: int = 16384
    ollama_timeout_seconds: float = 120.0
    llm_max_attempts: int = 3
    llm_max_concurrency: int = 1
    llm_breaker_threshold: int = 5
    llm_breaker_cooldown_seconds: int = 60

    # Files
    upload_dir: Path = REPO_DIR / "data" / "uploads"
    max_upload_mb: int = 5

    # Extraction
    extractor_version: int = 1
    max_cv_chars: int = 40_000
    max_jd_chars: int = 15_000

    # HTTP
    cors_origins: str = "http://localhost:5173,http://localhost:3000,http://localhost:8080"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


@lru_cache
def get_settings() -> Settings:
    return Settings()
