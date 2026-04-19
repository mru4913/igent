//! Session management: lifecycle, key generation, context building.
//!
//! - Deterministic session keys per platform
//! - system_prompt stored per-session for cache reuse (Anthropic prefix cache)
//! - JSONL dual-write for human-readable backup

use crate::context::traits::{MemoryStore, SessionStore};
use crate::error::Result;
use crate::services::api::{LlmClient, LlmMessage, LlmResponse};
use crate::types::ipc::{Message, MessageRole, Session};
use chrono::Utc;
use std::sync::Arc;
use uuid::Uuid;

/// Platform source for deterministic session key generation.
#[allow(dead_code)]
pub enum SessionSource {
    // Used for multi-platform key generation (Web/Telegram planned for v0.3)
    Desktop,
    Web,
    TelegramDm { chat_id: String },
    TelegramGroup { chat_id: String, user_id: String },
}

#[allow(dead_code)]
impl SessionSource {
    pub fn to_key(&self) -> String {
        match self {
            SessionSource::Desktop => "igent:desktop".into(),
            SessionSource::Web => "igent:web".into(),
            SessionSource::TelegramDm { chat_id } => {
                format!("igent:telegram:dm:{chat_id}")
            }
            SessionSource::TelegramGroup { chat_id, user_id } => {
                format!("igent:telegram:group:{chat_id}:{user_id}")
            }
        }
    }
}

/// Active session context used by the agent loop.
pub struct ActiveSession {
    pub session: Session,
    pub messages: Vec<Message>,
    pub system_prompt: String,
}

impl ActiveSession {
    /// Load or create a session and build its context.
    pub async fn load(
        session_key: &str,
        session_store: &dyn SessionStore,
        memory_store: &dyn MemoryStore,
        context_window_messages: usize,
    ) -> Result<Self> {
        let session = session_store.get_or_create(session_key).await?;

        let messages = session_store
            .get_messages(&session.id, context_window_messages)
            .await?;

        // Build system prompt by injecting memory files.
        // Injected as temporary context, not persisted to history.
        let system_prompt = build_system_prompt(memory_store).await?;

        tracing::debug!(
            session_id = session.id,
            message_count = messages.len(),
            "Loaded session"
        );

        Ok(ActiveSession {
            session,
            messages,
            system_prompt,
        })
    }

    /// Build the message list for the LLM API call.
    /// System prompt is prepended but NOT stored in DB.
    pub fn build_llm_messages(&self) -> Vec<LlmMessage> {
        let mut llm_msgs = Vec::with_capacity(self.messages.len() + 1);

        // System prompt first (not in DB)
        if !self.system_prompt.is_empty() {
            llm_msgs.push(LlmMessage::system(&self.system_prompt));
        }

        // Conversation history
        for msg in &self.messages {
            llm_msgs.push(LlmMessage::from_ipc(msg));
        }

        llm_msgs
    }

    /// Append a user message to the session.
    pub async fn add_user_message(
        &mut self,
        content: &str,
        session_store: &dyn SessionStore,
    ) -> Result<Message> {
        let msg = Message {
            id: Uuid::new_v4().to_string(),
            session_id: self.session.id.clone(),
            role: MessageRole::User,
            content: Some(content.to_string()),
            tool_calls: None,
            tool_call_id: None,
            tool_name: None,
            model: None,
            finish_reason: None,
            created_at: Utc::now(),
            prompt_tokens: 0,
            completion_tokens: 0,
        };
        session_store.append_message(&msg).await?;
        self.messages.push(msg.clone());
        Ok(msg)
    }

    /// Append an assistant response to the session.
    pub async fn add_assistant_message(
        &mut self,
        response: &LlmResponse,
        model: &str,
        session_store: &dyn SessionStore,
    ) -> Result<Message> {
        let (content, tool_calls) = match response {
            LlmResponse::Message { content, .. } => (Some(content.clone()), None),
            LlmResponse::ToolCalls { calls, .. } => {
                let tc_json: Vec<crate::types::ipc::ToolCall> = calls.clone();
                (None, Some(tc_json))
            }
        };

        let msg = Message {
            id: Uuid::new_v4().to_string(),
            session_id: self.session.id.clone(),
            role: MessageRole::Assistant,
            content,
            tool_calls,
            tool_call_id: None,
            tool_name: None,
            model: Some(model.to_string()),
            finish_reason: Some(response.finish_reason().to_string()),
            created_at: Utc::now(),
            prompt_tokens: response.prompt_tokens(),
            completion_tokens: response.completion_tokens(),
        };
        session_store.append_message(&msg).await?;
        self.messages.push(msg.clone());
        Ok(msg)
    }

