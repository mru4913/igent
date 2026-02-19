"""InboundMessage / OutboundEvent — the two data objects crossing layer boundaries.

Maps to design doc 00-common-types.md §6.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel, Field

from src.protocol.enums import ChannelName, OutboundType, Priority


class InboundMessage(BaseModel):
    """A message arriving from any channel headed toward the runtime.

    Gateway Layer → Session Manager
    """

    channel: ChannelName
    sender_id: str
    session_id: str
    content: str = ""
    media: list[dict[str, Any]] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
    priority: Priority = Priority.NORMAL
    timestamp: datetime = Field(default_factory=lambda: datetime.now(UTC))


class OutboundEvent(BaseModel):
    """An event produced by the runtime headed toward a channel.

    Runtime → EventBus → Gateway Layer
    """

    session_id: str
    type: OutboundType = OutboundType.MESSAGE
    content: str = ""
    media: list[dict[str, Any]] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)
    streaming: bool = False
    timestamp: datetime = Field(default_factory=lambda: datetime.now(UTC))
