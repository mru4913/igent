"""SessionStore (persistence.py) unit tests.

Covers:
- §4.2 append_inbound / append_outbound / touch_metadata write strategy
- §4.3 load_all / load_history / load_metadata read strategy
- §4.1 JSONL field correctness (metadata / message lines)
- Crash-safety (flush+fsync) via file existence after write
- Corrupt-line tolerance
- delete()
"""

from __future__ import annotations

import json

from src.session.persistence import SessionStore

# ── helpers ──────────────────────────────────────────────────────────

SESSION_ID = "sess-persist-001"
TS = 1_736_940_330


def _make_store() -> SessionStore:
    return SessionStore(SESSION_ID)


# ── append_inbound ───────────────────────────────────────────────────


class TestAppendInbound:
    """§4.2 — append_inbound writes correct inbound message line."""

    def test_basic_text_message(self):
        store = _make_store()
        store.append_inbound(
            message_id="msg_001",
            parent_id=None,
            session_id=SESSION_ID,
            channel="telegram",
            sender_id="@alice",
            priority="normal",
            content=[{"type": "text", "text": "hello"}],
            timestamp=TS,
        )

        records = store.load_all()
        assert len(records) == 1

        rec = records[0]
        assert rec["_type"] == "message"
        assert rec["version"] == "1.0"
        assert rec["id"] == "msg_001"
        assert rec["parent_id"] is None
        assert rec["timestamp"] == TS
        assert rec["session_id"] == SESSION_ID
        assert rec["direction"] == "inbound"
        assert rec["channel"] == "telegram"
        assert rec["sender_id"] == "@alice"
        assert rec["priority"] == "normal"

        # Nested message object (§4.1.5)
        msg = rec["message"]
        assert msg["role"] == "user"
        assert len(msg["content"]) == 1
        assert msg["content"][0] == {"type": "text", "text": "hello"}

    def test_with_parent_id(self):
        store = _make_store()
        store.append_inbound(
            message_id="msg_002",
            parent_id="msg_001",
            session_id=SESSION_ID,
            channel="desktop",
            sender_id="@bob",
            priority="high",
            content=[{"type": "text", "text": "reply"}],
            timestamp=TS + 5,
        )

        rec = store.load_all()[0]
        assert rec["parent_id"] == "msg_001"

    def test_multimodal_content(self):
        """§4.1.6 — content array with text + image."""
        store = _make_store()
        content = [
            {"type": "image", "image_url": "https://example.com/photo.jpg", "detail": "high"},
            {"type": "text", "text": "这张图是什么？"},
        ]
        store.append_inbound(
            message_id="msg_003",
            parent_id=None,
            session_id=SESSION_ID,
            channel="telegram",
            sender_id="@alice",
            priority="normal",
            content=content,
            timestamp=TS,
        )

        rec = store.load_all()[0]
        assert len(rec["message"]["content"]) == 2
        assert rec["message"]["content"][0]["type"] == "image"
        assert rec["message"]["content"][1]["type"] == "text"

    def test_tool_result_content(self):
        """§4.1.6 — tool_result content item."""
        store = _make_store()
        content = [
            {"type": "tool_result", "tool_use_id": "call_abc", "content": "晴朗 25°C"},
        ]
        store.append_inbound(
            message_id="msg_006",
            parent_id="msg_005",
            session_id=SESSION_ID,
            channel="telegram",
            sender_id="@alice",
            priority="normal",
            content=content,
            timestamp=TS,
        )

        rec = store.load_all()[0]
        item = rec["message"]["content"][0]
        assert item["type"] == "tool_result"
        assert item["tool_use_id"] == "call_abc"

    def test_tool_result_error_content(self):
        """§4.1.6 — tool_result with is_error=true."""
        store = _make_store()
        content = [
            {"type": "tool_result", "tool_use_id": "call_abc", "content": "API 超时", "is_error": True},
        ]
        store.append_inbound(
            message_id="msg_007",
            parent_id="msg_005",
            session_id=SESSION_ID,
            channel="telegram",
            sender_id="@alice",
            priority="normal",
            content=content,
            timestamp=TS,
        )

        rec = store.load_all()[0]
        item = rec["message"]["content"][0]
        assert item["is_error"] is True


# ── append_outbound ──────────────────────────────────────────────────


