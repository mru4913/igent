//! LLM-based context compression.
//!
//! When the conversation history approaches the context window limit,
//! the compressor summarises the middle section (preserving head/tail)
//! and replaces it with a compact summary message.
//!
//! Compression strategy:
//! - Prune old tool results first (no LLM needed)
//! - Protect head (system prompt + first exchange) and tail (recent context)
//! - Align boundaries to tool-call groups (never split assistant+tool pairs)
//! - Summary failure: insert explicit fallback placeholder
//! - Cooldown after summary failure to avoid wasting tokens

use crate::error::Result;
use crate::services::api::{LlmClient, LlmMessage};
use crate::tools::util::{char_boundary, char_boundary_back};
use crate::types::ipc::{Message, MessageRole};

const CHARS_PER_TOKEN: usize = 3;
const MIN_SUMMARY_TOKENS: usize = 200;
const MAX_COMPRESSION_ATTEMPTS: u32 = 3;
const SUMMARY_FAILURE_COOLDOWN_SECS: u64 = 600;

const COMPRESSION_PROMPT: &str = r#"You are a conversation summariser. Compress the following conversation history into a concise summary that preserves:
1. Key facts, decisions, and context
2. Any file paths, URLs, or identifiers mentioned
3. Tool call outcomes and their results
4. The user's goals and preferences

Output ONLY the summary, no preamble. Keep it under 500 words."#;

pub struct ContextCompressor {
    threshold_ratio: f64,
    context_window_messages: usize,
    compression_count: u32,
    compression_attempts: u32,
    last_prompt_tokens: i64,
    /// Cooldown: if summary LLM fails, don't retry until this instant.
    cooldown_until: Option<std::time::Instant>,
}

impl ContextCompressor {
    pub fn new(context_window_messages: usize) -> Self {
        ContextCompressor {
            threshold_ratio: 0.75,
            context_window_messages,
            compression_count: 0,
            compression_attempts: 0,
            last_prompt_tokens: 0,
            cooldown_until: None,
        }
    }

    pub fn should_compress(&self, message_count: usize) -> bool {
        if self.compression_attempts >= MAX_COMPRESSION_ATTEMPTS {
            return false;
        }
        if let Some(until) = self.cooldown_until {
            if std::time::Instant::now() < until {
                return false;
            }
        }
        let threshold = (self.context_window_messages as f64 * self.threshold_ratio) as usize;
        message_count > threshold && message_count > 8
    }

    pub fn update_from_usage(&mut self, prompt_tokens: i64, _completion_tokens: i64) {
        self.last_prompt_tokens = prompt_tokens;
    }

    /// Reset compression attempt counter (call after a successful LLM round).
    pub fn reset_attempts(&mut self) {
        self.compression_attempts = 0;
    }