    /// Append a tool result to the session.
    pub async fn add_tool_result(
        &mut self,
        tool_call_id: &str,
        tool_name: &str,
        result: &str,
        session_store: &dyn SessionStore,
    ) -> Result<()> {
        let msg = Message {
            id: Uuid::new_v4().to_string(),
            session_id: self.session.id.clone(),
            role: MessageRole::Tool,
            content: Some(result.to_string()),
            tool_calls: None,
            tool_call_id: Some(tool_call_id.to_string()),
            tool_name: Some(tool_name.to_string()),
            model: None,
            finish_reason: None,
            created_at: Utc::now(),
            prompt_tokens: 0,
            completion_tokens: 0,
        };
        session_store.append_message(&msg).await?;
        self.messages.push(msg);
        Ok(())
    }
}

/// Generate a short title for a session using the LLM.
/// Takes the first user message and first assistant reply, asks LLM for a 3-7 word title.
/// Runs asynchronously and does NOT block the main conversation.
pub async fn auto_title(
    session: &Session,
    messages: &[Message],
    llm: Arc<dyn LlmClient>,
    session_store: &dyn SessionStore,
) -> Result<String> {
    let user_msg = messages
        .iter()
        .find(|m| m.role == MessageRole::User)
        .map(|m| truncate_str(m.content_str(), 500))
        .unwrap_or_default();

    let assistant_msg = messages
        .iter()
        .find(|m| m.role == MessageRole::Assistant && !m.content_str().is_empty())
        .map(|m| truncate_str(m.content_str(), 500))
        .unwrap_or_default();

    if user_msg.is_empty() {
        return Ok(String::new());
    }

    let prompt = format!(
        "Based on the following conversation, generate a short title (3-7 words). \
         Reply with ONLY the title, no quotes, no punctuation at the end.\n\n\
         User: {user_msg}\n\
         Assistant: {assistant_msg}"
    );

    let msgs = vec![
        LlmMessage::system("You are a title generator. Output only the title."),
        LlmMessage::user(prompt),
    ];

    let noop: Box<dyn Fn(String) + Send + 'static> = Box::new(|_| {});
    let response = llm.chat_stream(&msgs, None, noop).await?;

    let title = match response {
        LlmResponse::Message { content, .. } => content.trim().to_string(),
        _ => String::new(),
    };

    if !title.is_empty() {
        session_store.update_title(&session.id, &title).await?;
        tracing::info!(session_id = session.id, title = title, "Auto-titled session");
    }

    Ok(title)
}

fn truncate_str(s: &str, max_chars: usize) -> String {
    let chars: Vec<char> = s.chars().collect();
    if chars.len() <= max_chars {
        s.to_string()
    } else {
        chars[..max_chars].iter().collect::<String>() + "..."
    }
}

/// Build the system prompt by reading memory files.
async fn build_system_prompt(memory_store: &dyn MemoryStore) -> Result<String> {
    // Log errors but don't fail the entire conversation if a memory file is unreadable.
    // Missing files return "" (by FileMemoryStore design), but IO/permission errors are logged.
    let soul = memory_store.read("SOUL").await.unwrap_or_else(|e| {
        tracing::warn!(error = %e, "Failed to read SOUL.md");
        String::new()
    });
    let agents = memory_store.read("AGENTS").await.unwrap_or_else(|e| {
        tracing::warn!(error = %e, "Failed to read AGENTS.md");
        String::new()
    });
    let user = memory_store.read("USER").await.unwrap_or_else(|e| {
        tracing::warn!(error = %e, "Failed to read USER.md");
        String::new()
    });
    let memory = memory_store.read("MEMORY").await.unwrap_or_else(|e| {
        tracing::warn!(error = %e, "Failed to read MEMORY.md");
        String::new()
    });

    let mut parts = Vec::new();
    if !soul.is_empty() {
        parts.push(soul);
    }
    if !agents.is_empty() {
        parts.push(agents);
    }
    if !user.is_empty() {
        parts.push(user);
    }
    if !memory.is_empty() {
        parts.push(memory);
    }

    Ok(parts.join("\n\n---\n\n"))
}
