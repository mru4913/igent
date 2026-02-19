"""Generic message filtering and drain-merge.

Maps to design doc 01-gateway.md §7 (消息过滤 — Drain Merge).

When a user sends multiple messages in quick succession (e.g. on Telegram),
this filter merges them into a single InboundMessage before forwarding to
the Session layer, preventing redundant LLM invocations.
"""

from __future__ import annotations

import asyncio

from src.protocol.messages import InboundMessage


class DrainMergeFilter:
    """Sliding-window drain-merge filter.

    When multiple messages arrive for the same session within
    *window_ms* milliseconds, they are merged into a single
    ``InboundMessage`` (content joined by newlines, media lists
    concatenated).  Each new message resets the timer.
    """

    def __init__(self, window_ms: int = 500) -> None:
        self._window_s = window_ms / 1000.0
        self._pending: dict[str, _PendingMerge] = {}
        self._lock = asyncio.Lock()

    async def submit(self, msg: InboundMessage) -> InboundMessage:
        """Submit a message and wait for the merge window to expire.

        Returns the (possibly merged) ``InboundMessage`` once the window
        closes without further input for the same session.
        """
        async with self._lock:
            key = msg.session_id
            if key in self._pending:
                pending = self._pending[key]
                pending.merge(msg)
                pending.reset_timer()
                future = pending.future
            else:
                pending = _PendingMerge(msg, self._window_s, self._lock, self._pending)
                self._pending[key] = pending
                future = pending.future
                pending.start_timer()

        return await future


class _PendingMerge:
    """Internal bookkeeping for one in-flight merge window."""

    def __init__(
        self,
        msg: InboundMessage,
        window_s: float,
        lock: asyncio.Lock,
        registry: dict[str, _PendingMerge],
    ) -> None:
        self._msg = msg
        self._window_s = window_s
        self._lock = lock
        self._registry = registry
        self._timer_handle: asyncio.TimerHandle | None = None
        self.future: asyncio.Future[InboundMessage] = (
            asyncio.get_running_loop().create_future()
        )

    def merge(self, other: InboundMessage) -> None:
        """Merge *other* into the accumulated message."""
        parts = [self._msg.content, other.content]
        merged_content = "\n".join(p for p in parts if p)
        merged_media = list(self._msg.media) + list(other.media)
        self._msg = self._msg.model_copy(
            update={"content": merged_content, "media": merged_media}
        )

    def reset_timer(self) -> None:
        """Cancel the existing timer and restart it."""
        if self._timer_handle is not None:
            self._timer_handle.cancel()
        self.start_timer()

    def start_timer(self) -> None:
        """Schedule the merge window expiry."""
        loop = asyncio.get_running_loop()
        self._timer_handle = loop.call_later(self._window_s, self._fire)

    def _fire(self) -> None:
        """Called when the merge window expires — deliver the merged message."""
        key = self._msg.session_id
        self._registry.pop(key, None)
        if not self.future.done():
            self.future.set_result(self._msg)
