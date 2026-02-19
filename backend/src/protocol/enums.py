"""Event types, statuses, and priority enumerations.

Maps to design doc 00-common-types.md §3–§5.
"""

from enum import StrEnum


class Priority(StrEnum):
    """Message processing priority."""

    HIGH = "high"
    NORMAL = "normal"


class OutboundType(StrEnum):
    """Outbound event classification."""

    THOUGHT = "thought"
    MESSAGE = "message"
    STATUS = "status"
    ERROR = "error"


class ChannelName(StrEnum):
    """Supported communication channels."""

    DESKTOP = "desktop"
    TELEGRAM = "telegram"
    WHATSAPP = "whatsapp"
    DISCORD = "discord"
    SYSTEM = "system"


class ClientFrameType(StrEnum):
    """Frame types sent by the client over WebSocket."""

    CHAT_SEND = "chat.send"
    TOOL_RESULT = "tool.result"


class ServerFrameType(StrEnum):
    """Frame types sent by the server over WebSocket."""

    AGENT_THOUGHT = "agent.thought"
    AGENT_MESSAGE = "agent.message"
    STATUS_UPDATE = "status.update"
    HEALTH_TICK = "health.tick"
    HELLO_OK = "hello-ok"