    /// Compress the conversation by summarising the middle section.
    ///
    /// Preserves head messages (system prompt + first exchange) and a generous
    /// tail (recent context including full tool-call groups). Boundary alignment
    /// ensures we never split an assistant(tool_calls) from its tool(results).
    ///
    /// Returns the number of messages removed.
    pub async fn compress(
        &mut self,
        messages: &mut Vec<Message>,
        llm: &dyn LlmClient,
    ) -> Result<usize> {
        self.compression_attempts += 1;

        let total = messages.len();
        if total <= 8 {
            return Ok(0);
        }

        let head_count = 2usize.min(total);

        // Generous tail protection: 20 messages or 30% of total, whichever is larger
        let tail_count = 20usize.max(total * 30 / 100).min(total - head_count);

        let raw_middle_start = head_count;
        let raw_middle_end = total.saturating_sub(tail_count);

        if raw_middle_start >= raw_middle_end {
            return Ok(0);
        }

        // Align boundaries: don't split tool-call groups
        let middle_start = align_boundary_forward(messages, raw_middle_start);
        let middle_end = align_boundary_backward(messages, raw_middle_end);

        if middle_start >= middle_end || middle_end - middle_start < 2 {
            return Ok(0);
        }

        // Phase 1: Prune old tool results (no LLM needed)
        for msg in messages[middle_start..middle_end].iter_mut() {
            if msg.role == MessageRole::Tool {
                if let Some(ref content) = msg.content {
                    if content.len() > 200 {
                        msg.content = Some("[tool result pruned for compression]".into());
                    }
                }
            }
        }

        // Serialize middle section for summary
        let middle_text = messages[middle_start..middle_end]
            .iter()
            .map(|m| {
                let role = m.role.to_string();
                let content = m.content_str();
                let content = if content.len() > 6000 {
                    let head_end = char_boundary(content, 3000);
                    let tail_start = char_boundary_back(content, 1000);
                    format!("{}\n[...truncated...]\n{}", &content[..head_end], &content[tail_start..])
                } else {
                    content.to_string()
                };
                format!("[{role}]: {content}")
            })
            .collect::<Vec<_>>()
            .join("\n");

        let estimated_tokens = middle_text.len() / CHARS_PER_TOKEN;
        if estimated_tokens < MIN_SUMMARY_TOKENS {
            return Ok(0);
        }

        // Phase 2: Attempt LLM summary
        let summary_messages = vec![
            LlmMessage::system(COMPRESSION_PROMPT),
            LlmMessage::user(middle_text),
        ];

        let noop_token: Box<dyn Fn(String) + Send + 'static> = Box::new(|_| {});
        let summary_result = llm.chat_stream(&summary_messages, None, noop_token).await;

        let removed = middle_end - middle_start;

        let summary_content = match summary_result {
            Ok(crate::services::api::LlmResponse::Message { content, .. }) if !content.is_empty() => {
                self.cooldown_until = None;
                format!("[Conversation Summary]\n{content}")
            }
            Ok(_) => {
                // LLM returned empty or tool calls — use fallback
                tracing::warn!("Compression LLM returned empty/unexpected response, using fallback");
                self.cooldown_until = Some(
                    std::time::Instant::now()
                        + std::time::Duration::from_secs(SUMMARY_FAILURE_COOLDOWN_SECS),
                );
                format!(
                    "[Conversation Summary — automatic]\n{removed} messages from the middle of the conversation were removed to stay within context limits. The summary could not be generated. Key context may have been lost.",
                )
            }
            Err(e) => {
                tracing::warn!(error = %e, "Compression summary LLM call failed, using fallback");
                self.cooldown_until = Some(
                    std::time::Instant::now()
                        + std::time::Duration::from_secs(SUMMARY_FAILURE_COOLDOWN_SECS),
                );
                format!(
                    "[Conversation Summary — automatic]\n{removed} messages from the middle of the conversation were removed to stay within context limits. The summary could not be generated due to an error. Key context may have been lost.",
                )
            }
        };

        let summary_msg = Message {
            id: format!("compress-{}", self.compression_count),
            session_id: messages[0].session_id.clone(),
            role: MessageRole::System,
            content: Some(summary_content),
            tool_calls: None,
            tool_call_id: None,
            tool_name: None,
            created_at: chrono::Utc::now(),
            model: Some(llm.model().into()),
            finish_reason: None,
            prompt_tokens: 0,
            completion_tokens: 0,
        };

        messages.splice(middle_start..middle_end, std::iter::once(summary_msg));

        self.compression_count += 1;
        sanitize_tool_pairs(messages);

        tracing::info!(
            removed,
            compression_count = self.compression_count,
            "Context compressed"
        );

        Ok(removed)
    }
}

/// Scan forward from `pos` to find a safe cut point that doesn't split a
/// tool-call group. A "user" message is always safe; an "assistant" message
/// without tool_calls is safe; a "tool" message is never a safe start.
fn align_boundary_forward(messages: &[Message], pos: usize) -> usize {
    let mut i = pos;
    while i < messages.len().saturating_sub(2) {
        match messages[i].role {
            MessageRole::User | MessageRole::System => return i,
            MessageRole::Assistant if messages[i].tool_calls.as_ref().map_or(true, |tc| tc.is_empty()) => {
                return i;
            }
            _ => i += 1,
        }
    }
    pos
}

/// Scan backward from `pos` to find a safe cut point. The message at `pos`
/// should be the first message of the tail — we want to make sure it's not
/// an orphaned tool result.
fn align_boundary_backward(messages: &[Message], pos: usize) -> usize {
    let mut i = pos;
    while i > 2 {
        match messages[i].role {
            MessageRole::User | MessageRole::System => return i,
            MessageRole::Assistant if messages[i].tool_calls.as_ref().map_or(true, |tc| tc.is_empty()) => {
                return i;
            }
            _ => i -= 1,
        }
    }
    pos
}

/// Remove orphaned tool_call / tool_result messages.
/// A tool message is orphaned if no preceding assistant message references its tool_call_id.
fn sanitize_tool_pairs(messages: &mut Vec<Message>) {
    let assistant_call_ids: std::collections::HashSet<String> = messages
        .iter()
        .filter(|m| m.role == MessageRole::Assistant)
        .flat_map(|m| {
            m.tool_calls
                .iter()
                .flat_map(|tc| tc.iter().map(|c| c.id.clone()))
        })
        .collect();

    messages.retain(|m| {
        if m.role == MessageRole::Tool {
            match &m.tool_call_id {
                Some(id) => assistant_call_ids.contains(id),
                None => false,
            }
        } else {
            true
        }
    });
}
