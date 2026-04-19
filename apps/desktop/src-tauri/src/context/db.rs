//! SQLite implementation of SessionStore and MemoryStore.
//!
//! Sessions are stored in igent.db (primary) and also written to
//! sessions/{id}.jsonl (human-readable backup) — Igent's "dual-write" design.

use crate::bootstrap::paths::{igent_memories_dir, igent_sessions_dir};
use crate::context::traits::{MemoryStore, SessionStore};
use crate::error::{IgentError, Result};
use crate::types::ipc::{Message, MessageRole, Session};
use async_trait::async_trait;
use chrono::Utc;
use rusqlite::{params, Connection};
use std::fs;
use std::sync::Mutex;
use uuid::Uuid;

pub struct SqliteStore {
    conn: Mutex<Connection>,
}

impl SqliteStore {
    pub fn new(conn: Connection) -> Self {
        SqliteStore {
            conn: Mutex::new(conn),
        }
    }

    /// Borrow the underlying Mutex<Connection> for shared use (e.g. metering).
    /// WAL mode supports concurrent reads, so sharing is safe as long as
    /// callers don't hold the lock across .await boundaries.
    pub fn connection(&self) -> &Mutex<Connection> {
        &self.conn
    }
}

/// Generate a human-readable session ID: `YYYYMMDD_HHMMSS_{hex8}`.
///
/// The timestamp prefix makes sessions easy to sort and identify in file listings.
/// The 8-char hex suffix prevents collisions when multiple sessions are created
/// within the same second.
fn generate_session_id() -> String {
    let now = Utc::now();
    let hex = &Uuid::new_v4().to_string().replace('-', "")[..8];
    format!("{}_{hex}", now.format("%Y%m%d_%H%M%S"))
}

const SESSION_COLUMNS: &str =
    "id, key, title, model, parent_id, created_at, updated_at, ended_at, \
     message_count, input_tokens, output_tokens";

fn session_from_row(row: &rusqlite::Row) -> rusqlite::Result<Session> {
    Ok(Session {
        id: row.get(0)?,
        key: row.get(1)?,
        title: row.get(2)?,
        model: row.get(3)?,
        parent_id: row.get(4)?,
        created_at: row
            .get::<_, String>(5)?
            .parse()
            .unwrap_or_else(|_| Utc::now()),
        updated_at: row
            .get::<_, String>(6)?
            .parse()
            .unwrap_or_else(|_| Utc::now()),
        ended_at: row
            .get::<_, Option<String>>(7)?
            .and_then(|s| s.parse().ok()),
        message_count: row.get(8)?,
        input_tokens: row.get(9)?,
        output_tokens: row.get(10)?,
    })
}

