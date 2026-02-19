"""Gateway layer — all communication channels and supporting infrastructure."""

from src.gateway.health import router as health_router

__all__ = ["health_router"]
