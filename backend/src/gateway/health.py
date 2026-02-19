"""Health check module.

Maps to design doc 01-gateway.md §8 (Health Check).
Provides /health HTTP endpoint for liveness checks and monitoring.
"""

from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter

router = APIRouter()


class HealthChecker:
    """Health checker for monitoring service uptime."""

    def __init__(self) -> None:
        self.start_time = time.monotonic()

    def reset(self) -> None:
        """Reset the start time."""
        self.start_time = time.monotonic()

    def get_uptime(self) -> float:
        """Get service uptime in seconds."""
        return round(time.monotonic() - self.start_time, 2)

    def get_active_session_count(self) -> int:
        """Get active session count.

        TODO: Retrieve from SessionManager.
        """
        return 0


# Default health checker instance
health_checker = HealthChecker()


def init_health() -> None:
    """Record the application start time."""
    health_checker.reset()


@router.get("/health")
async def health() -> dict[str, Any]:
    """Return service health status and uptime in seconds."""
    return {
        "status": "ok",
        "uptime": health_checker.get_uptime(),
        "activeSessions": health_checker.get_active_session_count(),
    }


def build_health_response(
    active_sessions: int = 0,
) -> dict[str, Any]:
    """Build health check response.

    Args:
        active_sessions: Number of active sessions

    Returns:
        Dictionary conforming to health check protocol
    """
    return {
        "status": "ok",
        "uptime": health_checker.get_uptime(),
        "activeSessions": active_sessions,
    }
