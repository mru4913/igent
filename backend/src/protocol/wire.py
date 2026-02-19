"""Wire protocol frame definitions.

Maps to design doc 01-gateway.md §4.2 (Client/Server frame types).
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel

from src.protocol.enums import ClientFrameType, ServerFrameType


class ClientFrame(BaseModel):
    """A frame sent by the client over the WebSocket connection."""

    type: ClientFrameType
    payload: dict[str, Any] = {}


class ServerFrame(BaseModel):
    """A frame sent by the server over the WebSocket connection."""

    type: ServerFrameType
    payload: dict[str, Any] = {}
