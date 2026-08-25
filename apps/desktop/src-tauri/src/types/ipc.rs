//! IPC-facing types: shapes that cross the Tauri invoke boundary.
//!
//! These must stay in sync with the TypeScript types in:
//!   apps/desktop/src/types/chat.ts

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

// ─── Message ────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub session_id: String,
    pub role: MessageRole,
    /// Content can be None for pure tool-call assistant messages.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_calls: Option<Vec<ToolCall>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_call_id: Option<String>,
    /// For role=tool messages, the name of the tool that produced this result.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_name: Option<String>,
    pub created_at: DateTime<Utc>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    /// LLM finish reason: "stop", "tool_calls", "length", etc.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finish_reason: Option<String>,
    pub prompt_tokens: i64,
    pub completion_tokens: i64,
}

impl Message {
    /// Returns content as &str, defaulting to "" if None.
    pub fn content_str(&self) -> &str {
        self.content.as_deref().unwrap_or("")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MessageRole {
    User,
    Assistant,
    Tool,
    System,
}

impl std::fmt::Display for MessageRole {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            MessageRole::User => write!(f, "user"),
            MessageRole::Assistant => write!(f, "assistant"),
            MessageRole::Tool => write!(f, "tool"),
            MessageRole::System => write!(f, "system"),
        }
    }
}

// ─── Tool Call ──────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub arguments: serde_json::Value,
}

// ─── Session ────────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: String,
    /// Deterministic key, e.g. "igent:desktop"
    pub key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ended_at: Option<DateTime<Utc>>,
    #[serde(default)]
    pub message_count: i64,
    #[serde(default)]
    pub input_tokens: i64,
    #[serde(default)]
    pub output_tokens: i64,
}

// ─── Agent Events (IPC push to frontend) ────────────────────────────────────

/// Events emitted by the Agent Runtime, forwarded to the frontend via Tauri emit.
///
/// Mirrors AgentEvent enum but serialized for the JS side.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AgentEventPayload {
    /// Streaming token from LLM
    Token { content: String },
    /// Agent internal thought (for debug/display)
    Thought { content: String },
    /// Tool being called
    ToolCall {
        id: String,
        name: String,
        args: serde_json::Value,
    },
    /// Tool result returned
    ToolResult { id: String, result: String },
    /// Dangerous tool requires user approval
    ApprovalRequest { tool_call: ToolCall },
    /// Agent asks user a clarifying question
    ClarifyRequest {
        id: String,
        question: String,
        choices: Option<Vec<String>>,
    },
    /// VRM emotion change
    Emotion { name: String, intensity: f64 },
    /// Agent status change
    StatusChange { status: AgentStatus },
    /// Final response (streaming complete)
    Response { content: String, message_id: String },
    /// Error occurred
    Error { message: String, user_message: String },
    /// Session title updated (auto-generated after first exchange)
    SessionTitleChanged { session_id: String, title: String },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentStatus {
    Idle,
    Listening,
    Thinking,
    Speaking,
}

// ─── Chat IPC request/response ───────────────────────────────────────────────

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSendRequest {
    pub content: String,
    /// If provided, send to a specific session instead of the default active one.
    #[serde(default)]
    pub session_id: Option<String>,
    /// Working directory for tool execution (shell cwd, relative path base).
    #[serde(default)]
    pub working_directory: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSendResponse {
    /// The DB session ID for the current conversation.
    pub session_id: String,
}

// ─── Settings ────────────────────────────────────────────────────────────────

/// Root configuration, loaded from `~/.igent/settings.json`.
/// Single source of truth — all sections use serde defaults for missing keys.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct IgentConfig {
    #[serde(default)]
    pub general: GeneralSettings,
    #[serde(default)]
    pub llm: LlmSettings,
    #[serde(default)]
    pub agent: AgentSettings,
    #[serde(default)]
    pub mcp: McpSettings,
    #[serde(default)]
    pub avatar: AvatarSettings,
}

/// Avatar / VRM sub-configuration (`settings.json → avatar`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AvatarSettings {
    /// ID of the active model in the avatars directory (`None` ⇒ builtin).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub active_model_id: Option<String>,
    #[serde(default = "default_pet_auto_open")]
    pub pet_auto_open: bool,
    #[serde(default = "default_tracking_mode")]
    pub tracking_mode: String,
    #[serde(default = "default_chibi_preset")]
    pub chibi_preset: String,
    #[serde(default = "default_interaction_mode")]
    pub interaction_mode: bool,
    #[serde(default = "default_dance_safety_zone")]
    pub dance_safety_zone: bool,
    #[serde(default = "default_input_lock_policy")]
    pub input_lock_policy: String,
}

impl Default for AvatarSettings {
    fn default() -> Self {
        AvatarSettings {
            active_model_id: None,
            pet_auto_open: default_pet_auto_open(),
            tracking_mode: default_tracking_mode(),
            chibi_preset: default_chibi_preset(),
            interaction_mode: default_interaction_mode(),
            dance_safety_zone: default_dance_safety_zone(),
            input_lock_policy: default_input_lock_policy(),
        }
    }
}

fn default_pet_auto_open() -> bool {
    false
}

fn default_tracking_mode() -> String {
    "mouse".into()
}

fn default_chibi_preset() -> String {
    "normal".into()
}

fn default_interaction_mode() -> bool {
    false
}

fn default_dance_safety_zone() -> bool {
    true
}

fn default_input_lock_policy() -> String {
    "auto".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneralSettings {
    #[serde(default = "default_working_directory")]
    pub working_directory: String,
}

impl Default for GeneralSettings {
    fn default() -> Self {
        GeneralSettings {
            working_directory: default_working_directory(),
        }
    }
}

fn default_working_directory() -> String {
    dirs::home_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Agent runtime behaviour (`settings.json → agent`).
/// Code-level constants act as hard ceilings that override user values.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSettings {
    #[serde(default = "default_max_iterations")]
    pub max_iterations: u32,
    #[serde(default = "default_stream_stall_timeout_secs")]
    pub stream_stall_timeout_secs: u64,
    /// How many recent messages to load from DB as conversation context.
    #[serde(default = "default_context_window_messages")]
    pub context_window_messages: usize,
}

impl Default for AgentSettings {
    fn default() -> Self {
        AgentSettings {
            max_iterations: default_max_iterations(),
            stream_stall_timeout_secs: default_stream_stall_timeout_secs(),
            context_window_messages: default_context_window_messages(),
        }
    }
}

fn default_max_iterations() -> u32 {
    199
}

fn default_context_window_messages() -> usize {
    50
}

fn default_stream_stall_timeout_secs() -> u64 {
    300
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LlmSettings {
    #[serde(default)]
    pub mode: LlmMode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub api_key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub base_url: Option<String>,
    #[serde(default = "default_model")]
    pub model: String,
    #[serde(default = "default_max_tokens")]
    pub max_tokens: u32,
    #[serde(default = "default_temperature")]
    pub temperature: f64,
}

fn default_model() -> String {
    "gpt-4o".into()
}

fn default_max_tokens() -> u32 {
    4096
}

fn default_temperature() -> f64 {
    0.7
}

#[derive(Debug, Clone, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LlmMode {
    #[default]
    Byok,
    Proxy,
}

// ─── MCP Settings ────────────────────────────────────────────────────────────

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct McpSettings {
    #[serde(default)]
    pub servers: std::collections::HashMap<String, McpServerConfig>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub args: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub env: Option<std::collections::HashMap<String, String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub headers: Option<std::collections::HashMap<String, String>>,
    #[serde(default = "default_enabled")]
    pub enabled: bool,
}

fn default_enabled() -> bool {
    true
}
