"""Tests for DrainMergeFilter."""

import asyncio

import pytest

from src.gateway.filter import DrainMergeFilter
from src.protocol.enums import ChannelName, Priority
from src.protocol.messages import InboundMessage


def make_msg(content: str) -> InboundMessage:
    return InboundMessage(
        channel=ChannelName.DESKTOP,
        sender_id="u1",
        session_id="s1",
        content=content,
        priority=Priority.NORMAL
    )

@pytest.mark.asyncio
async def test_drain_merge_single(drain_filter):
    """Single message should pass through after window."""
    msg = make_msg("hello")
    result = await drain_filter.submit(msg)
    assert result.content == "hello"

@pytest.mark.asyncio
async def test_drain_merge_multiple(drain_filter):
    """Multiple rapid messages should merge."""
    # Submit 3 messages rapidly
    t1 = asyncio.create_task(drain_filter.submit(make_msg("A")))
    t2 = asyncio.create_task(drain_filter.submit(make_msg("B")))
    t3 = asyncio.create_task(drain_filter.submit(make_msg("C")))

    # Wait for all to complete (they share the same future internally)
    r1, r2, r3 = await asyncio.gather(t1, t2, t3)

    # All tasks return the same merged message object
    assert r1 is r2 is r3
    assert r1.content == "A\nB\nC"

@pytest.mark.asyncio
async def test_drain_merge_session_isolation():
    """Different sessions should not merge."""
    f = DrainMergeFilter(window_ms=50)
    m1 = InboundMessage(
        channel=ChannelName.DESKTOP,
        sender_id="u1",
        session_id="s1",
        content="A",
        priority=Priority.NORMAL,
    )
    m2 = InboundMessage(
        channel=ChannelName.DESKTOP,
        sender_id="u2",
        session_id="s2",
        content="B",
        priority=Priority.NORMAL,
    )

    t1 = asyncio.create_task(f.submit(m1))
    t2 = asyncio.create_task(f.submit(m2))

    r1, r2 = await asyncio.gather(t1, t2)

    assert r1.content == "A"
    assert r2.content == "B"
    assert r1.session_id == "s1"
    assert r2.session_id == "s2"
