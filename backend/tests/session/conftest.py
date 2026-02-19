"""Shared fixtures for session-layer tests."""

from __future__ import annotations

import pytest

import src.session.persistence as _persistence_mod
from src.event_bus import EventBus


@pytest.fixture(autouse=True)
def _isolate_sessions_dir(tmp_path, monkeypatch):
    """Redirect SESSIONS_DIR to a per-test temp directory.

    Patches the *module-level* name inside ``persistence.py`` so that
    ``SessionStore.__init__`` picks up the test directory.  Each pytest
    ``tmp_path`` is unique per test, guaranteeing complete isolation.
    """
    test_sessions = tmp_path / "sessions"
    test_sessions.mkdir()
    monkeypatch.setattr(_persistence_mod, "SESSIONS_DIR", test_sessions)


@pytest.fixture
def event_bus():
    return EventBus()
