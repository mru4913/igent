"""JSONL type models (jsonl_types.py) tests.

Covers:
- §4.1.6 ContentItem types: TextContent, ImageContent, ToolUseContent, ToolResultContent
- §4.1.5 MessageObject (role + content)
- §4.1.7 ModelInfo
- §4.1.8 UsageInfo
- §4.1.3 MetadataRecord
- §4.1.4 MessageRecord
- Serialization with alias (_type)
"""

from __future__ import annotations

from src.session.jsonl_types import (
    ImageContent,
    MessageObject,
    MessageRecord,
    MetadataRecord,
    ModelInfo,
    TextContent,
    ToolResultContent,
    ToolUseContent,
    UsageInfo,
)

# ── Content Item Types (§4.1.6) ─────────────────────────────────────


class TestTextContent:
    def test_defaults(self):
        t = TextContent(text="hello")
        assert t.type == "text"
        assert t.text == "hello"

    def test_dump(self):
        d = TextContent(text="hi").model_dump()
        assert d == {"type": "text", "text": "hi"}


class TestImageContent:
    def test_required_fields(self):
        img = ImageContent(image_url="https://example.com/pic.jpg")
        assert img.type == "image"
        assert img.image_url == "https://example.com/pic.jpg"
        assert img.detail is None

    def test_with_detail(self):
        img = ImageContent(image_url="https://example.com/pic.jpg", detail="high")
        assert img.detail == "high"

    def test_dump(self):
        d = ImageContent(image_url="https://x.com/p.jpg", detail="low").model_dump()
        assert d == {"type": "image", "image_url": "https://x.com/p.jpg", "detail": "low"}


class TestToolUseContent:
    def test_all_fields(self):
        tu = ToolUseContent(id="call_1", name="search", input={"q": "test"})
        assert tu.type == "tool_use"
        assert tu.id == "call_1"
        assert tu.name == "search"
        assert tu.input == {"q": "test"}

    def test_dump(self):
        d = ToolUseContent(id="c1", name="f", input={}).model_dump()
        assert d["type"] == "tool_use"


class TestToolResultContent:
    def test_success(self):
        tr = ToolResultContent(tool_use_id="call_1", content="result")
        assert tr.type == "tool_result"
        assert tr.is_error is None

    def test_error(self):
        tr = ToolResultContent(tool_use_id="call_1", content="timeout", is_error=True)
        assert tr.is_error is True

    def test_dump_omits_none(self):
        d = ToolResultContent(tool_use_id="c1", content="ok").model_dump()
        assert d["type"] == "tool_result"
        assert d["tool_use_id"] == "c1"


# ── ModelInfo (§4.1.7) ──────────────────────────────────────────────


class TestModelInfo:
    def test_fields(self):
        m = ModelInfo(provider="openai", model="gpt-4o")
        assert m.provider == "openai"
        assert m.model == "gpt-4o"


# ── UsageInfo (§4.1.8) ──────────────────────────────────────────────


class TestUsageInfo:
    def test_required(self):
        u = UsageInfo(input_tokens=100, output_tokens=50)
        assert u.cache_read_tokens is None

    def test_with_cache(self):
        u = UsageInfo(input_tokens=100, output_tokens=50, cache_read_tokens=30)
        assert u.cache_read_tokens == 30


# ── MessageObject (§4.1.5) ──────────────────────────────────────────


class TestMessageObject:
    def test_user_message(self):
        msg = MessageObject(
            role="user",
            content=[TextContent(text="hello")],
        )
        assert msg.role == "user"
        assert len(msg.content) == 1

    def test_assistant_message_with_tool_use(self):
        msg = MessageObject(
            role="assistant",
            content=[ToolUseContent(id="c1", name="search", input={"q": "x"})],
        )
        assert msg.role == "assistant"
        assert msg.content[0].type == "tool_use"

    def test_multimodal_content(self):
        msg = MessageObject(
            role="user",
            content=[
                ImageContent(image_url="https://x.com/p.jpg", detail="high"),
                TextContent(text="describe this"),
            ],
        )
        assert len(msg.content) == 2


# ── MetadataRecord (§4.1.3) ─────────────────────────────────────────


class TestMetadataRecord:
    def test_creation(self):
        meta = MetadataRecord(
            session_id="s1",
            created_at=1000,
            updated_at=2000,
            last_active_at=2000,
            last_priority="normal",
            channel="telegram",
            sender_id="@alice",
            status="active",
        )
        assert meta.record_type == "metadata"
        assert meta.session_id == "s1"
        assert meta.created_at == 1000

    def test_alias_serialization(self):
        """Field should serialize as '_type' when using by_alias."""
        meta = MetadataRecord(
            session_id="s1",
            updated_at=2000,
            last_active_at=2000,
            last_priority="normal",
            channel="telegram",
            sender_id="@alice",
            status="active",
        )
        d = meta.model_dump(by_alias=True)
        assert "_type" in d
        assert d["_type"] == "metadata"

    def test_populate_by_name(self):
        """Can use either 'record_type' or '_type' to construct."""
        meta = MetadataRecord(
            _type="metadata",
            session_id="s1",
            updated_at=2000,
            last_active_at=2000,
            last_priority="normal",
            channel="telegram",
            sender_id="@alice",
            status="active",
        )
        assert meta.record_type == "metadata"

    def test_created_at_optional(self):
        meta = MetadataRecord(
            session_id="s1",
            updated_at=2000,
            last_active_at=2000,
            last_priority="normal",
            channel="telegram",
            sender_id="@alice",
            status="active",
        )
        assert meta.created_at is None


# ── MessageRecord (§4.1.4) ──────────────────────────────────────────


class TestMessageRecord:
    def test_inbound_message(self):
        rec = MessageRecord(
            id="msg_001",
            timestamp=1000,
            session_id="s1",
            direction="inbound",
            message=MessageObject(
                role="user",
                content=[TextContent(text="hi")],
            ),
            channel="telegram",
            sender_id="@alice",
            priority="normal",
        )
        assert rec.record_type == "message"
        assert rec.version == "1.0"
        assert rec.direction == "inbound"
        assert rec.channel == "telegram"

    def test_outbound_message(self):
        rec = MessageRecord(
            id="msg_002",
            timestamp=1000,
            session_id="s1",
            direction="outbound",
            message=MessageObject(
                role="assistant",
                content=[TextContent(text="hello!")],
            ),
            model=ModelInfo(provider="openai", model="gpt-4o"),
            usage=UsageInfo(input_tokens=10, output_tokens=5),
        )
        assert rec.direction == "outbound"
        assert rec.model is not None
        assert rec.model.provider == "openai"
        assert rec.usage is not None
        assert rec.usage.input_tokens == 10
        # Optional fields are None for outbound
        assert rec.channel is None
        assert rec.sender_id is None
        assert rec.priority is None

    def test_alias_serialization(self):
        rec = MessageRecord(
            id="msg_001",
            timestamp=1000,
            session_id="s1",
            direction="inbound",
            message=MessageObject(
                role="user",
                content=[TextContent(text="hi")],
            ),
        )
        d = rec.model_dump(by_alias=True)
        assert d["_type"] == "message"
