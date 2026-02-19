"""Global constants (ports, paths, defaults)."""

from pathlib import Path

# ── Network ──────────────────────────────────────────────────────────
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 18793

# ── WebSocket ────────────────────────────────────────────────────────
WS_HEARTBEAT_INTERVAL_S = 30

# ── Drain-merge filter ───────────────────────────────────────────────
DRAIN_MERGE_WINDOW_MS = 500

# ── Filesystem paths ────────────────────────────────────────────────
IGENT_HOME = Path.home() / ".igent"
SESSIONS_DIR = IGENT_HOME / "sessions"
LOGS_DIR = IGENT_HOME / "logs"
CONFIG_DIR = IGENT_HOME / "config"
