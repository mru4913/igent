//! OpenAI-compatible LLM client with streaming SSE.
//!
//! Supports both BYOK (direct) and Proxy (api.igent.ai/v1) modes.
//!
//! Features:
//! - Stale-stream detection (configurable timeout)
//! - Layered error recovery: 429 → RateLimit, 413 → ContextTooLong, 401 → AuthExpired
//! - Always prefer streaming

use super::{LlmClient, LlmMessage, LlmResponse};
use crate::error::{IgentError, Result};
use crate::types::ipc::ToolCall;
use async_trait::async_trait;
use futures_util::StreamExt;
use reqwest::Client;
use std::time::Duration;

const DEFAULT_BASE_URL: &str = "https://api.openai.com/v1";
const DEFAULT_STREAM_STALL_TIMEOUT: Duration = Duration::from_secs(90);
/// Overall request timeout.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(300);

pub struct OpenAiClient {
    http: Client,
    base_url: String,
    api_key: String,
    model: String,
    max_tokens: u32,
    temperature: f64,
    stream_stall_timeout: Duration,
}

impl OpenAiClient {
    pub fn new(
        api_key: impl Into<String>,
        model: impl Into<String>,
        base_url: Option<String>,
        max_tokens: u32,
        temperature: f64,
        stream_stall_timeout: Option<Duration>,
    ) -> Self {
        let http = Client::builder()
            .timeout(REQUEST_TIMEOUT)
            .build()
            .expect("Failed to build HTTP client");

        OpenAiClient {
            http,
            base_url: base_url.unwrap_or_else(|| DEFAULT_BASE_URL.into()),
            api_key: api_key.into(),
            model: model.into(),
            max_tokens,
            temperature,
            stream_stall_timeout: stream_stall_timeout.unwrap_or(DEFAULT_STREAM_STALL_TIMEOUT),
        }
    }

    /// Build from LlmSettings + AgentSettings (handles Proxy vs BYOK mode).
    pub fn from_settings(
        settings: &crate::types::ipc::LlmSettings,
        agent: &crate::types::ipc::AgentSettings,
    ) -> Self {
        use crate::types::ipc::LlmMode;
        let (base_url, api_key) = match settings.mode {
            LlmMode::Proxy => (
                Some("https://api.igent.ai/v1".into()),
                settings.api_key.clone().unwrap_or_default(),
            ),
            LlmMode::Byok => (
                settings.base_url.clone(),
                settings.api_key.clone().unwrap_or_default(),
            ),
        };

        OpenAiClient::new(
            api_key,
            settings.model.clone(),
            base_url,
            settings.max_tokens,
            settings.temperature,
            Some(Duration::from_secs(agent.stream_stall_timeout_secs)),
        )
    }
}

