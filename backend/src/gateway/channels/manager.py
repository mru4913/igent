"""ChannelManager — start, stop, and register all channels."""

from __future__ import annotations

import asyncio
import logging
from typing import Any

from src.event_bus import EventBus
from src.gateway.channels.base import BaseChannel
from src.protocol.enums import OutboundType
from src.protocol.messages import OutboundEvent

logger = logging.getLogger(__name__)


class ChannelManager:
    """Registry that owns the lifecycle of every external channel.

    * ``register(name, channel)`` — add a channel.
    * ``start_all()`` / ``stop_all()`` — batch lifecycle.
    * ``subscribe_outbound(session_id, channel_name)`` — subscribe a
      channel to receive ``MESSAGE``-type outbound events for a session.
    * ``ensure_outbound(session_id, channel_name)`` — idempotent subscribe
      that skips already-subscribed sessions.
    """

    def __init__(self, *, event_bus: EventBus) -> None:
        self._channels: dict[str, BaseChannel] = {}
        self._event_bus = event_bus
        self._outbound_subs: dict[str, str] = {}  # "channel:session" → sub_id

    def register(self, name: str, channel: BaseChannel) -> None:
        """Register a channel under *name*."""
        self._channels[name] = channel
        logger.info("Channel registered: %s", name)

    async def start_all(self) -> None:
        """Start every registered channel concurrently."""
        if not self._channels:
            return

        async def _start_one(name: str, ch: BaseChannel) -> None:
            try:
                await ch.start()
                logger.info("Channel started: %s", name)
            except Exception:
                logger.exception("Failed to start channel %s", name)

        await asyncio.gather(
            *(_start_one(n, c) for n, c in self._channels.items())
        )

    async def stop_all(self) -> None:
        """Stop every registered channel and clean up outbound subscriptions."""
        # Unsubscribe all outbound subscriptions
        for sub_id in self._outbound_subs.values():
            await self._event_bus.unsubscribe(sub_id)
        self._outbound_subs.clear()

        for name, ch in self._channels.items():
            try:
                await ch.stop()
                logger.info("Channel stopped: %s", name)
            except Exception:
                logger.exception("Failed to stop channel %s", name)

    async def subscribe_outbound(
        self, session_id: str, channel_name: str
    ) -> str | None:
        """Subscribe *channel_name* to outbound MESSAGE events for *session_id*.

        Returns the subscription id, or ``None`` if the channel is not
        registered.
        """
        channel = self._channels.get(channel_name)
        if channel is None:
            return None

        async def _deliver(event: OutboundEvent) -> None:
            if event.type != OutboundType.MESSAGE:
                return
            media: list[dict[str, Any]] = list(event.media) if event.media else []
            await channel.send(session_id, event.content, media or None)

        sub_id = await self._event_bus.subscribe(
            f"session:{session_id}", _deliver
        )
        self._outbound_subs[f"{channel_name}:{session_id}"] = sub_id
        return sub_id

    async def ensure_outbound(
        self, session_id: str, channel_name: str
    ) -> str | None:
        """Idempotent version of ``subscribe_outbound``.

        If the (channel, session) pair is already subscribed, returns
        the existing subscription id without creating a duplicate.
        """
        key = f"{channel_name}:{session_id}"
        if key in self._outbound_subs:
            return self._outbound_subs[key]
        return await self.subscribe_outbound(session_id, channel_name)
