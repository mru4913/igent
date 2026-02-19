"""Message routing and InboundMessage construction.

Maps to design doc 01-gateway.md §6 (消息路由).
"""

from __future__ import annotations

from typing import Any

from src.protocol.enums import ChannelName, Priority
from src.protocol.messages import InboundMessage

# Default priority per channel — Desktop user is staring at the screen,
# so they get HIGH priority; IM channels are asynchronous.
_CHANNEL_DEFAULT_PRIORITY: dict[ChannelName, Priority] = {
    ChannelName.DESKTOP: Priority.HIGH,
    ChannelName.TELEGRAM: Priority.NORMAL,
    ChannelName.WHATSAPP: Priority.NORMAL,
    ChannelName.DISCORD: Priority.NORMAL,
    ChannelName.SYSTEM: Priority.HIGH,
}


def build_inbound(
    *,
    channel: ChannelName,
    sender_id: str,
    session_id: str,
    content: str = "",
    media: list[dict[str, Any]] | None = None,
    metadata: dict[str, Any] | None = None,
    priority: Priority | None = None,
) -> InboundMessage:
    """Build a validated ``InboundMessage`` with channel-aware defaults."""
    return InboundMessage(
        channel=channel,
        sender_id=sender_id,
        session_id=session_id,
        content=content,
        media=media or [],
        metadata=metadata or {},
        priority=priority or _CHANNEL_DEFAULT_PRIORITY.get(channel, Priority.NORMAL),
    )