#[async_trait]
impl SessionStore for SqliteStore {
    async fn get_or_create(&self, key: &str) -> Result<Session> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| IgentError::Other("DB lock poisoned".into()))?;

        let existing: Option<Session> = conn
            .query_row(
                &format!(
                    "SELECT {SESSION_COLUMNS} FROM sessions
                     WHERE key = ?1 AND ended_at IS NULL
                     ORDER BY created_at DESC LIMIT 1"
                ),
                [key],
                session_from_row,
            )
            .ok();

        if let Some(session) = existing {
            return Ok(session);
        }

        let id = generate_session_id();
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO sessions (id, key, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)",
            params![id, key, now],
        )
        .map_err(IgentError::Database)?;

        tracing::info!(session_id = id, key, "Created new session");

        if let Err(e) = write_session_meta(&id, key) {
            tracing::warn!(error = %e, "Failed to write session_meta to JSONL");
        }

        Ok(Session {
            id,
            key: key.into(),
            title: None,
            model: None,
            parent_id: None,
            created_at: Utc::now(),
            updated_at: Utc::now(),
            ended_at: None,
            message_count: 0,
            input_tokens: 0,
            output_tokens: 0,
        })
    }

    async fn find_active_session(&self, key: &str) -> Result<Option<Session>> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| IgentError::Other("DB lock poisoned".into()))?;

        let session = conn
            .query_row(
                &format!(
                    "SELECT {SESSION_COLUMNS} FROM sessions
                     WHERE key = ?1 AND ended_at IS NULL
                     ORDER BY created_at DESC LIMIT 1"
                ),
                [key],
                session_from_row,
            )
            .ok();

        Ok(session)
    }

    async fn append_message(&self, message: &Message) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| IgentError::Other("DB lock poisoned".into()))?;

        let tool_calls_json = message
            .tool_calls
            .as_ref()
            .map(|tc| serde_json::to_string(tc).unwrap_or_default());

        conn.execute(
            r#"INSERT INTO messages
               (id, session_id, role, content, tool_calls, tool_call_id, tool_name,
                model, finish_reason, created_at, prompt_tokens, completion_tokens)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)"#,
            params![
                message.id,
                message.session_id,
                message.role.to_string(),
                message.content,
                tool_calls_json,
                message.tool_call_id,
                message.tool_name,
                message.model,
                message.finish_reason,
                message.created_at.to_rfc3339(),
                message.prompt_tokens,
                message.completion_tokens,
            ],
        )
        .map_err(IgentError::Database)?;

        // Update session stats: updated_at, message_count, token totals
        conn.execute(
            "UPDATE sessions SET
                updated_at = ?1,
                message_count = message_count + 1,
                input_tokens = input_tokens + ?2,
                output_tokens = output_tokens + ?3
             WHERE id = ?4",
            params![
                Utc::now().to_rfc3339(),
                message.prompt_tokens,
                message.completion_tokens,
                message.session_id,
            ],
        )
        .map_err(IgentError::Database)?;

        // Dual-write: append to JSONL file
        append_to_jsonl(message)?;

        Ok(())
    }

    async fn get_messages(&self, session_id: &str, limit: usize) -> Result<Vec<Message>> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| IgentError::Other("DB lock poisoned".into()))?;

        // Subquery selects the N most recent rows (DESC), outer query restores
        // chronological order (ASC) so the returned Vec is oldest-first — which is
        // what the LLM prompt builder expects.
        let mut stmt = conn
            .prepare(
                r#"SELECT id, session_id, role, content, tool_calls, tool_call_id,
                          tool_name, model, finish_reason, created_at,
                          prompt_tokens, completion_tokens
                   FROM (
                       SELECT * FROM messages
                       WHERE session_id = ?1
                       ORDER BY created_at DESC
                       LIMIT ?2
                   ) ORDER BY created_at ASC"#,
            )
            .map_err(IgentError::Database)?;

        let rows = stmt
            .query_map(params![session_id, limit as i64], |row| {
                let role_str: String = row.get(2)?;
                let role = match role_str.as_str() {
                    "user" => MessageRole::User,
                    "assistant" => MessageRole::Assistant,
                    "tool" => MessageRole::Tool,
                    _ => MessageRole::System,
                };
                let tool_calls_str: Option<String> = row.get(4)?;
                let tool_calls = tool_calls_str
                    .and_then(|s| serde_json::from_str(&s).ok());

                Ok(Message {
                    id: row.get(0)?,
                    session_id: row.get(1)?,
                    role,
                    content: row.get(3)?,
                    tool_calls,
                    tool_call_id: row.get(5)?,
                    tool_name: row.get(6)?,
                    model: row.get(7)?,
                    finish_reason: row.get(8)?,
                    created_at: row
                        .get::<_, String>(9)?
                        .parse()
                        .unwrap_or_else(|_| Utc::now()),
                    prompt_tokens: row.get(10)?,
                    completion_tokens: row.get(11)?,
                })
            })
            .map_err(IgentError::Database)?;

        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(IgentError::Database)
    }

    async fn search_messages(&self, query: &str, limit: usize) -> Result<Vec<Message>> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| IgentError::Other("DB lock poisoned".into()))?;

        // Escape FTS5 special characters to prevent query syntax injection.
        // Wrap each word in double-quotes so punctuation/operators are treated as literals.
        let safe_query: String = query
            .split_whitespace()
            .map(|word| format!("\"{}\"", word.replace('"', "")))
            .collect::<Vec<_>>()
            .join(" ");

        let mut stmt = conn
            .prepare(
                r#"SELECT m.id, m.session_id, m.role, m.content, m.tool_calls,
                          m.tool_call_id, m.tool_name, m.model, m.finish_reason,
                          m.created_at, m.prompt_tokens, m.completion_tokens
                   FROM messages m
                   JOIN messages_fts fts ON m.rowid = fts.rowid
                   WHERE messages_fts MATCH ?1
                   ORDER BY rank LIMIT ?2"#,
            )
            .map_err(IgentError::Database)?;

        let rows = stmt
            .query_map(params![safe_query, limit as i64], |row| {
                let role_str: String = row.get(2)?;
                let role = match role_str.as_str() {
                    "user" => MessageRole::User,
                    "assistant" => MessageRole::Assistant,
                    "tool" => MessageRole::Tool,
                    _ => MessageRole::System,
                };
                let tool_calls_str: Option<String> = row.get(4)?;
                let tool_calls = tool_calls_str.and_then(|s| serde_json::from_str(&s).ok());

                Ok(Message {
                    id: row.get(0)?,
                    session_id: row.get(1)?,
                    role,
                    content: row.get(3)?,
                    tool_calls,
                    tool_call_id: row.get(5)?,
                    tool_name: row.get(6)?,
                    model: row.get(7)?,
                    finish_reason: row.get(8)?,
                    created_at: row
                        .get::<_, String>(9)?
                        .parse()
                        .unwrap_or_else(|_| Utc::now()),
                    prompt_tokens: row.get(10)?,
                    completion_tokens: row.get(11)?,
                })
            })
            .map_err(IgentError::Database)?;

        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(IgentError::Database)
    }

    async fn update_title(&self, session_id: &str, title: &str) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| IgentError::Other("DB lock poisoned".into()))?;
        conn.execute(
            "UPDATE sessions SET title = ?1, updated_at = ?2 WHERE id = ?3",
            params![title, Utc::now().to_rfc3339(), session_id],
        )
        .map_err(IgentError::Database)?;
        Ok(())
    }

    async fn end_session(&self, session_id: &str, reason: &str) -> Result<()> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| IgentError::Other("DB lock poisoned".into()))?;
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE sessions SET ended_at = ?1, end_reason = ?2, updated_at = ?1 WHERE id = ?3",
            params![now, reason, session_id],
        )
        .map_err(IgentError::Database)?;
        Ok(())
    }

    async fn list_sessions(&self, limit: usize) -> Result<Vec<Session>> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| IgentError::Other("DB lock poisoned".into()))?;

        let mut stmt = conn
            .prepare(&format!(
                "SELECT {SESSION_COLUMNS} FROM sessions
                 ORDER BY created_at DESC LIMIT ?1"
            ))
            .map_err(IgentError::Database)?;

        let rows = stmt
            .query_map(params![limit as i64], session_from_row)
            .map_err(IgentError::Database)?;

        let mut sessions = Vec::new();
        for row in rows {
            sessions.push(row.map_err(IgentError::Database)?);
        }
        Ok(sessions)
    }
}

