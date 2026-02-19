"""Tests for Message Routing."""

from src.gateway.router import build_inbound
from src.protocol.enums import ChannelName, Priority


def test_build_inbound_defaults():
    """Verify default priorities are assigned correctly."""
    # Desktop -> High
    msg = build_inbound(
        channel=ChannelName.DESKTOP,
        sender_id="user",
        session_id="sess",
    )
    assert msg.priority == Priority.HIGH

    # Telegram -> Normal
    msg = build_inbound(
        channel=ChannelName.TELEGRAM,
        sender_id="user",
        session_id="sess",
    )
    assert msg.priority == Priority.NORMAL

def test_build_inbound_override():
    """Verify explicit priority override works."""
    msg = build_inbound(
        channel=ChannelName.TELEGRAM,
        sender_id="user",
        session_id="sess",
        priority=Priority.HIGH
    )
    assert msg.priority == Priority.HIGH

def test_build_inbound_content():
    """Verify content and metadata structure."""
    media = [{"url": "http://example.com/img.jpg"}]
    meta = {"foo": "bar"}

    msg = build_inbound(
        channel=ChannelName.DESKTOP,
        sender_id="u1",
        session_id="s1",
        content="hello",
        media=media,
        metadata=meta
    )

    assert msg.content == "hello"
    assert msg.media == media
    assert msg.metadata == meta
