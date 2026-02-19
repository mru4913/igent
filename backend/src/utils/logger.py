"""Centralised logging configuration."""

from __future__ import annotations

import logging
from logging.handlers import TimedRotatingFileHandler
from typing import TYPE_CHECKING

from src.constants import LOGS_DIR

if TYPE_CHECKING:
    from src.config.settings import Settings

_LOG_FORMAT = (
    "[%(name)s][%(asctime)s][%(filename)s:%(lineno)d] %(levelname)s %(message)s"
)


def setup_logging(settings: Settings) -> None:
    """Configure the root logger once at startup.

    All modules using ``logging.getLogger(__name__)`` inherit this
    configuration automatically.
    """
    level = getattr(logging, settings.log_level.upper(), logging.INFO)
    root = logging.getLogger()
    root.setLevel(level)

    formatter = logging.Formatter(_LOG_FORMAT)

    console = logging.StreamHandler()
    console.setLevel(level)
    console.setFormatter(formatter)
    root.addHandler(console)

    LOGS_DIR.mkdir(parents=True, exist_ok=True)
    file_handler = TimedRotatingFileHandler(
        LOGS_DIR / "igent.log",
        when="midnight",
        backupCount=7,
        encoding="utf-8",
    )
    file_handler.setLevel(level)
    file_handler.setFormatter(formatter)
    root.addHandler(file_handler)

    for noisy in ("uvicorn.access", "httpx", "httpcore"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
