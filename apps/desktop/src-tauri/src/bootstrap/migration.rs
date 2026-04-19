//! SQLite schema migrations for igent.db.
//!
//! Each migration is identified by a version number. On startup,
//! `run_migrations()` applies any pending migrations in order.
//! Schema versions are tracked explicitly to support safe upgrades.

use rusqlite::Connection;

/// Current schema version. Increment when adding new migrations.
pub const CURRENT_VERSION: u32 = 1;

/// Apply all pending migrations to the database.
pub fn run_migrations(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS _schema_version (
            version INTEGER NOT NULL,
            applied_at TEXT NOT NULL DEFAULT (datetime('now'))
        );",
    )?;

    let current: u32 = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM _schema_version",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);

    tracing::info!("DB schema: current={current}, target={CURRENT_VERSION}");

    if current < 1 {
        migrate_v1(conn)?;
        conn.execute(
            "INSERT INTO _schema_version (version) VALUES (1)",
            [],
        )?;
        tracing::info!("Applied migration v1");
    }

    Ok(())
}

/// v1: Core tables — sessions, messages, usage_daily, FTS5.
fn migrate_v1(conn: &Connection) -> anyhow::Result<()> {
    conn.execute_batch(r#"
        -- Sessions table.
        -- key is NOT unique: multiple sessions can share the same key (lineage/compression).
        -- Only one session per key should have ended_at IS NULL at a time.
        CREATE TABLE IF NOT EXISTS sessions (
            id          TEXT PRIMARY KEY,
            key         TEXT NOT NULL,           -- deterministic key e.g. "igent:desktop"
            title       TEXT,
            model       TEXT,
            system_prompt TEXT,
            parent_id   TEXT REFERENCES sessions(id),
            created_at  TEXT NOT NULL DEFAULT (datetime('now')),
            updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
            ended_at    TEXT,
            end_reason  TEXT,                   -- "compression" | "reset" | "manual"
            message_count    INTEGER DEFAULT 0,
            input_tokens     INTEGER DEFAULT 0,
            output_tokens    INTEGER DEFAULT 0
        );

        -- Messages table
        CREATE TABLE IF NOT EXISTS messages (
            id          TEXT PRIMARY KEY,
            session_id  TEXT NOT NULL REFERENCES sessions(id),
            role        TEXT NOT NULL,           -- "user" | "assistant" | "tool" | "system"
            content     TEXT,                    -- nullable for tool-call-only assistant messages
            tool_calls  TEXT,                    -- JSON array, nullable
            tool_call_id TEXT,                   -- for role=tool responses
            tool_name   TEXT,                    -- tool name that produced this result
            model       TEXT,
            finish_reason TEXT,                  -- "stop" | "tool_calls" | "length"
            created_at  TEXT NOT NULL DEFAULT (datetime('now')),
            prompt_tokens    INTEGER DEFAULT 0,
            completion_tokens INTEGER DEFAULT 0
        );

        -- FTS5 full-text index on message content
        CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
            content,
            content='messages',
            content_rowid='rowid'
        );

        CREATE TRIGGER IF NOT EXISTS messages_fts_insert
            AFTER INSERT ON messages BEGIN
                INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
            END;

        CREATE TRIGGER IF NOT EXISTS messages_fts_delete
            AFTER DELETE ON messages BEGIN
                INSERT INTO messages_fts(messages_fts, rowid, content)
                    VALUES ('delete', old.rowid, old.content);
            END;

        CREATE TRIGGER IF NOT EXISTS messages_fts_update
            AFTER UPDATE ON messages BEGIN
                INSERT INTO messages_fts(messages_fts, rowid, content)
                    VALUES ('delete', old.rowid, old.content);
                INSERT INTO messages_fts(rowid, content) VALUES (new.rowid, new.content);
            END;

        -- Daily token usage (for metering)
        CREATE TABLE IF NOT EXISTS usage_daily (
            date            TEXT NOT NULL,       -- YYYY-MM-DD
            model           TEXT NOT NULL,
            prompt_tokens   INTEGER DEFAULT 0,
            completion_tokens INTEGER DEFAULT 0,
            PRIMARY KEY (date, model)
        );

        -- Indexes
        CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_sessions_key ON sessions(key);
        CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at DESC);
    "#)?;

    Ok(())
}