class TestAppendOutbound:
    """§4.2 — append_outbound writes correct outbound message line."""

    def test_assistant_text_reply(self):
        store = _make_store()
        store.append_outbound(
            message_id="msg_004",
            parent_id="msg_002",
            session_id=SESSION_ID,
            role="assistant",
            content=[{"type": "text", "text": "你好！"}],
            timestamp=TS + 10,
        )

        rec = store.load_all()[0]
        assert rec["direction"] == "outbound"
        assert rec["message"]["role"] == "assistant"
        assert rec["message"]["content"][0]["text"] == "你好！"
        # No model/usage by default
        assert "model" not in rec
        assert "usage" not in rec

    def test_with_model_and_usage(self):
        """§4.1.7 / §4.1.8 — model + usage fields."""
        store = _make_store()
        store.append_outbound(
            message_id="msg_004",
            parent_id="msg_002",
            session_id=SESSION_ID,
            role="assistant",
            content=[{"type": "text", "text": "response"}],
            timestamp=TS + 10,
            model={"provider": "openai", "model": "gpt-4o"},
            usage={"input_tokens": 50, "output_tokens": 20},
        )

        rec = store.load_all()[0]
        assert rec["model"] == {"provider": "openai", "model": "gpt-4o"}
        assert rec["usage"] == {"input_tokens": 50, "output_tokens": 20}

    def test_tool_use_outbound(self):
        """§4.1.6 — tool_use content from assistant."""
        store = _make_store()
        content = [
            {"type": "tool_use", "id": "call_abc123", "name": "weather_search", "input": {"city": "北京"}},
        ]
        store.append_outbound(
            message_id="msg_005",
            parent_id="msg_004",
            session_id=SESSION_ID,
            role="assistant",
            content=content,
            timestamp=TS + 15,
            model={"provider": "openai", "model": "gpt-4o"},
        )

        rec = store.load_all()[0]
        item = rec["message"]["content"][0]
        assert item["type"] == "tool_use"
        assert item["name"] == "weather_search"
        assert item["input"] == {"city": "北京"}


# ── touch_metadata ───────────────────────────────────────────────────


class TestTouchMetadata:
    """§4.1.3 — metadata line fields."""

    def test_initial_metadata_with_created_at(self):
        store = _make_store()
        store.touch_metadata(
            session_id=SESSION_ID,
            updated_at=TS,
            last_active_at=TS,
            last_priority="normal",
            created_at=TS,
            channel="telegram",
            sender_id="@alice",
        )

        rec = store.load_all()[0]
        assert rec["_type"] == "metadata"
        assert rec["session_id"] == SESSION_ID
        assert rec["created_at"] == TS
        assert rec["updated_at"] == TS
        assert rec["last_active_at"] == TS
        assert rec["last_priority"] == "normal"
        assert rec["channel"] == "telegram"
        assert rec["sender_id"] == "@alice"
        assert rec["status"] == "active"  # default

    def test_update_metadata_without_created_at(self):
        store = _make_store()
        store.touch_metadata(
            session_id=SESSION_ID,
            updated_at=TS + 100,
            last_active_at=TS + 100,
            last_priority="high",
            status="idle",
        )

        rec = store.load_all()[0]
        assert "created_at" not in rec
        assert rec["updated_at"] == TS + 100
        assert rec["status"] == "idle"

    def test_multiple_metadata_lines(self):
        """Metadata is appended, not overwritten."""
        store = _make_store()
        store.touch_metadata(SESSION_ID, TS, TS, "normal", created_at=TS)
        store.touch_metadata(SESSION_ID, TS + 60, TS + 60, "high")

        records = store.load_all()
        assert len(records) == 2
        assert records[0]["_type"] == "metadata"
        assert records[1]["_type"] == "metadata"


# ── load_all ─────────────────────────────────────────────────────────


class TestLoadAll:
    """§4.3 — load_all full-scan with fault tolerance."""

    def test_empty_file(self):
        store = _make_store()
        assert store.load_all() == []

    def test_mixed_records(self):
        store = _make_store()
        store.touch_metadata(SESSION_ID, TS, TS, "normal", created_at=TS)
        store.append_inbound("m1", None, SESSION_ID, "telegram", "@a", "normal", [{"type": "text", "text": "hi"}], TS)
        store.append_outbound("m2", "m1", SESSION_ID, "assistant", [{"type": "text", "text": "hello"}], TS + 5)

        records = store.load_all()
        assert len(records) == 3
        types = [r["_type"] for r in records]
        assert types == ["metadata", "message", "message"]

    def test_corrupt_line_skipped(self):
        """Corrupt lines should be skipped, not crash."""
        store = _make_store()
        store.append_inbound("m1", None, SESSION_ID, "desktop", "@a", "normal", [{"type": "text", "text": "ok"}], TS)

        # Manually inject a corrupt line
        with store._path.open("a") as f:
            f.write("THIS IS NOT JSON\n")
            f.write('{"_type":"message","version":"1.0","id":"m2","parent_id":null,'
                    f'"timestamp":{TS},"session_id":"{SESSION_ID}","direction":"inbound",'
                    '"message":{"role":"user","content":[{"type":"text","text":"after corrupt"}]}}\n')

        records = store.load_all()
        assert len(records) == 2  # corrupt line skipped
        assert records[0]["id"] == "m1"
        assert records[1]["id"] == "m2"

    def test_blank_lines_ignored(self):
        store = _make_store()
        store.append_inbound("m1", None, SESSION_ID, "desktop", "@a", "normal", [{"type": "text", "text": "x"}], TS)

        # Manually inject blank lines
        with store._path.open("a") as f:
            f.write("\n\n")

        assert len(store.load_all()) == 1


