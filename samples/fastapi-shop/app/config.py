from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Shop settings, read from SHOP_* environment variables or the .env file."""

    model_config = SettingsConfigDict(env_prefix="SHOP_", env_file=".env", extra="ignore")

    secret_key: str
    token_ttl_minutes: int = 60


@lru_cache
def get_settings() -> Settings:
    return Settings()
