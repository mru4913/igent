"""Async event bus (in-process pub-sub, shared across all layers).

Maps to design doc 04-response.md — EventBus is the single transport
for all outbound events from Runtime to Gateway.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections import defaultdict
from collections.abc import Callable, Coroutine
from typing import Any

logger = logging.getLogger(__name__)

Callback = Callable[..., Coroutine[Any, Any, None]]


class EventBus:
    """In-process async pub-sub.

    * ``subscribe(topic, callback)`` — returns a subscription id.
    * ``publish(topic, data)`` — fan-out to all subscribers; exceptions
      in individual callbacks are logged but never propagate.
    * ``unsubscribe(sub_id)`` — remove a subscription by id.

    The internal lock protects *only* dictionary mutations, never held
    while callbacks execute, so callbacks are free to re-enter the bus.
    """

    def __init__(self) -> None:
        self._subs: defaultdict[str, dict[str, Callback]] = defaultdict(dict)
        self._lock = asyncio.Lock()

    async def subscribe(self, topic: str, callback: Callback) -> str:
        """Register *callback* for *topic* and return a subscription id."""
        sub_id = uuid.uuid4().hex
        async with self._lock:
            self._subs[topic][sub_id] = callback
        return sub_id

    async def unsubscribe(self, sub_id: str) -> None:
        """Remove the subscription identified by *sub_id*."""
        async with self._lock:
            for topic_subs in self._subs.values():
                if sub_id in topic_subs:
                    del topic_subs[sub_id]
                    return

    async def publish(self, topic: str, data: Any) -> None:
        """Fan-out *data* to every subscriber of *topic*.

        Callbacks run concurrently via ``asyncio.gather``.  A failing
        callback is logged and silenced so it cannot break siblings.
        """
        async with self._lock:
            callbacks = list(self._subs.get(topic, {}).values())

        if not callbacks:
            return

        async def _safe(cb: Callback) -> None:
            try:
                await cb(data)
            except Exception:
                logger.exception("EventBus callback error on topic %r", topic)

        await asyncio.gather(*(_safe(cb) for cb in callbacks))