# ── load_history ─────────────────────────────────────────────────────


class TestLoadHistory:
    """§4.3 — load_history filters for user/assistant messages."""

    def test_filters_metadata(self):
        store = _make_store()
        store.touch_metadata(SESSION_ID, TS, TS, "normal", created_at=TS)
        store.append_inbound("m1", None, SESSION_ID, "telegram", "@a", "normal", [{"type": "text", "text": "q"}], TS)
        store.append_outbound("m2", "m1", SESSION_ID, "assistant", [{"type": "text", "text": "a"}], TS + 5)

        history = store.load_history()
        assert len(history) == 2
        assert all(r["_type"] == "message" for r in history)

    def test_respects_max_messages(self):
        store = _make_store()
        for i in range(10):
            store.append_inbound(
                f"m{i}", None, SESSION_ID, "desktop", "@a", "normal",
                [{"type": "text", "text": f"msg-{i}"}], TS + i,
            )

        history = store.load_history(max_messages=3)
        assert len(history) == 3
        # Should be the last 3
        assert history[0]["id"] == "m7"
        assert history[2]["id"] == "m9"

    def test_includes_both_roles(self):
        """Both user and assistant messages are included."""
        store = _make_store()
        store.append_inbound("m1", None, SESSION_ID, "desktop", "@a", "normal", [{"type": "text", "text": "q"}], TS)
        store.append_outbound("m2", "m1", SESSION_ID, "assistant", [{"type": "text", "text": "a"}], TS + 5)

        history = store.load_history()
        roles = [r["message"]["role"] for r in history]
        assert roles == ["user", "assistant"]

    def test_empty_history(self):
        store = _make_store()
        assert store.load_history() == []


# ── load_metadata ────────────────────────────────────────────────────


class TestLoadMetadata:
    """§4.3 — load_metadata returns the latest metadata record."""

    def test_returns_latest(self):
        store = _make_store()
        store.touch_metadata(SESSION_ID, TS, TS, "normal", created_at=TS)
        store.append_inbound("m1", None, SESSION_ID, "desktop", "@a", "normal", [{"type": "text", "text": "x"}], TS)
        store.touch_metadata(SESSION_ID, TS + 60, TS + 60, "high", status="idle")

        meta = store.load_metadata()
        assert meta is not None
        assert meta["updated_at"] == TS + 60
        assert meta["status"] == "idle"

    def test_no_metadata(self):
        store = _make_store()
        store.append_inbound("m1", None, SESSION_ID, "desktop", "@a", "normal", [{"type": "text", "text": "x"}], TS)

        assert store.load_metadata() is None

    def test_empty_file(self):
        store = _make_store()
        assert store.load_metadata() is None


# ── delete ───────────────────────────────────────────────────────────


class TestDelete:
    def test_delete_existing(self):
        store = _make_store()
        store.touch_metadata(SESSION_ID, TS, TS, "normal", created_at=TS)
        assert store._path.exists()

        assert store.delete() is True
        assert not store._path.exists()

    def test_delete_nonexistent(self):
        store = _make_store()
        assert store.delete() is False


# ── Chinese / Unicode content ────────────────────────────────────────


class TestUnicodeContent:
    """ensure_ascii=False should preserve Chinese characters."""

    def test_chinese_text(self):
        store = _make_store()
        store.append_inbound(
            "m1", None, SESSION_ID, "telegram", "@张三", "normal",
            [{"type": "text", "text": "你好世界！🎉"}], TS,
        )

        # Read raw file to verify no ASCII escapes
        raw = store._path.read_text(encoding="utf-8")
        data = json.loads(raw.strip())
        assert data["sender_id"] == "@张三"
        assert data["message"]["content"][0]["text"] == "你好世界！🎉"
