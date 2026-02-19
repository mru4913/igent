"""Telegram channel (long-polling, @mention trigger).

Maps to design doc 01-gateway.md §3 (Channels).
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import re
from typing import Any

import httpx

from src.event_bus import EventBus
from src.gateway.channels.base import BaseChannel, OnInbound, OnSessionStart
from src.gateway.filter import DrainMergeFilter
from src.protocol.enums import ChannelName, Priority

logger = logging.getLogger(__name__)

_TG_API_URL = "https://api.telegram.org/bot{token}/{method}"


def _markdown_to_telegram_html(text: str) -> str:
    """Convert Markdown to Telegram-safe HTML.

    Telegram's HTML subset is very limited. This function protects code blocks
    and inline code from being mangled by other replacements, then converts
    bold/italic/links, and finally restores the code.
    """
    # 1. Protect fenced code blocks
    code_blocks: list[str] = []

    def _save_code_block(m: re.Match[str]) -> str:
        code_blocks.append(m.group(1))
        return f"\x00CB{len(code_blocks) - 1}\x00"

    text = re.sub(r"```[\w]*\n?([\s\S]*?)```", _save_code_block, text)

    # 2. Protect inline code
    inline_codes: list[str] = []

    def _save_inline(m: re.Match[str]) -> str:
        inline_codes.append(m.group(1))
        return f"\x00IC{len(inline_codes) - 1}\x00"

    text = re.sub(r"`([^`]+)`", _save_inline, text)

    # 3. Headings → bold (Telegram has no headings)
    text = re.sub(r"^#{1,6}\s+(.+)", r"<b>\1</b>", text, flags=re.MULTILINE)

    # 4. Block quotes → plain text (or italic if preferred)
    text = re.sub(r"^>\s*(.*)", r"<i>\1</i>", text, flags=re.MULTILINE)

    # 5. Escape HTML entities in the remaining text
    text = text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    # 6. Links [text](url) → <a href="url">text</a>
    # Note: simplistic regex, might fail on nested brackets
    text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r'<a href="\2">\1</a>', text)

    # 7. Bold **text** or __text__
    text = re.sub(r"(\*\*|__)(.+?)\1", r"<b>\2</b>", text)

    # 8. Italic *text* or _text_
    # Avoid matching snake_case within words
    text = re.sub(
        r"(?<![a-zA-Z0-9])([*_])([^\1]+?)\1(?![a-zA-Z0-9])", r"<i>\2</i>", text
    )

    # 9. Strikethrough ~~text~~
    text = re.sub(r"~~(.+?)~~", r"<s>\1</s>", text)

    # 10. List bullets
    text = re.sub(r"^[-*]\s+", "• ", text, flags=re.MULTILINE)

    # 11. Restore inline code (HTML escaped)
    for i, code in enumerate(inline_codes):
        escaped = code.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        text = text.replace(f"\x00IC{i}\x00", f"<code>{escaped}</code>")

    # 12. Restore code blocks (HTML escaped, wrapped in <pre>)
    for i, code in enumerate(code_blocks):
        escaped = code.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        text = text.replace(f"\x00CB{i}\x00", f"<pre>{escaped}</pre>")

    return text


class TelegramChannel(BaseChannel):
    """Telegram Bot API adapter using httpx long-polling.

    * Private messages: Always accepted if user is allowed.
    * Group messages: Accepted only on @mention.
    """

    name = ChannelName.TELEGRAM

    def __init__(
        self,
        *,
        bot_token: str,
        allowed_users: list[int],
        event_bus: EventBus,
        on_inbound: OnInbound,
        on_session_start: OnSessionStart | None = None,
        drain_filter: DrainMergeFilter | None = None,
    ) -> None:
        # Convert int IDs to string for BaseChannel check
        allow_set = {str(u) for u in allowed_users} if allowed_users else None
        super().__init__(
            allow_list=allow_set,
            on_inbound=on_inbound,
            on_session_start=on_session_start,
            drain_filter=drain_filter,
        )
        self._token = bot_token
        self._event_bus = event_bus
        self._client: httpx.AsyncClient | None = None
        self._poll_task: asyncio.Task[None] | None = None
        self._bot_username: str = ""
        self._running = False
        self._offset = 0

    # ── Lifecycle ────────────────────────────────────────────────────

    async def start(self) -> None:
        """Initialize HTTP client and start polling task."""
        self._client = httpx.AsyncClient(timeout=httpx.Timeout(60.0))
        try:
            me = await self._call_api("getMe")
        except Exception as exc:
            logger.error("Telegram getMe failed: %s", exc)
            return

        self._bot_username = me.get("username", "")
        logger.info("Telegram bot @%s connected", self._bot_username)
        self._running = True

        # Drain pending updates on startup to avoid message avalanches
        await self._drain_pending_updates()

        self._poll_task = asyncio.create_task(self._poll_loop())

    async def stop(self) -> None:
        """Stop polling and close HTTP client."""
        self._running = False
        if self._poll_task is not None:
            self._poll_task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._poll_task
        if self._client is not None:
            await self._client.aclose()
            self._client = None

    # ── Public API ───────────────────────────────────────────────────

    async def send(
        self,
        session_id: str,
        content: str,
        media: list[dict[str, Any]] | None = None,
    ) -> None:
        """Send a message to the Telegram chat.

        session_id is expected to be "tg:<chat_id>" (e.g. "tg:123456789").
        """
        if not session_id.startswith("tg:"):
            logger.warning("Invalid Telegram session_id: %r", session_id)
            return

        chat_id_str = session_id[3:]
        try:
            chat_id = int(chat_id_str)
        except ValueError:
            logger.warning("Invalid Telegram chat_id: %r", chat_id_str)
            return

        html = _markdown_to_telegram_html(content)
        try:
            await self._call_api(
                "sendMessage", chat_id=chat_id, text=html, parse_mode="HTML"
            )
        except Exception:
            # Fallback to plain text on Markdown parsing error
            logger.warning("Failed to send HTML, falling back to plain text")
            await self._call_api("sendMessage", chat_id=chat_id, text=content)

    # ── Internals ────────────────────────────────────────────────────

    async def _call_api(self, method: str, **params: Any) -> Any:
        if self._client is None:
            raise RuntimeError("TelegramChannel not started")
        url = _TG_API_URL.format(token=self._token, method=method)
        resp = await self._client.post(url, json=params)
        resp.raise_for_status()
        data = resp.json()
        if not data.get("ok"):
            raise RuntimeError(f"Telegram API error: {data}")
        return data.get("result")

    async def _drain_pending_updates(self) -> None:
        """Consume pending updates without processing them."""
        try:
            updates = await self._call_api("getUpdates", offset=-1, timeout=0)
            if updates:
                self._offset = updates[-1]["update_id"] + 1
                logger.info("Skipped %d pending Telegram updates", len(updates))
        except Exception as exc:
            logger.warning("Failed to drain updates: %s", exc)

    async def _poll_loop(self) -> None:
        while self._running:
            try:
                updates = await self._call_api(
                    "getUpdates", offset=self._offset, timeout=30
                )
                for update in updates:
                    self._offset = update["update_id"] + 1
                    await self._handle_update(update)
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.error("Telegram poll error: %s", exc)
                await asyncio.sleep(5)

    async def _handle_update(self, update: dict[str, Any]) -> None:
        message = update.get("message")
        if not message:
            return

        text = message.get("text", "")
        if not text:
            return

        chat = message.get("chat", {})
        sender = message.get("from", {})
        sender_id = str(sender.get("id"))
        chat_id = str(chat.get("id"))
        chat_type = chat.get("type", "private")

        # Group logic: only reply if mentioned
        if chat_type in ("group", "supergroup"):
            mention = f"@{self._bot_username}"
            if mention not in text:
                return
            # Remove mention from text
            text = text.replace(mention, "").strip()

        # Session ID for Telegram is "tg:<chat_id>"
        session_id = f"tg:{chat_id}"

        await self._handle_message(
            sender_id=sender_id,
            session_id=session_id,
            content=text,
            # Telegram users can generally wait a bit more than direct desktop users
            priority=Priority.NORMAL,
        )