/// Write a session_meta header line to the JSONL file.
/// Makes the transcript self-describing: includes model, session key, and creation time.
pub fn write_session_meta(session_id: &str, key: &str) -> Result<()> {
    let sessions_dir = igent_sessions_dir().map_err(|e| IgentError::Bootstrap(e))?;
    let path = sessions_dir.join(format!("{session_id}.jsonl"));
    if path.exists() {
        return Ok(());
    }
    let meta = serde_json::json!({
        "_type": "session_meta",
        "sessionId": session_id,
        "key": key,
        "createdAt": Utc::now().to_rfc3339(),
    });
    let line = serde_json::to_string(&meta).map_err(IgentError::Json)?;
    use std::io::Write;
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(IgentError::Io)?;
    writeln!(file, "{line}").map_err(IgentError::Io)?;
    Ok(())
}

/// Append a message to the session's JSONL file (dual-write backup).
fn append_to_jsonl(message: &Message) -> Result<()> {
    let sessions_dir = igent_sessions_dir().map_err(|e| IgentError::Bootstrap(e))?;
    let path = sessions_dir.join(format!("{}.jsonl", message.session_id));
    let line = serde_json::to_string(message).map_err(IgentError::Json)?;
    use std::io::Write;
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(IgentError::Io)?;
    writeln!(file, "{line}").map_err(IgentError::Io)?;
    Ok(())
}