#[async_trait]
impl LlmClient for OpenAiClient {
    async fn chat_stream(
        &self,
        messages: &[LlmMessage],
        tools: Option<&[serde_json::Value]>,
        on_token: Box<dyn Fn(String) + Send + 'static>,
    ) -> Result<LlmResponse> {
        let mut body = serde_json::json!({
            "model": self.model,
            "messages": messages,
            "max_tokens": self.max_tokens,
            "temperature": self.temperature,
            "stream": true,
            "stream_options": { "include_usage": true }
        });

        if let Some(tools) = tools {
            if !tools.is_empty() {
                body["tools"] = serde_json::json!(tools);
                body["tool_choice"] = serde_json::json!("auto");
            }
        }

        let url = format!("{}/chat/completions", self.base_url);

        tracing::debug!(
            model = self.model,
            message_count = messages.len(),
            "Starting LLM stream"
        );

        let response = self
            .http
            .post(&url)
            .bearer_auth(&self.api_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| IgentError::LlmApi {
                status: 0,
                message: e.to_string(),
            })?;

        // Layered error recovery: 429/413/401
        let status = response.status();
        if !status.is_success() {
            let body_text = response.text().await.unwrap_or_default();
            return Err(match status.as_u16() {
                429 => IgentError::RateLimit {
                    message: body_text,
                },
                413 => IgentError::ContextTooLong {
                    message: body_text,
                },
                401 | 403 => IgentError::AuthExpired {
                    message: body_text,
                },
                code => IgentError::LlmApi {
                    status: code,
                    message: body_text,
                },
            });
        }

        // Parse SSE stream.
        // TCP chunks do NOT align with SSE line boundaries, so we accumulate
        // bytes into `line_buffer` and only process complete lines (split by '\n').
        let mut stream = response.bytes_stream();
        let mut content_buf = String::new();
        let mut tool_calls_buf: Vec<PartialToolCall> = Vec::new();
        let mut prompt_tokens: i64 = 0;
        let mut completion_tokens: i64 = 0;
        let mut finish_reason = String::new();
        let mut done = false;
        let mut line_buffer = String::new();

        while !done {
            let chunk_result = tokio::time::timeout(self.stream_stall_timeout, stream.next()).await;

            match chunk_result {
                Err(_) => {
                    return Err(IgentError::StreamStalled {
                        seconds: self.stream_stall_timeout.as_secs(),
                    });
                }
                Ok(None) => break,
                Ok(Some(Err(e))) => {
                    return Err(IgentError::StreamError(e.to_string()));
                }
                Ok(Some(Ok(chunk))) => {
                    line_buffer.push_str(&String::from_utf8_lossy(&chunk));

                    // Process only complete lines; keep the trailing incomplete
                    // fragment in line_buffer for the next chunk.
                    while let Some(newline_pos) = line_buffer.find('\n') {
                        let line: String = line_buffer.drain(..=newline_pos).collect();
                        let line = line.trim();
                        if line.is_empty() {
                            continue;
                        }

                        if let Some(data) = line.strip_prefix("data: ") {
                            if data.trim() == "[DONE]" {
                                done = true;
                                break;
                            }
                            if let Ok(event) = serde_json::from_str::<serde_json::Value>(data) {
                                process_sse_event(
                                    &event,
                                    &mut content_buf,
                                    &mut tool_calls_buf,
                                    &mut prompt_tokens,
                                    &mut completion_tokens,
                                    &mut finish_reason,
                                    &on_token,
                                );
                            }
                        }
                    }
                }
            }
        }

        if finish_reason.is_empty() {
            finish_reason = "stop".into();
        }

        // Build final response
        if !tool_calls_buf.is_empty() {
            let calls = tool_calls_buf
                .into_iter()
                .filter_map(|tc| {
                    let args: serde_json::Value =
                        serde_json::from_str(&tc.arguments).unwrap_or(serde_json::json!({}));
                    Some(ToolCall {
                        id: tc.id?,
                        name: tc.name?,
                        arguments: args,
                    })
                })
                .collect();

            tracing::debug!(
                prompt_tokens,
                completion_tokens,
                finish_reason,
                "LLM stream complete (tool calls)"
            );

            Ok(LlmResponse::ToolCalls {
                calls,
                finish_reason,
                prompt_tokens,
                completion_tokens,
            })
        } else {
            tracing::debug!(
                prompt_tokens,
                completion_tokens,
                finish_reason,
                content_len = content_buf.len(),
                "LLM stream complete (message)"
            );

            Ok(LlmResponse::Message {
                content: content_buf,
                finish_reason,
                prompt_tokens,
                completion_tokens,
            })
        }
    }

    fn model(&self) -> &str {
        &self.model
    }
}

/// Process a single SSE event chunk from the OpenAI stream.
fn process_sse_event(
    event: &serde_json::Value,
    content_buf: &mut String,
    tool_calls_buf: &mut Vec<PartialToolCall>,
    prompt_tokens: &mut i64,
    completion_tokens: &mut i64,
    finish_reason: &mut String,
    on_token: &impl Fn(String),
) {
    // Extract usage if present (stream_options.include_usage)
    if let Some(usage) = event.get("usage") {
        *prompt_tokens = usage
            .get("prompt_tokens")
            .and_then(|v| v.as_i64())
            .unwrap_or(0);
        *completion_tokens = usage
            .get("completion_tokens")
            .and_then(|v| v.as_i64())
            .unwrap_or(0);
    }

    let Some(choices) = event.get("choices").and_then(|c| c.as_array()) else {
        return;
    };
    let Some(choice) = choices.first() else {
        return;
    };

    // Capture finish_reason from the final chunk (e.g. "stop", "tool_calls", "length")
    if let Some(fr) = choice.get("finish_reason").and_then(|v| v.as_str()) {
        *finish_reason = fr.to_string();
    }

    let Some(delta) = choice.get("delta") else {
        return;
    };

    // Content token
    if let Some(content) = delta.get("content").and_then(|c| c.as_str()) {
        if !content.is_empty() {
            content_buf.push_str(content);
            on_token(content.to_string());
        }
    }

    // Tool call deltas
    if let Some(tcs) = delta.get("tool_calls").and_then(|t| t.as_array()) {
        for tc in tcs {
            let index = tc.get("index").and_then(|i| i.as_u64()).unwrap_or(0) as usize;

            // Grow buffer as needed
            while tool_calls_buf.len() <= index {
                tool_calls_buf.push(PartialToolCall::default());
            }

            let partial = &mut tool_calls_buf[index];

            if let Some(id) = tc.get("id").and_then(|v| v.as_str()) {
                partial.id = Some(id.to_string());
            }
            if let Some(func) = tc.get("function") {
                if let Some(name) = func.get("name").and_then(|v| v.as_str()) {
                    partial.name = Some(name.to_string());
                }
                if let Some(args) = func.get("arguments").and_then(|v| v.as_str()) {
                    partial.arguments.push_str(args);
                }
            }
        }
    }
}

#[derive(Default)]
struct PartialToolCall {
    id: Option<String>,
    name: Option<String>,
    arguments: String,
}
