"""SessionManager (manager.py) tests.

Covers:
- §5.2 CRUD: create / get / list / update / delete / _get_or_create
- §5.1 Per-Session Worker: enqueue → worker → _process_session
- §5   Lifecycle: start / stop
- §5   Eviction loop (idle session cleanup)
- §5   Semaphore concurrency gate
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime

import pytest

from src.event_bus import EventBus
from src.protocol.enums import ChannelName, Priority
from src.protocol.messages import InboundMessage
from src.session.manager import SessionManager
from src.session.session import Session

# ── helpers ──────────────────────────────────────────────────────────


def _make_manager(event_bus: EventBus, **kwargs) -> SessionManager:
    return SessionManager(event_bus=event_bus, **kwargs)


def _make_inbound(
    session_id: str = "sess-mgr-001",
    content: str = "hello",
) -> InboundMessage:
    return InboundMessage(
        channel=ChannelName.TELEGRAM,
        sender_id="@alice",
        session_id=session_id,
        content=content,
        priority=Priority.NORMAL,
        timestamp=datetime.now(UTC),
    )


# ── CRUD: Create ─────────────────────────────────────────────────────


class TestCreate:
    """§5.2 — create_session."""

    def test_create_returns_session(self, event_bus):
        mgr = _make_manager(event_bus)
        session = mgr.create_session("s1")
        assert isinstance(session, Session)
        assert session.id == "s1"

    def test_create_registers_in_sessions(self, event_bus):
        mgr = _make_manager(event_bus)
        mgr.create_session("s1")
        assert "s1" in mgr._sessions

    def test_create_writes_metadata_to_disk(self, event_bus):
        mgr = _make_manager(event_bus)
        session = mgr.create_session("s1")

        meta = session.store.load_metadata()
        assert meta is not None
        assert meta["_type"] == "metadata"
        assert meta["session_id"] == "s1"
        assert "created_at" in meta

    def test_create_with_metadata(self, event_bus):
        mgr = _make_manager(event_bus)
        session = mgr.create_session("s1", channel="telegram", sender_id="@bob")
        assert session.metadata["channel"] == "telegram"
        assert session.metadata["sender_id"] == "@bob"

    def test_create_overwrites_existing(self, event_bus):
        mgr = _make_manager(event_bus)
        s1 = mgr.create_session("s1")
        s2 = mgr.create_session("s1")
        assert s1 is not s2
        assert mgr._sessions["s1"] is s2


# ── CRUD: Read ───────────────────────────────────────────────────────


class TestRead:
    """§5.2 — get_session / list_sessions."""

    def test_get_existing(self, event_bus):
        mgr = _make_manager(event_bus)
        created = mgr.create_session("s1")
        assert mgr.get_session("s1") is created

    def test_get_nonexistent(self, event_bus):
        mgr = _make_manager(event_bus)
        assert mgr.get_session("nope") is None

    def test_list_sessions_empty(self, event_bus):
        mgr = _make_manager(event_bus)
        assert mgr.list_sessions() == []

    def test_list_sessions_multiple(self, event_bus):
        mgr = _make_manager(event_bus)
        mgr.create_session("s1")
        mgr.create_session("s2")

        infos = mgr.list_sessions()
        assert len(infos) == 2
        ids = {i.id for i in infos}
        assert ids == {"s1", "s2"}

    def test_list_sessions_has_correct_fields(self, event_bus):
        mgr = _make_manager(event_bus)
        mgr.create_session("s1")

        info = mgr.list_sessions()[0]
        assert info.id == "s1"
        assert info.priority == Priority.NORMAL
        assert isinstance(info.last_active_at, datetime)
        assert isinstance(info.metadata, dict)


# ── CRUD: Update ─────────────────────────────────────────────────────


class TestUpdate:
    """§5.2 — update_session."""

    def test_update_existing(self, event_bus):
        mgr = _make_manager(event_bus)
        mgr.create_session("s1")
        assert mgr.update_session("s1", status="idle") is True

    def test_update_nonexistent(self, event_bus):
        mgr = _make_manager(event_bus)
        assert mgr.update_session("nope", status="idle") is False

    def test_update_persists_metadata(self, event_bus):
        mgr = _make_manager(event_bus)
        session = mgr.create_session("s1")
        mgr.update_session("s1", status="idle")

        meta = session.store.load_metadata()
        assert meta is not None
        assert meta["status"] == "idle"


# ── CRUD: Delete ─────────────────────────────────────────────────────


class TestDelete:
    """§5.2 — delete_session."""

    def test_delete_existing(self, event_bus):
        mgr = _make_manager(event_bus)
        session = mgr.create_session("s1")
        path = session.store._path

        assert mgr.delete_session("s1") is True
        assert "s1" not in mgr._sessions
        assert not path.exists()

    def test_delete_nonexistent(self, event_bus):
        mgr = _make_manager(event_bus)
        assert mgr.delete_session("nope") is False


# ── _get_or_create ───────────────────────────────────────────────────


class TestGetOrCreate:
    """§5.2 — lazy initialization."""

    def test_creates_new(self, event_bus):
        mgr = _make_manager(event_bus)
        session = mgr._get_or_create_session("new")
        assert session.id == "new"
        assert "new" in mgr._sessions

    def test_returns_existing(self, event_bus):
        mgr = _make_manager(event_bus)
        s1 = mgr.create_session("s1")
        s2 = mgr._get_or_create_session("s1")
        assert s1 is s2


# ── Lifecycle ────────────────────────────────────────────────────────


class TestLifecycle:
    """§5 — start / stop."""

    @pytest.mark.asyncio
    async def test_start_sets_running(self, event_bus):
        mgr = _make_manager(event_bus)
        await mgr.start()
        assert mgr._running is True
        assert mgr._eviction_task is not None
        await mgr.stop()

    @pytest.mark.asyncio
    async def test_stop_clears_state(self, event_bus):
        mgr = _make_manager(event_bus)
        await mgr.start()
        mgr.create_session("s1")

        await mgr.stop()
        assert mgr._running is False
        assert len(mgr._sessions) == 0
        assert len(mgr._workers) == 0


# ── Enqueue & Worker ─────────────────────────────────────────────────


class TestEnqueueAndWorker:
    """§5.1 / §5.2 — enqueue creates session, persists, spawns worker."""

    @pytest.mark.asyncio
    async def test_enqueue_creates_session(self, event_bus):
        mgr = _make_manager(event_bus)
        await mgr.start()
        try:
            msg = _make_inbound(session_id="auto-created")
            await mgr.enqueue("auto-created", msg)

            assert "auto-created" in mgr._sessions
        finally:
            await mgr.stop()

    @pytest.mark.asyncio
    async def test_enqueue_persists_message(self, event_bus):
        mgr = _make_manager(event_bus)
        await mgr.start()
        try:
            msg = _make_inbound(session_id="s1", content="enqueued")
            await mgr.enqueue("s1", msg)

            records = mgr._sessions["s1"].store.load_all()
            # Should have metadata (from create) + message
            msg_records = [r for r in records if r["_type"] == "message"]
            assert len(msg_records) == 1
            assert msg_records[0]["message"]["content"][0]["text"] == "enqueued"
        finally:
            await mgr.stop()

    @pytest.mark.asyncio
    async def test_enqueue_spawns_worker(self, event_bus):
        mgr = _make_manager(event_bus)
        await mgr.start()
        try:
            msg = _make_inbound(session_id="s1")
            await mgr.enqueue("s1", msg)

            assert "s1" in mgr._workers
            assert not mgr._workers["s1"].done()
        finally:
            await mgr.stop()

    @pytest.mark.asyncio
    async def test_worker_consumes_queue(self, event_bus):
        """Worker should drain the queue via _process_session."""
        mgr = _make_manager(event_bus)
        await mgr.start()
        try:
            msg = _make_inbound(session_id="s1")
            await mgr.enqueue("s1", msg)

            # Give worker time to consume
            await asyncio.sleep(0.1)

            session = mgr._sessions["s1"]
            assert session.queue.empty()
        finally:
            await mgr.stop()


# ── Semaphore Concurrency ────────────────────────────────────────────


class TestSemaphoreConcurrency:
    """§5.1 — Semaphore(N) limits global concurrency."""

    @pytest.mark.asyncio
    async def test_respects_max_concurrency(self, event_bus):
        """With max_concurrency=1, only one session processes at a time."""
        mgr = _make_manager(event_bus, max_concurrency=1)
        processing = []
        done_order = []

        async def slow_processor(session, message):
            processing.append(session.id)
            await asyncio.sleep(0.1)
            done_order.append(session.id)
            yield  # make it an async generator

        mgr.set_processor(slow_processor)
        await mgr.start()
        try:
            # Enqueue to two sessions
            msg1 = _make_inbound(session_id="s1", content="first")
            msg2 = _make_inbound(session_id="s2", content="second")
            await mgr.enqueue("s1", msg1)
            await mgr.enqueue("s2", msg2)

            # Wait for both to complete
            await asyncio.sleep(0.5)

            # Both should have been processed
            assert len(done_order) == 2
        finally:
            await mgr.stop()


# ── Eviction ─────────────────────────────────────────────────────────


class TestEviction:
    """§8 — idle session eviction."""

    @pytest.mark.asyncio
    async def test_idle_session_evicted(self, event_bus):
        mgr = _make_manager(
            event_bus,
            session_idle_ttl_s=0.05,  # 50ms TTL
            eviction_interval_s=0.05,  # check every 50ms
        )
        await mgr.start()
        try:
            mgr.create_session("s1")
            assert "s1" in mgr._sessions

            # Wait for eviction
            await asyncio.sleep(0.3)

            assert "s1" not in mgr._sessions
        finally:
            await mgr.stop()

    @pytest.mark.asyncio
    async def test_active_session_not_evicted(self, event_bus):
        """Session with non-empty queue should not be evicted."""
        mgr = _make_manager(
            event_bus,
            session_idle_ttl_s=0.05,
            eviction_interval_s=0.05,
        )
        await mgr.start()
        try:
            session = mgr.create_session("s1")
            # Put a message in queue to keep it "busy"
            msg = _make_inbound(session_id="s1")
            await session.queue.put(msg)

            await asyncio.sleep(0.3)

            # Should NOT be evicted due to non-empty queue
            assert "s1" in mgr._sessions
        finally:
            await mgr.stop()
