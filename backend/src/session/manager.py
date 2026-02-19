"""Session Manager — Lifecycle, CRUD, and Concurrency Control.

Maps to design doc 02-session.md §5 (SessionManager Core Design).
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from src.event_bus import EventBus
from src.protocol.messages import InboundMessage
from src.session.persistence import SessionStore
from src.session.session import Session, SessionInfo

if TYPE_CHECKING:
    pass

logger = logging.getLogger(__name__)


class SessionManager:
    """Manages Session lifecycles, concurrency, and message dispatch.

    * **CRUD**: create, get, list, update, delete.
    * **Concurrency**: GLOBAL semaphore limits total active sessions.
    * **State**: Dictionary of active Session objects + background workers.
    """

    def __init__(
        self,
        event_bus: EventBus,
        max_concurrency: int = 1,
        session_idle_ttl_s: float = 600,
        eviction_interval_s: float = 300,
    ) -> None:
        self._event_bus = event_bus
        self._semaphore = asyncio.Semaphore(max_concurrency)
        self._sessions: dict[str, Session] = {}
        self._workers: dict[str, asyncio.Task[None]] = {}

        self._session_idle_ttl_s = session_idle_ttl_s
        self._eviction_interval_s = eviction_interval_s

        self._running = False
        self._eviction_task: asyncio.Task[None] | None = None

        # Placeholder for runtime processing function
        # Will be injected or set later when Runtime layer is ready
        self._process_fn: Callable[[Session, InboundMessage], AsyncIterator[Any]] | None = None

    def set_processor(self, fn: Callable[[Session, InboundMessage], AsyncIterator[Any]]) -> None:
        """Inject the runtime processing function."""
        self._process_fn = fn

    # ── Lifecycle ────────────────────────────────────────────────────

    async def start(self) -> None:
        """Start the SessionManager and eviction loop."""
        self._running = True
        self._eviction_task = asyncio.create_task(self._eviction_loop())
        logger.info("SessionManager started (concurrency=%d)", self._semaphore._value)

    async def stop(self) -> None:
        """Gracefully stop all sessions."""
        self._running = False

        # Cancel eviction task
        if self._eviction_task:
            self._eviction_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._eviction_task

        # Cancel all workers
        for task in self._workers.values():
            task.cancel()

        if self._workers:
            await asyncio.gather(*self._workers.values(), return_exceptions=True)

        self._workers.clear()
        self._sessions.clear()
        logger.info("SessionManager stopped")

    # ── CRUD ─────────────────────────────────────────────────────────

    def create_session(self, session_id: str, **metadata: Any) -> Session:
        """Create a new session (or overwrite in memory if exists)."""
        store = SessionStore(session_id)
        session = Session(id=session_id, metadata=metadata)
        session.set_store(store)
        self._sessions[session_id] = session

        now = int(datetime.now(UTC).timestamp())
        store.touch_metadata(
            session_id=session_id,
            updated_at=now,
            last_active_at=now,
            last_priority=session.last_priority.value,
            created_at=now if not store._path.exists() else None,
            channel=metadata.get("channel", ""),
            sender_id=metadata.get("sender_id", ""),
        )

        return session

    def get_session(self, session_id: str) -> Session | None:
        """Get an active session by ID."""
        return self._sessions.get(session_id)

    def list_sessions(self) -> list[SessionInfo]:
        """List summary of all active sessions."""
        return [
            SessionInfo(
                id=s.id,
                last_active_at=s.last_active_at,
                priority=s.last_priority,
                metadata=s.metadata,
            )
            for s in self._sessions.values()
        ]

    def update_session(self, session_id: str, **updates: Any) -> bool:
        """Update session metadata."""
        session = self._sessions.get(session_id)
        if not session:
            return False

        session.update(**updates)
        return True

    def delete_session(self, session_id: str) -> bool:
        """Delete session from memory and disk."""
        session = self._sessions.pop(session_id, None)
        self._remove_worker(session_id)

        if session:
            return session.store.delete()
        return False

    def _get_or_create_session(self, session_id: str) -> Session:
        """Get existing session or lazy-create a new one."""
        if session_id in self._sessions:
            return self._sessions[session_id]
        return self.create_session(session_id)

    # ── Message Dispatch ─────────────────────────────────────────────

    async def enqueue(self, session_id: str, message: InboundMessage) -> None:
        """Public entry point: Enqueue a message for processing."""
        session = self._get_or_create_session(session_id)
        await session.enqueue(message)
        self._ensure_worker(session)

    # ── Worker Logic ─────────────────────────────────────────────────

    def _ensure_worker(self, session: Session) -> None:
        """Ensure a background worker is running for this session."""
        if session.id not in self._workers or self._workers[session.id].done():
            self._workers[session.id] = asyncio.create_task(
                self._session_worker(session),
                name=f"worker:{session.id}",
            )

    def _remove_worker(self, session_id: str) -> None:
        """Cancel and remove a session worker."""
        task = self._workers.pop(session_id, None)
        if task and not task.done():
            task.cancel()

    async def _session_worker(self, session: Session) -> None:
        """Per-session consumption loop."""
        while self._running:
            try:
                message = await session.queue.get()
            except asyncio.CancelledError:
                break

            # Global concurrency gate
            async with self._semaphore:
                try:
                    await self._process_session(session, message)
                except Exception:
                    logger.exception("Error processing session %s", session.id)

    async def _process_session(self, session: Session, message: InboundMessage) -> None:
        """Process a single message (Stub for Runtime integration)."""
        logger.info("Processing message for %s: %s", session.id, message.content[:50])

        if self._process_fn:
            # In real runtime, this would stream generators.
            # For now, we assume process_fn handles everything including
            # event_bus publishing.
            # We might need to iterate if it returns a generator.
            async for _ in self._process_fn(session, message):
                pass
        else:
            logger.warning("No processor configured for SessionManager")

    async def _eviction_loop(self) -> None:
        """Periodic cleanup of idle sessions."""
        while self._running:
            await asyncio.sleep(self._eviction_interval_s)

            now = datetime.now(UTC)
            to_remove = []

            for session_id, session in self._sessions.items():
                idle_seconds = (now - session.last_active_at).total_seconds()
                # Don't evict if queue is not empty
                if idle_seconds > self._session_idle_ttl_s and session.queue.empty():
                    to_remove.append(session_id)

            for session_id in to_remove:
                logger.info("Evicting idle session: %s", session_id)
                # Just remove from memory, don't delete data
                self._sessions.pop(session_id, None)
                self._remove_worker(session_id)
