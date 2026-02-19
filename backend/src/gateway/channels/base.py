"""BaseChannel abstract base class.

All communication channels (Desktop, Telegram, WhatsApp, Discord, etc.)
extend this class.  The ``_handle_message`` template method standardises
the inbound pipeline:
  permission check → InboundMessage build → outbound auto-subscribe
  → drain-merge → callback.
"""

from __future__ import annotations

import logging
from abc import ABC, abstractmethod
from collections.abc import Callable, Coroutine
from typing import TYPE_CHECKING, Any

from src.gateway.router import build_inbound
from src.protocol.enums import ChannelName, Priority
from src.protocol.messages import InboundMessage

if TYPE_CHECKING:
    from src.gateway.filter import DrainMergeFilter

logger = logging.getLogger(__name__)

OnInbound = Callable[[InboundMessage], Coroutine[Any, Any, None]]
OnSessionStart = Callable[[str, str], Coroutine[Any, Any, None]]


class BaseChannel(ABC):
    """Abstract base for all communication channels.

    Subclasses must set ``name`` and implement ``start``, ``stop``, ``send``.

    The built-in ``is_allowed`` checks the ``_allow_list`` set (empty = allow
    all).  Subclasses may override for custom logic.
    """

    name: ChannelName

    def __init__(
        self,
        *,
        allow_list: set[str] | None = None,
        on_inbound: OnInbound,
        on_session_start: OnSessionStart | None = None,
        drain_filter: DrainMergeFilter | None = None,
    ) -> None:
        self._allow_list: set[str] = allow_list or set()
        self._on_inbound = on_inbound
        self._on_session_start = on_session_start
        self._drain_filter = drain_filter
        self._known_sessions: set[str] = set()

    # ── Lifecycle (abstract) ────────────────────────────────────────

    @abstractmethod
    async def start(self) -> None:
        """Start the channel (connect, begin polling, etc.)."""

    @abstractmethod
    async def stop(self) -> None:
        """Gracefully shut down the channel."""

    @abstractmethod
    async def send(
        self,
        session_id: str,
        content: str,
        media: list[dict[str, Any]] | None = None,
    ) -> None:
        """Send a message through this channel."""

    # ── Permission (concrete, overridable) ──────────────────────────

    def is_allowed(self, sender_id: str) -> bool:
        """Return whether *sender_id* is permitted to use this channel.

        Default behaviour:
        * Empty allow-list → everyone is allowed.
        * Supports compound IDs (e.g. ``"12345|username"``): any segment
          matching the allow-list grants access.
        """
        if not self._allow_list:
            return True

        sender_str = str(sender_id)
        if sender_str in self._allow_list:
            return True

        # Support compound IDs like "user_id|username"
        if "|" in sender_str:
            return any(
                part in self._allow_list
                for part in sender_str.split("|")
                if part
            )
        return False

    # ── Template method (concrete) ──────────────────────────────────

    async def _handle_message(
        self,
        *,
        sender_id: str,
        session_id: str,
        content: str = "",
        media: list[dict[str, Any]] | None = None,
        metadata: dict[str, Any] | None = None,
        priority: Priority | None = None,
    ) -> None:
        """Standardised inbound pipeline: auth → subscribe → build → deliver.

        Subclasses call this from their platform-specific receive handlers
        instead of duplicating the permission-check / message-construction
        / callback-invocation logic.
        """
        if not self.is_allowed(sender_id):
            logger.debug("Blocked message from %s on %s", sender_id, self.name)
            return

        # Auto-subscribe outbound on first contact for this session
        if session_id not in self._known_sessions:
            self._known_sessions.add(session_id)
            if self._on_session_start is not None:
                await self._on_session_start(session_id, self.name)

        msg = build_inbound(
            channel=self.name,
            sender_id=sender_id,
            session_id=session_id,
            content=content,
            media=media,
            metadata=metadata,
            priority=priority,
        )

        # Drain-merge rapid messages when a filter is configured
        if self._drain_filter is not None:
            msg = await self._drain_filter.submit(msg)

        await self._on_inbound(msg)
