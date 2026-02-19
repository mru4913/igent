"""Session model (session.py) tests.

Covers:
- §3.1 Session instantiation & default values
- §3   set_store / store property
- §3   enqueue — persist + queue + state update
- §3   update — metadata merge + metadata persistence
- §5.3 SessionInfo model
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime

import pytest

from src.protocol.enums import ChannelName, Priority
from src.protocol.messages import InboundMessage
from src.session.persistence import SessionStore
from src.session.session import Session, SessionInfo

# ── helpers ──────────────────────────────────────────────────────────


def _make_session(session_id: str = "sess-model-001") -> Session:
    session = Session(id=session_id)
    store = SessionStore(session_id)
    session.set_store(store)
    return session


def _make_inbound(
    session_id: str = "sess-model-001",
    content: str = "hello",
    channel: ChannelName = ChannelName.TELEGRAM,
    sender_id: str = "@alice",
    priority: Priority = Priority.NORMAL,
) -> InboundMessage:
    return InboundMessage(
        channel=channel,
        sender_id=sender_id,
        session_id=session_id,
        content=content,
        priority=priority,
        timestamp=datetime.now(UTC),
    )


# ── Session instantiation ───────────────────────────────────────────


class TestSessionDefaults:
    """§3.1 — default field values."""

    def test_defaults(self):
        s = Session(id="test")
        assert s.id == "test"
        assert isinstance(s.queue, asyncio.Queue)
        assert s.last_priority == Priority.NORMAL
        assert s.metadata == {}
        assert isinstance(s.last_active_at, datetime)

    def test_arbitrary_types_allowed(self):
        """asyncio.Queue requires arbitrary_types_allowed."""
        s = Session(id="test")
        assert isinstance(s.queue, asyncio.Queue)


# ── store property ───────────────────────────────────────────────────


class TestStoreProperty:
    """§3.1 — set_store / store lazy access."""

    def test_store_raises_without_set(self):
        s = Session(id="test")
        with pytest.raises(RuntimeError, match="no store configured"):
            _ = s.store

    def test_store_returns_after_set(self):
        s = Session(id="test")
        store = SessionStore("test")
        s.set_store(store)
        assert s.store is store


# ── enqueue ──────────────────────────────────────────────────────────


class TestEnqueue:
    """§3 — Session.enqueue persists + queues + updates state."""

    @pytest.mark.asyncio
    async def test_enqueue_puts_to_queue(self):
        session = _make_session()
        msg = _make_inbound(session_id=session.id)

        await session.enqueue(msg)

        assert session.queue.qsize() == 1
        queued = session.queue.get_nowait()
        assert queued is msg

    @pytest.mark.asyncio
    async def test_enqueue_persists_to_disk(self):
        session = _make_session()
        msg = _make_inbound(session_id=session.id, content="persist me")

        await session.enqueue(msg)

        records = session.store.load_all()
        assert len(records) == 1
        rec = records[0]
        assert rec["_type"] == "message"
        assert rec["direction"] == "inbound"
        assert rec["message"]["content"][0]["text"] == "persist me"

    @pytest.mark.asyncio
    async def test_enqueue_updates_state(self):
        session = _make_session()
        msg = _make_inbound(session_id=session.id, priority=Priority.HIGH)

        await session.enqueue(msg)

        assert session.last_priority == Priority.HIGH
        assert session.last_active_at == msg.timestamp
        assert session.metadata["channel"] == ChannelName.TELEGRAM.value
        assert session.metadata["sender_id"] == "@alice"

    @pytest.mark.asyncio
    async def test_enqueue_generates_unique_ids(self):
        session = _make_session()
        msg1 = _make_inbound(session_id=session.id, content="first")
        msg2 = _make_inbound(session_id=session.id, content="second")

        await session.enqueue(msg1)
        await session.enqueue(msg2)

        records = session.store.load_all()
        assert len(records) == 2
        assert records[0]["id"] != records[1]["id"]

    @pytest.mark.asyncio
    async def test_enqueue_content_is_text_array(self):
        """Content string is converted to [{type: text, text: ...}]."""
        session = _make_session()
        msg = _make_inbound(session_id=session.id, content="test content")

        await session.enqueue(msg)

        rec = session.store.load_all()[0]
        content = rec["message"]["content"]
        assert isinstance(content, list)
        assert content[0] == {"type": "text", "text": "test content"}

    @pytest.mark.asyncio
    async def test_enqueue_timestamp_is_unix_int(self):
        session = _make_session()
        msg = _make_inbound(session_id=session.id)

        await session.enqueue(msg)

        rec = session.store.load_all()[0]
        assert isinstance(rec["timestamp"], int)
        assert rec["timestamp"] > 0


# ── update ───────────────────────────────────────────────────────────


class TestUpdate:
    """§3 — Session.update persists metadata."""

    def test_update_known_field(self):
        session = _make_session()
        session.update(last_priority=Priority.HIGH)
        assert session.last_priority == Priority.HIGH

    def test_update_unknown_goes_to_metadata(self):
        session = _make_session()
        session.update(custom_key="custom_value")
        assert session.metadata["custom_key"] == "custom_value"

    def test_update_persists_metadata_line(self):
        session = _make_session()
        session.update(status="idle")

        meta = session.store.load_metadata()
        assert meta is not None
        assert meta["status"] == "idle"
        assert isinstance(meta["updated_at"], int)


# ── SessionInfo ──────────────────────────────────────────────────────


class TestSessionInfo:
    """§5.3 — SessionInfo lightweight model."""

    def test_creation(self):
        now = datetime.now(UTC)
        info = SessionInfo(
            id="s1",
            last_active_at=now,
            priority=Priority.NORMAL,
            metadata={"channel": "telegram"},
        )
        assert info.id == "s1"
        assert info.last_active_at == now
        assert info.priority == Priority.NORMAL
        assert info.metadata == {"channel": "telegram"}
