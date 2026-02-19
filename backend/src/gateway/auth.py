"""Connection authentication (loopback trust, token, pairing code).

Maps to design doc 01-gateway.md §5 (认证模型).

Decision tree:
  source == 127.0.0.1 / ::1 → Loopback trust (desktop direct connect)
  Token valid             → allow
  Pairing code matches    → issue Token → allow
  otherwise               → reject
"""

from __future__ import annotations

from fastapi import WebSocket

from src.config.settings import Settings
from src.exceptions import AuthenticationError


async def authenticate_ws(ws: WebSocket, settings: Settings) -> str:
    """Authenticate an incoming WebSocket connection.

    * **Loopback trust** — connections from ``127.0.0.1`` or ``::1`` are
      accepted unconditionally and return the identity ``"local:*"``.
    * **Token auth** — remote connections must supply an
      ``Authorization: Bearer <token>`` header matching
      ``settings.auth_token``.

    Returns the authenticated identity string on success.
    Raises ``AuthenticationError`` on failure.
    """
    client = ws.client
    if client is not None:
        host = client.host
        if host in ("127.0.0.1", "::1"):
            return "local:*"

    # Remote connection — require a configured auth token
    token = settings.auth_token
    if not token:
        raise AuthenticationError("No auth_token configured for remote connections")

    auth_header = ws.headers.get("authorization", "")
    if auth_header.startswith("Bearer "):
        supplied = auth_header[7:]
        if supplied == settings.auth_token:
            return f"token:{supplied[:8]}…"

    raise AuthenticationError("Invalid or missing Authorization header")
