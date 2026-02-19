"""Gateway channels — all communication channels live here as peers."""

from src.gateway.channels.base import BaseChannel
from src.gateway.channels.manager import ChannelManager

__all__ = ["BaseChannel", "ChannelManager"]
