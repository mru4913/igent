//! LLM client abstraction.
//!
//! Trait-based design: each provider implements LlmClient.

pub mod openai;

use crate::error::Result;
use crate::types::ipc::{Message, ToolCall};
use async_trait::async_trait;

/// A completed LLM response.
#[derive(Debug)]
pub enum LlmResponse {
    /// Final text message — agent loop should break.
    Message {
        content: String,
        finish_reason: String,
        prompt_tokens: i64,
        completion_tokens: i64,
    },
    /// Model wants to call tools — agent loop should execute and continue.
    ToolCalls {
        calls: Vec<ToolCall>,
        finish_reason: String,
        prompt_tokens: i64,
        completion_tokens: i64,
    },
}

impl LlmResponse {
    pub fn prompt_tokens(&self) -> i64 {
        match self {
            LlmResponse::Message { prompt_tokens, .. } => *prompt_tokens,
            LlmResponse::ToolCalls { prompt_tokens, .. } => *prompt_tokens,
        }
    }

    pub fn completion_tokens(&self) -> i64 {
        match self {
            LlmResponse::Message { completion_tokens, .. } => *completion_tokens,
            LlmResponse::ToolCalls { completion_tokens, .. } => *completion_tokens,
        }
    }

    pub fn finish_reason(&self) -> &str {
        match self {
            LlmResponse::Message { finish_reason, .. } => finish_reason,
            LlmResponse::ToolCalls { finish_reason, .. } => finish_reason,
        }
    }
}

/// Unified LLM client trait.
///
/// Implementors: OpenAiClient (v0.1), AnthropicClient (v0.2), OllamaClient (v0.2).
///
/// Note: on_token uses Box<dyn Fn> (not impl Fn) to keep the trait dyn-compatible.
#[async_trait]
pub trait LlmClient: Send + Sync {
    /// Stream a chat completion. Calls `on_token` for each streamed token.
    /// Returns the full response once streaming is complete.
    async fn chat_stream(
        &self,
        messages: &[LlmMessage],
        tools: Option<&[serde_json::Value]>,
        on_token: Box<dyn Fn(String) + Send + 'static>,
    ) -> Result<LlmResponse>;

    /// Model identifier (e.g. "gpt-4o").
    fn model(&self) -> &str;
}

/// A message in the LLM API format (OpenAI-compatible).
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct LlmMessage {
    pub role: String,
    pub content: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_calls: Option<Vec<serde_json::Value>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

impl LlmMessage {
    pub fn system(content: impl Into<String>) -> Self {
        LlmMessage {
            role: "system".into(),
            content: serde_json::Value::String(content.into()),
            tool_calls: None,
            tool_call_id: None,
            name: None,
        }
    }

    #[allow(dead_code)]
    pub fn user(content: impl Into<String>) -> Self {
        LlmMessage {
            role: "user".into(),
            content: serde_json::Value::String(content.into()),
            tool_calls: None,
            tool_call_id: None,
            name: None,
        }
    }

    #[allow(dead_code)]
    pub fn assistant(content: impl Into<String>) -> Self {
        LlmMessage {
            role: "assistant".into(),
            content: serde_json::Value::String(content.into()),
            tool_calls: None,
            tool_call_id: None,
            name: None,
        }
    }

    #[allow(dead_code)]
    pub fn tool_result(tool_call_id: impl Into<String>, content: impl Into<String>) -> Self {
        LlmMessage {
            role: "tool".into(),
            content: serde_json::Value::String(content.into()),
            tool_calls: None,
            tool_call_id: Some(tool_call_id.into()),
            name: None,
        }
    }

    /// Convert from our IPC Message type to LLM API format.
    pub fn from_ipc(msg: &Message) -> Self {
        use crate::types::ipc::MessageRole;
        let role = match msg.role {
            MessageRole::User => "user",
            MessageRole::Assistant => "assistant",
            MessageRole::Tool => "tool",
            MessageRole::System => "system",
        };

        let tool_calls = msg.tool_calls.as_ref().map(|tc| {
            tc.iter()
                .map(|c| {
                    serde_json::json!({
                        "id": c.id,
                        "type": "function",
                        "function": {
                            "name": c.name,
                            "arguments": c.arguments.to_string()
                        }
                    })
                })
                .collect::<Vec<_>>()
        });

        // When content is None or empty and tool_calls are present, providers
        // like Claude require content to be null rather than an empty string.
        let content = match (&msg.content, &tool_calls) {
            (None, _) => serde_json::Value::Null,
            (Some(c), Some(_)) if c.is_empty() => serde_json::Value::Null,
            (Some(c), _) => serde_json::Value::String(c.clone()),
        };

        LlmMessage {
            role: role.into(),
            content,
            tool_calls,
            tool_call_id: msg.tool_call_id.clone(),
            name: None,
        }
    }
}
