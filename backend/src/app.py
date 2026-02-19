"""FastAPI application factory.

Wires together all Gateway-layer components:
  Settings → EventBus → ChannelManager (Desktop / Telegram / …) → SessionManager
"""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, WebSocket

from src.config.settings import Settings
from src.event_bus import EventBus
from src.gateway.channels.desktop import DesktopChannel
from src.gateway.channels.manager import ChannelManager
from src.gateway.filter import DrainMergeFilter
from src.gateway.health import init_health
from src.gateway.health import router as health_router
from src.protocol.enums import OutboundType
from src.protocol.messages import InboundMessage, OutboundEvent
from src.session.manager import SessionManager
from src.session.session import Session

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build and return the FastAPI application."""
    settings = settings or Settings()
    event_bus = EventBus()
    session_manager = SessionManager(
        event_bus=event_bus,
        session_idle_ttl_s=600,
        eviction_interval_s=300,
    )
    channel_manager = ChannelManager(event_bus=event_bus)

    # ── Runtime Integration (Stub) ───────────────────────────────────
    async def _mock_runtime_processor(
        session: Session, message: InboundMessage
    ) -> AsyncIterator[None]:
        import uuid
        from datetime import UTC, datetime

        reply = OutboundEvent(
            session_id=session.id,
            type=OutboundType.MESSAGE,
            content=f"[echo] {message.content}",
        )
        await event_bus.publish(f"session:{session.id}", reply)
        session.store.append_outbound(
            message_id=str(uuid.uuid4()),
            parent_id=None,
            session_id=session.id,
            role="assistant",
            content=[{"type": "text", "text": reply.content}],
            timestamp=int(datetime.now(UTC).timestamp()),
        )
        yield

    session_manager.set_processor(_mock_runtime_processor)

    # ── Inbound Handler ──────────────────────────────────────────────
    async def _on_inbound(message: InboundMessage) -> None:
        await session_manager.enqueue(message.session_id, message)

    # ── Auto-subscribe outbound on first inbound from a channel ─────
    async def _on_session_start(session_id: str, channel_name: str) -> None:
        await channel_manager.ensure_outbound(session_id, channel_name)

    # ── Desktop Channel ──────────────────────────────────────────────
    desktop_channel = DesktopChannel(
        settings=settings,
        event_bus=event_bus,
        on_inbound=_on_inbound,
        on_session_start=_on_session_start,
    )
    channel_manager.register("desktop", desktop_channel)

    # ── Lifespan ─────────────────────────────────────────────────────
    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        init_health()
        await session_manager.start()

        if settings.telegram.enabled and settings.telegram.bot_token:
            try:
                from src.gateway.channels.telegram import TelegramChannel

                drain_filter = DrainMergeFilter(
                    window_ms=settings.drain_merge_window_ms
                )
                tg = TelegramChannel(
                    bot_token=settings.telegram.bot_token,
                    allowed_users=settings.telegram.allowed_users,
                    event_bus=event_bus,
                    on_inbound=_on_inbound,
                    on_session_start=_on_session_start,
                    drain_filter=drain_filter,
                )
                channel_manager.register("telegram", tg)
            except ImportError as exc:
                logger.warning(
                    "Telegram channel unavailable (missing dependency): %s", exc
                )

        await channel_manager.start_all()
        logger.info("Igent started on %s:%s", settings.host, settings.port)

        yield

        await channel_manager.stop_all()
        await session_manager.stop()
        logger.info("Igent shutdown complete")

    app = FastAPI(title="Igent Gateway", version="0.1.0", lifespan=lifespan)

    # ── Routes ───────────────────────────────────────────────────────
    app.include_router(health_router)

    @app.websocket("/ws/chat/{session_id}")
    async def ws_chat(ws: WebSocket, session_id: str) -> None:
        await desktop_channel.handle_connection(ws, session_id)

    return app
