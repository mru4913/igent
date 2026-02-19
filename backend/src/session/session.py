"""Session Management models.

Maps to design doc 02-session.md §3 (Session Data Structure) and §5.3 (SessionInfo).
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from pydantic import BaseModel, Field, PrivateAttr

from src.protocol.enums import Priority
from src.protocol.messages import InboundMessage

if TYPE_CHECKING:
    from src.session.persistence import SessionStore


class SessionInfo(BaseModel):
    """Lightweight session metadata for listing."""

    id: str
    last_active_at: datetime
    priority: Priority
    metadata: dict[str, Any]


class Session(BaseModel):
    """Unified Session object — complete entity with built-in persistence.

    * **Props**: ``id``, ``queue``, ``last_active_at``, ``last_priority``, ``metadata``.
    * **Behavior**: ``set_store``, ``enqueue``, ``update``.
    * **Persistence**: Lazy-loaded ``_store`` via ``PrivateAttr``.
    """

    model_config = {"arbitrary_types_allowed": True}

    id: str
    queue: asyncio.Queue[InboundMessage] = Field(default_factory=asyncio.Queue)
    last_active_at: datetime = Field(default_factory=lambda: datetime.now(UTC))
    last_priority: Priority = Field(default=Priority.NORMAL)
    metadata: dict[str, Any] = Field(default_factory=dict)

    # Private internal state
    _store: SessionStore | None = PrivateAttr(default=None)

    def set_store(self, store: SessionStore) -> None:
        """Inject the persistence backend (called by SessionManager)."""
        self._store = store

    @property
    def store(self) -> SessionStore:
        """Lazy access to the session store.

        Raises RuntimeError if set_store() was not called.
        """
        if self._store is None:
            raise RuntimeError(f"Session {self.id} has no store configured")
        return self._store

    async def enqueue(
        self,
        message: InboundMessage,
        parent_id: str | None = None,
        model: dict[str, str] | None = None,
        usage: dict[str, int] | None = None,
    ) -> None:
        """Enqueue an inbound message.

        1. Persist immediately (crash safety).
        2. Put into memory queue for worker consumption.
        3. Update last_active_at/priority/metadata.

        Args:
            message: The inbound message to enqueue
            parent_id: Parent message ID for threading
            model: Model information dict (for assistant messages with tool use)
            usage: Token usage dict
        """
        import uuid

        self.last_active_at = message.timestamp
        self.last_priority = message.priority
        self.metadata["channel"] = message.channel.value
        self.metadata["sender_id"] = message.sender_id
        if message.metadata:
            self.metadata.update(message.metadata)

        # Generate message ID
        message_id = str(uuid.uuid4())

        # Convert content string to content array
        content_array = [{"type": "text", "text": message.content}]

        # Convert timestamp to Unix timestamp
        timestamp = int(message.timestamp.timestamp())

        # 1. Persist with new format
        self.store.append_inbound(
            message_id=message_id,
            parent_id=parent_id,
            session_id=self.id,
            channel=message.channel.value,
            sender_id=message.sender_id,
            priority=message.priority.value,
            content=content_array,
            timestamp=timestamp,
        )

        # 2. Queue
        await self.queue.put(message)

    def update(
        self,
        status: str | None = None,
        **updates: Any,
    ) -> None:
        """Update session metadata/config.

        Args:
            status: Session status (active, idle, closed)
            **updates: Additional metadata updates
        """
        for key, value in updates.items():
            if hasattr(self, key):
                setattr(self, key, value)
            else:
                self.metadata[key] = value

        # Convert datetime to Unix timestamp
        updated_at = int(self.last_active_at.timestamp())

        # Persist metadata update with new format (02-session.md §4.1.3)
        self.store.touch_metadata(
            session_id=self.id,
            updated_at=updated_at,
            last_active_at=updated_at,
            last_priority=self.last_priority.value,
            channel=self.metadata.get("channel", ""),
            sender_id=self.metadata.get("sender_id", ""),
            status=status or "active",
        )