/// Atomically update `sessions/sessions.json`, the key → session_id index.
///
/// `sessions.json` is a flat JSON object: each key is a stable session_key and the
/// value records the current active session_id.
pub fn update_sessions_index(key: &str, session_id: &str, session: &Session) -> Result<()> {
    let sessions_dir = igent_sessions_dir().map_err(IgentError::Bootstrap)?;
    let index_path = sessions_dir.join("sessions.json");

    let mut index: serde_json::Map<String, serde_json::Value> = if index_path.exists() {
        let raw = fs::read_to_string(&index_path).map_err(IgentError::Io)?;
        serde_json::from_str(&raw).unwrap_or_default()
    } else {
        serde_json::Map::new()
    };

    index.insert(
        key.to_string(),
        serde_json::json!({
            "sessionId": session_id,
            "createdAt": session.created_at.to_rfc3339(),
            "updatedAt": Utc::now().to_rfc3339(),
            "messageCount": session.message_count,
            "inputTokens": session.input_tokens,
            "outputTokens": session.output_tokens,
        }),
    );

    // Atomic write: write to temp file then rename
    let tmp_path = sessions_dir.join(".sessions_tmp.json");
    let serialized = serde_json::to_string_pretty(&index).map_err(IgentError::Json)?;
    fs::write(&tmp_path, serialized).map_err(IgentError::Io)?;
    fs::rename(&tmp_path, &index_path).map_err(IgentError::Io)?;

    Ok(())
}

// ─── MemoryStore ─────────────────────────────────────────────────────────────

pub struct FileMemoryStore;

/// Sanitize memory file names to prevent directory traversal.
/// Same logic as commands/memory.rs for consistency.
fn sanitize_memory_name(name: &str) -> String {
    name.replace('/', "_").replace('\\', "_").replace("..", "")
}

#[async_trait]
impl MemoryStore for FileMemoryStore {
    async fn read(&self, name: &str) -> Result<String> {
        let safe = sanitize_memory_name(name);
        let path = igent_memories_dir().map_err(|e| IgentError::Bootstrap(e))?.join(format!("{safe}.md"));
        tokio::task::spawn_blocking(move || {
            if !path.exists() {
                return Ok(String::new());
            }
            fs::read_to_string(&path).map_err(IgentError::Io)
        })
        .await
        .map_err(|e| IgentError::Other(format!("spawn_blocking join: {e}")))?
    }

    async fn write(&self, name: &str, content: &str) -> Result<()> {
        let safe = sanitize_memory_name(name);
        let path = igent_memories_dir().map_err(|e| IgentError::Bootstrap(e))?.join(format!("{safe}.md"));
        let content = content.to_string();
        tokio::task::spawn_blocking(move || {
            fs::write(&path, content).map_err(IgentError::Io)
        })
        .await
        .map_err(|e| IgentError::Other(format!("spawn_blocking join: {e}")))?
    }

    async fn append(&self, name: &str, content: &str) -> Result<()> {
        let safe = sanitize_memory_name(name);
        let path = igent_memories_dir().map_err(|e| IgentError::Bootstrap(e))?.join(format!("{safe}.md"));
        let content = content.to_string();
        tokio::task::spawn_blocking(move || {
            use std::io::Write;
            let mut file = fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&path)
                .map_err(IgentError::Io)?;
            writeln!(file, "{content}").map_err(IgentError::Io)
        })
        .await
        .map_err(|e| IgentError::Other(format!("spawn_blocking join: {e}")))?
    }

    async fn list(&self) -> Result<Vec<String>> {
        let dir = igent_memories_dir().map_err(|e| IgentError::Bootstrap(e))?;
        tokio::task::spawn_blocking(move || {
            let mut names = Vec::new();
            for entry in fs::read_dir(&dir).map_err(IgentError::Io)?.flatten() {
                let path = entry.path();
                if path.extension().and_then(|s| s.to_str()) == Some("md") {
                    if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                        names.push(stem.to_string());
                    }
                }
            }
            Ok(names)
        })
        .await
        .map_err(|e| IgentError::Other(format!("spawn_blocking join: {e}")))?
    }
}
