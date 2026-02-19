"""Session Persistence (JSONL-based).

Maps to design doc 02-session.md §4 (SessionStore).
"""

from __future__ import annotations

import json
import logging
import os
from typing import Any

from src.constants import SESSIONS_DIR

logger = logging.getLogger(__name__)


class SessionStore:
    """JSONL append-only storage for session history.

    Each session has a corresponding `{session_id}.jsonl` file in
    `~/.igent/sessions/`.
    """

    def __init__(self, session_id: str) -> None:
        self.session_id = session_id
        self._path = SESSIONS_DIR / f"{session_id}.jsonl"
        # Ensure directory exists
        SESSIONS_DIR.mkdir(parents=True, exist_ok=True)

    def append_inbound(
        self,
        message_id: str,
        parent_id: str | None,
        session_id: str,
        channel: str,
        sender_id: str,
        priority: str,
        content: list[dict[str, Any]],
        timestamp: int,
    ) -> None:
        """Append an inbound message to file.

        Args:
            message_id: Unique message identifier (UUID)
            parent_id: Parent message ID for threading
            session_id: Session identifier
            channel: Channel name (telegram, desktop, whatsapp)
            sender_id: Sender identifier
            priority: Message priority (HIGH, NORMAL, LOW)
            content: Content array (JSON-serializable dicts per 02-session.md §4.1.6)
            timestamp: Unix timestamp (seconds)
        """
        self._write_line(
            {
                "_type": "message",
                "version": "1.0",
                "id": message_id,
                "parent_id": parent_id,
                "timestamp": timestamp,
                "session_id": session_id,
                "direction": "inbound",
                "channel": channel,
                "sender_id": sender_id,
                "priority": priority,
                "message": {
                    "role": "user",
                    "content": content,
                },
            }
        )

    def append_outbound(
        self,
        message_id: str,
        parent_id: str | None,
        session_id: str,
        role: str,
        content: list[dict[str, Any]],
        timestamp: int,
        model: dict[str, str] | None = None,
        usage: dict[str, int] | None = None,
    ) -> None:
        """Append an outbound message to file.

        Args:
            message_id: Unique message identifier (UUID)
            parent_id: Parent message ID for threading
            session_id: Session identifier
            role: Message role (user, assistant)
            content: Content array (JSON-serializable dicts per 02-session.md §4.1.6)
            timestamp: Unix timestamp (seconds)
            model: Model information dict
            usage: Token usage dict
        """
        record = {
            "_type": "message",
            "version": "1.0",
            "id": message_id,
            "parent_id": parent_id,
            "timestamp": timestamp,
            "session_id": session_id,
            "direction": "outbound",
            "message": {
                "role": role,
                "content": content,
            },
        }
        if model:
            record["model"] = model
        if usage:
            record["usage"] = usage
        self._write_line(record)

    def touch_metadata(
        self,
        session_id: str,
        updated_at: int,
        last_active_at: int,
        last_priority: str,
        *,
        created_at: int | None = None,
        channel: str = "",
        sender_id: str = "",
        status: str = "active",
    ) -> None:
        """Append a metadata update line.

        Args:
            session_id: Session identifier
            created_at: Unix timestamp (seconds), None for existing
            updated_at: Unix timestamp (seconds)
            last_active_at: Unix timestamp (seconds)
            last_priority: Priority level
            channel: Channel name
            sender_id: Sender identifier
            status: Session status (active, idle, closed)
        """
        meta = {
            "_type": "metadata",
            "session_id": session_id,
            "updated_at": updated_at,
            "last_active_at": last_active_at,
            "last_priority": last_priority,
            "channel": channel,
            "sender_id": sender_id,
            "status": status,
        }
        if created_at is not None:
            meta["created_at"] = created_at
        self._write_line(meta)

    def _write_line(self, record: dict[str, Any]) -> None:
        """Write a single JSON line with flush+fsync for crash safety."""
        try:
            with self._path.open("a", encoding="utf-8") as f:
                f.write(json.dumps(record, ensure_ascii=False) + "\n")
                f.flush()
                # Use fsync to ensure data hits disk
                os.fsync(f.fileno())
        except Exception:
            logger.exception("Failed to write to session store %s", self.session_id)

    def load_all(self) -> list[dict[str, Any]]:
        """Load all records from JSONL file (audit/debug)."""
        if not self._path.exists():
            return []

        records = []
        with self._path.open("r", encoding="utf-8") as f:
            for line_no, raw_line in enumerate(f, 1):
                line = raw_line.strip()
                if not line:
                    continue
                try:
                    records.append(json.loads(line))
                except json.JSONDecodeError:
                    logger.warning("Session %s: skipped corrupt line %d", self.session_id, line_no)
        return records

    def load_history(self, max_messages: int = 50) -> list[dict[str, Any]]:
        """Load recent chat history for LLM context.

        Filters for role=user/assistant messages only.
        """
        all_records = self.load_all()
        messages = []
        for r in all_records:
            if r.get("_type") != "message":
                continue
            # Get nested message object
            msg_obj = r.get("message", {})
            role = msg_obj.get("role")
            # Only keep user/assistant messages
            if role in ("user", "assistant"):
                messages.append(r)
        return messages[-max_messages:]

    def load_metadata(self) -> dict[str, Any] | None:
        """Get latest metadata record (for list_sessions quick overview).

        This is inefficient for large files, but metadata is usually sparse.
        Optimization: Read from end of file backwards if needed later.
        """
        all_records = self.load_all()
        for r in reversed(all_records):
            if r.get("_type") == "metadata":
                return r
        return None

    def delete(self) -> bool:
        """Delete session file."""
        if self._path.exists():
            self._path.unlink()
            return True
        return False
