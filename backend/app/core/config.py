from functools import lru_cache
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "Equipment Feedback & Assessment Management System"
    APP_ENV: str = "development"
    DATABASE_URL: str = "sqlite:///./efams_local.db"

    JWT_SECRET_KEY: str = "efams-dev-confidential-change-in-production-9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_SESSION_EXPIRE_DAYS: int = 1
    AUTH_RATE_LIMIT_PER_MINUTE: int = 10
    ACCOUNT_LOCKOUT_MAX_ATTEMPTS: int = 5
    ACCOUNT_LOCKOUT_MINUTES: int = 15
    PASSWORD_MIN_LENGTH: int = 8
    PASSWORD_HISTORY_COUNT: int = 3
    PASSWORD_EXPIRY_DAYS: int = 90

    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"

    INITIAL_SUPERADMIN_USERNAME: str = "superadmin"
    INITIAL_SUPERADMIN_PASSWORD: str = "SuperAdmin@2026!"
    INITIAL_SUPERADMIN_FULLNAME: str = "HQ Central Command - Super Admin"
    SEED_DEMO_DATA: bool = True

    # Optional fast local llama.cpp (llama-server) or HQ vLLM OpenAI-compatible endpoint
    # e.g. http://127.0.0.1:8081 (runs Gemma 3 GGUF Q4_K_M at 50-75 tok/s, ~10-15s/form)
    LLM_ENDPOINT_URL: str = ""
    LLM_MODEL_NAME: str = "gemma-3-4b-it"
    PREWARM_AI_ON_STARTUP: bool = True

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
