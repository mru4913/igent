"""Uvicorn startup and lifecycle management."""

from __future__ import annotations

import uvicorn

from src.app import create_app
from src.config.settings import Settings


def run_server(settings: Settings | None = None) -> None:
    """Create the app and start Uvicorn."""
    settings = settings or Settings()
    app = create_app(settings)
    uvicorn.run(
        app,
        host=settings.host,
        port=settings.port,
        log_level=settings.log_level.lower(),
    )
