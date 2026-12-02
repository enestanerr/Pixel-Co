import os
from dataclasses import dataclass
from functools import lru_cache

APP_ENV = os.getenv("APP_ENV", "production")
UPLOAD_DIR = os.getenv("UPLOAD_DIR", "uploads")


@dataclass(frozen=True)
class Settings:
    database_url: str
    jwt_key: str
    notify_webhook_url: str | None


@lru_cache
def get_settings() -> Settings:
    return Settings(
        database_url=os.environ["DATABASE_URL"],
        jwt_key=os.environ["JWT_SECRET"],
        notify_webhook_url=os.getenv("NOTIFY_WEBHOOK_URL"),
    )
