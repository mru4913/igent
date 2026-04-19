//! Storage traits for session and memory access.
//!
//! Trait-based abstraction allows swapping SQLite for other backends later
//! (e.g. remote sync in v0.5).

use crate::error::Result;
use crate::types::ipc::{Message, Session};
use async_trait::async_trait;

/// Persistent storage for chat sessions.
#[async_trait]
#[allow(dead_code)]
pub trait SessionStore: Send + Sync {
    /// Get or create the active session for a given key.
    async fn get_or_create(&self, key: &str) -> Result<Session>;

    /// Find the active (non-ended) session for a key, returning None if absent.
    async fn find_active_session(&self, key: &str) -> Result<Option<Session>>;

    /// Persist a new message to a session.
    async fn append_message(&self, message: &Message) -> Result<()>;

    /// Load recent messages for a session (newest last).
    async fn get_messages(&self, session_id: &str, limit: usize) -> Result<Vec<Message>>;

    /// Full-text search across messages.
    async fn search_messages(&self, query: &str, limit: usize) -> Result<Vec<Message>>;

    /// Update session title.
    async fn update_title(&self, session_id: &str, title: &str) -> Result<()>;

    /// Mark a session as ended.
    async fn end_session(&self, session_id: &str, reason: &str) -> Result<()>;

    /// List sessions ordered by most recent first.
    async fn list_sessions(&self, limit: usize) -> Result<Vec<Session>>;
}

/// Access to the memory file system (SOUL.md, USER.md, etc.).
#[async_trait]
#[allow(dead_code)]
pub trait MemoryStore: Send + Sync {
    /// Read a named memory file (e.g. "SOUL", "USER").
    async fn read(&self, name: &str) -> Result<String>;

    /// Write/overwrite a named memory file.
    async fn write(&self, name: &str, content: &str) -> Result<()>;

    /// Append text to a named memory file.
    async fn append(&self, name: &str, content: &str) -> Result<()>;

    /// List all available memory file names.
    async fn list(&self) -> Result<Vec<String>>;
}
