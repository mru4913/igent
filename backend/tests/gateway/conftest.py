"""Pytest configuration and fixtures for Gateway tests."""

from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient

import src.session.persistence as _persistence_mod
from src.app import create_app
from src.config.settings import Settings
from src.event_bus import EventBus
from src.gateway.filter import DrainMergeFilter


@pytest.fixture(autouse=True)
def _isolate_sessions_dir(tmp_path, monkeypatch):
    """Redirect SESSIONS_DIR to a per-test temp directory for app tests."""
    test_sessions = tmp_path / "sessions"
    test_sessions.mkdir()
    monkeypatch.setattr(_persistence_mod, "SESSIONS_DIR", test_sessions)


@pytest.fixture
def mock_settings():
    return Settings(
        auth_token="secret-token",
        drain_merge_window_ms=500
    )

@pytest.fixture
def event_bus():
    return EventBus()

@pytest.fixture
def drain_filter():
    return DrainMergeFilter(window_ms=100)  # fast window for tests

@pytest.fixture
def app(mock_settings):
    return create_app(mock_settings)

@pytest.fixture
def client(app):
    return TestClient(app)

@pytest.fixture
def mock_ws():
    ws = AsyncMock()
    ws.headers = {}
    ws.client = MagicMock()
    ws.client.host = "1.2.3.4"
    return ws
