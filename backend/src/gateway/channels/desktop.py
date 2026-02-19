"""Desktop WebSocket Channel.

Maps to design doc 01-gateway.md §5 (DesktopChannel).

Unlike IM channels that poll/listen continuously, DesktopChannel
handles individual WebSocket connections initiated by the Tauri desktop app.

Lifecycle per connection:
  1. Authenticate (loopback trust or token).
  2. Accept the connection.
  3. Subscribe to EventBus for outbound delivery.
  4. Read loop: parse ClientFrame → build InboundMessage → deliver.
  5. Clean up on disconnect.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect

from src.config.settings import Settings
from src.event_bus import EventBus
from src.exceptions import AuthenticationError
from src.gateway.auth import authenticate_ws
from src.gateway.channels.base import BaseChannel, OnInbound, OnSessionStart
from src.gateway.router import build_inbound
from src.protocol.enums import (
    ChannelName,
    ClientFrameType,
    ServerFrameType,
)
from src.protocol.messages import OutboundEvent
from src.protocol.wire import ClientFrame, ServerFrame

logger = logging.getLogger(__name__)


class DesktopChannel(BaseChannel):
    """Desktop WebSocket Channel.

    Manages per-connection WebSocket lifecycle with loopback trust / token
    authentication and Wire Protocol (ClientFrame/ServerFrame).

    * ``start``/``stop`` are no-ops — connections are client-initiated.
    * ``send`` pushes a ServerFrame to the active WebSocket for a session.
    * ``handle_connection`` encapsulates the full WS lifecycle.
    """

    name = ChannelName.DESKTOP

    def __init__(
        self,
        *,
        settings: Settings,
        event_bus: EventBus,
        on_inbound: OnInbound,
        on_session_start: OnSessionStart | None = None,
    ) -> None:
        super().__init__(on_inbound=on_inbound, on_session_start=on_session_start)
        self._settings = settings
        self._event_bus = event_bus
        self._active_connections: dict[str, WebSocket] = {}

    async def start(self) -> None:
        logger.info("DesktopChannel ready (waiting for WebSocket connections)")

    async def stop(self) -> None:
        self._active_connections.clear()
        logger.info("DesktopChannel stopped")

    async def send(
        self,
        session_id: str,
        content: str,
        media: list[dict[str, Any]] | None = None,
    ) -> None:
        ws = self._active_connections.get(session_id)
        if ws is None:
            return
        frame = ServerFrame(
            type=ServerFrameType.AGENT_MESSAGE,
            payload={"content": content, "media": media or []},
        )
        try:
            await ws.send_json(frame.model_dump(mode="json"))
        except Exception:
            logger.debug("Failed to push to Desktop session %s", session_id)

    async def handle_connection(
        self,
        ws: WebSocket,
        session_id: str,
    ) -> None:
        """Handle a single WebSocket connection lifecycle."""
        # 1. Auth (DesktopChannel-specific: loopback trust / token)
        try:
            identity = await authenticate_ws(ws, self._settings)
        except AuthenticationError as exc:
            logger.warning("WS auth failed for session %s: %s", session_id, exc)
            await ws.close(code=4001, reason="Authentication failed")
            return

        # 2. Accept
        await ws.accept()
        self._active_connections[session_id] = ws
        logger.info("WS accepted session=%s identity=%s", session_id, identity)

        # 3. Subscribe outbound via EventBus
        async def _push_outbound(event: OutboundEvent) -> None:
            type_map = {
                "thought": ServerFrameType.AGENT_THOUGHT,
                "message": ServerFrameType.AGENT_MESSAGE,
                "status": ServerFrameType.STATUS_UPDATE,
            }
            frame_type = type_map.get(event.type, ServerFrameType.AGENT_MESSAGE)
            frame = ServerFrame(
                type=frame_type,
                payload=event.model_dump(mode="json"),
            )
            try:
                await ws.send_json(frame.model_dump(mode="json"))
            except Exception:
                logger.debug("Failed to push outbound to session %s", session_id)

        sub_id = await self._event_bus.subscribe(
            f"session:{session_id}", _push_outbound
        )

        # 4. Read loop
        try:
            while True:
                raw = await ws.receive_json()
                try:
                    client_frame = ClientFrame.model_validate(raw)
                except Exception:
                    logger.warning(
                        "Invalid frame from session %s: %s", session_id, raw
                    )
                    continue

                if client_frame.type == ClientFrameType.CHAT_SEND:
                    content = client_frame.payload.get("content", "")
                    media_list = client_frame.payload.get("media", [])
                    inbound = build_inbound(
                        channel=ChannelName.DESKTOP,
                        sender_id=identity,
                        session_id=session_id,
                        content=content,
                        media=media_list,
                    )
                    await self._on_inbound(inbound)
        except WebSocketDisconnect:
            logger.info("WS disconnected session=%s", session_id)
        except Exception:
            logger.exception("WS error session=%s", session_id)
        finally:
            # 5. Cleanup
            self._active_connections.pop(session_id, None)
            await self._event_bus.unsubscribe(sub_id)
