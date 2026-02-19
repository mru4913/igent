"""Pydantic Settings configuration management."""

from pydantic import BaseModel
from pydantic_settings import BaseSettings

from src.constants import DEFAULT_HOST, DEFAULT_PORT, DRAIN_MERGE_WINDOW_MS


class TelegramSettings(BaseModel):
    """Telegram bot configuration (env prefix: IGENT_TELEGRAM_)."""

    enabled: bool = False
    bot_token: str = ""
    allowed_users: list[int] = []


class Settings(BaseSettings):
    """Application settings loaded from environment variables.

    All fields can be overridden via ``IGENT_`` prefixed env vars.
    Nested models use ``_`` as delimiter, e.g. ``IGENT_TELEGRAM_ENABLED``.
    """

    model_config = {
        "env_prefix": "IGENT_",
        "env_nested_delimiter": "_",
    }

    host: str = DEFAULT_HOST
    port: int = DEFAULT_PORT
    debug: bool = False
    auth_token: str = ""
    pairing_code: str = ""
    drain_merge_window_ms: int = DRAIN_MERGE_WINDOW_MS

    log_level: str = "INFO"
    telegram: TelegramSettings = TelegramSettings()
