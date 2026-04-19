//! Session search tool: cross-session recall via FTS5 and metadata listing.
//!
//! Two modes:
//! 1. Recent sessions (no query) — returns session metadata, zero LLM cost
//! 2. Keyword search (with query) — FTS5 full-text search, returns matching snippets

use crate::context::db::SqliteStore;
use crate::context::traits::SessionStore;
use crate::error::{IgentError, Result};
use crate::tools::registry::{Tool, ToolContext};
use crate::tools::util::char_boundary;
use async_trait::async_trait;
use std::collections::HashMap;
use std::sync::Arc;

const DEFAULT_LIMIT: usize = 3;
const MAX_LIMIT: usize = 5;
const SNIPPET_MAX_CHARS: usize = 500;

pub struct SessionSearchTool {
    store: Arc<SqliteStore>,
    current_session_id: Option<String>,
}

impl SessionSearchTool {
    pub fn new(store: Arc<SqliteStore>, current_session_id: Option<String>) -> Self {
        Self { store, current_session_id }
    }
}

#[async_trait]
impl Tool for SessionSearchTool {
    fn name(&self) -> &str {
        "session_search"
    }

    fn description(&self) -> &str {
        "Search past conversation sessions for relevant context. \
         Without a query: returns metadata for recent sessions (title, date, message count). \
         With a query: performs full-text search across all message history and returns matching snippets grouped by session. \
         Useful for recalling decisions, instructions, or context from previous conversations."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "Search query keywords. Omit to list recent sessions."
                },
                "limit": {
                    "type": "integer",
                    "description": "Max number of sessions to return (default: 3, max: 5)"
                }
            }
        })
    }

    async fn execute(&self, args: serde_json::Value, _ctx: &ToolContext) -> Result<String> {
        let query = args["query"].as_str().map(|s| s.trim()).filter(|s| !s.is_empty());
        let limit = args["limit"]
            .as_u64()
            .map(|n| (n as usize).min(MAX_LIMIT))
            .unwrap_or(DEFAULT_LIMIT);

        let current = self.current_session_id.as_deref();
        match query {
            None => list_recent_sessions(&self.store, limit, current).await,
            Some(q) => search_sessions(&self.store, q, limit, current).await,
        }
    }
}

async fn list_recent_sessions(
    store: &SqliteStore,
    limit: usize,
    current_session_id: Option<&str>,
) -> Result<String> {
    // Fetch extra to account for filtering out current session
    let sessions = store.list_sessions(limit + 1).await?;

    let filtered: Vec<_> = sessions
        .iter()
        .filter(|s| {
            if let Some(current) = current_session_id {
                s.id != current
            } else {
                true
            }
        })
        .take(limit)
        .collect();

    if filtered.is_empty() {
        return Ok("No past sessions found.".into());
    }

    let mut output = String::from("Recent sessions:\n\n");

    for (i, s) in filtered.iter().enumerate() {
        let title = s.title.as_deref().unwrap_or("(untitled)");
        let created = s.created_at.format("%Y-%m-%d %H:%M");
        output.push_str(&format!(
            "{}. [{}] {} — {} messages, {} input / {} output tokens\n",
            i + 1,
            created,
            title,
            s.message_count,
            s.input_tokens,
            s.output_tokens,
        ));
    }

    Ok(output)
}

async fn search_sessions(
    store: &SqliteStore,
    query: &str,
    limit: usize,
    current_session_id: Option<&str>,
) -> Result<String> {
    // Search with a higher message limit so we can group by session
    let messages = store
        .search_messages(query, limit * 10)
        .await
        .map_err(|e| IgentError::ToolExecution {
            name: "session_search".into(),
            message: format!("FTS search failed: {e}"),
        })?;

    // Group by session_id, excluding current session.
    // Use Vec<(sid, snippets)> to preserve FTS rank order (best matches first).
    let mut session_order: Vec<String> = Vec::new();
    let mut by_session: HashMap<String, Vec<String>> = HashMap::new();

    for msg in &messages {
        if let Some(current) = current_session_id {
            if msg.session_id == current {
                continue;
            }
        }
        let content = msg.content.as_deref().unwrap_or("");
        if content.is_empty() {
            continue;
        }
        let snippet = if content.len() > SNIPPET_MAX_CHARS {
            let end = char_boundary(content, SNIPPET_MAX_CHARS);
            format!("{}…", &content[..end])
        } else {
            content.to_string()
        };
        let role = msg.role.to_string();
        let entry = format!("[{role}] {snippet}");

        if !by_session.contains_key(&msg.session_id) {
            session_order.push(msg.session_id.clone());
        }
        by_session
            .entry(msg.session_id.clone())
            .or_default()
            .push(entry);
    }

    if session_order.is_empty() {
        return Ok(format!("No results found for query: \"{query}\""));
    }

    let sessions = store.list_sessions(100).await.unwrap_or_default();
    let session_map: HashMap<&str, &crate::types::ipc::Session> =
        sessions.iter().map(|s| (s.id.as_str(), s)).collect();

    let mut output = format!("Search results for \"{query}\":\n\n");

    for (count, sid) in session_order.iter().enumerate() {
        if count >= limit {
            break;
        }

        let snippets = match by_session.get(sid) {
            Some(s) => s,
            None => continue,
        };

        let title = session_map
            .get(sid.as_str())
            .and_then(|s| s.title.as_deref())
            .unwrap_or("(untitled)");

        let created = session_map
            .get(sid.as_str())
            .map(|s| s.created_at.format("%Y-%m-%d %H:%M").to_string())
            .unwrap_or_default();

        output.push_str(&format!("── Session: {title} ({created}) ──\n"));
        for (i, snippet) in snippets.iter().enumerate().take(3) {
            output.push_str(&format!("  {}: {snippet}\n", i + 1));
        }
        if snippets.len() > 3 {
            output.push_str(&format!("  ... and {} more matches\n", snippets.len() - 3));
        }
        output.push('\n');
    }

    Ok(output)
}
