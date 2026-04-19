//! Clarify tool: agent asks the user a question to resolve ambiguity.
//!
//! Reuses the same oneshot channel pattern as ApprovalGate:
//! 1. Tool emits a ClarifyRequest event to the frontend
//! 2. Frontend shows the question (optionally with multiple-choice buttons)
//! 3. User responds via `chat_clarify_respond` IPC command
//! 4. Tool receives the response string and returns it

use crate::error::{IgentError, Result};
use crate::tools::registry::{Tool, ToolContext};
use crate::types::ipc::AgentEventPayload;
use async_trait::async_trait;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{mpsc, oneshot, Mutex};

const CLARIFY_TIMEOUT_SECS: u64 = 120;
const MAX_CHOICES: usize = 4;

/// Gate that manages pending clarify requests.
/// Stored as Tauri managed state so `chat_clarify_respond` can resolve the channel.
pub struct ClarifyGate {
    pending: Arc<Mutex<HashMap<String, oneshot::Sender<String>>>>,
}

impl ClarifyGate {
    pub fn new() -> Self {
        ClarifyGate {
            pending: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Register a pending clarify request and return a receiver.
    pub async fn request(&self, request_id: &str) -> oneshot::Receiver<String> {
        let (tx, rx) = oneshot::channel();
        self.pending
            .lock()
            .await
            .insert(request_id.to_string(), tx);
        rx
    }

    /// Resolve a pending clarify request with the user's response.
    pub async fn resolve(&self, request_id: &str, response: String) -> Result<()> {
        let tx = self
            .pending
            .lock()
            .await
            .remove(request_id)
            .ok_or_else(|| {
                IgentError::Other(format!("No pending clarify request for id: {request_id}"))
            })?;

        let _ = tx.send(response);
        Ok(())
    }
}

impl Default for ClarifyGate {
    fn default() -> Self {
        Self::new()
    }
}

/// Wait for user clarification response with a timeout.
/// On timeout or channel drop, the pending entry is removed from the gate
/// to avoid leaking the oneshot::Sender.
async fn wait_for_response(
    rx: oneshot::Receiver<String>,
    timeout_secs: u64,
    gate: &ClarifyGate,
    request_id: &str,
) -> Result<String> {
    match tokio::time::timeout(std::time::Duration::from_secs(timeout_secs), rx).await {
        Ok(Ok(response)) => Ok(response),
        Ok(Err(_)) => {
            gate.pending.lock().await.remove(request_id);
            Err(IgentError::Other(
                "Clarify channel dropped (agent cancelled)".into(),
            ))
        }
        Err(_) => {
            gate.pending.lock().await.remove(request_id);
            tracing::warn!(timeout_secs, "Clarify request timed out");
            Err(IgentError::ToolExecution {
                name: "clarify".into(),
                message: format!("User did not respond within {timeout_secs}s"),
            })
        }
    }
}

pub struct ClarifyTool {
    gate: Arc<ClarifyGate>,
    event_tx: mpsc::Sender<AgentEventPayload>,
}

impl ClarifyTool {
    pub fn new(gate: Arc<ClarifyGate>, event_tx: mpsc::Sender<AgentEventPayload>) -> Self {
        Self { gate, event_tx }
    }
}

#[async_trait]
impl Tool for ClarifyTool {
    fn name(&self) -> &str {
        "clarify"
    }

    fn description(&self) -> &str {
        "Ask the user a clarifying question when instructions are ambiguous or more information is needed. \
         Optionally provide up to 4 multiple-choice options. \
         The user can pick a choice or type a free-form response. \
         Use this instead of guessing when the task is unclear."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "question": {
                    "type": "string",
                    "description": "The question to ask the user"
                },
                "choices": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "Optional list of choices (max 4). User can also type a custom answer.",
                    "maxItems": MAX_CHOICES
                }
            },
            "required": ["question"]
        })
    }

    async fn execute(&self, args: serde_json::Value, _ctx: &ToolContext) -> Result<String> {
        let raw_question = args["question"]
            .as_str()
            .ok_or_else(|| tool_err("Missing required parameter: question"))?;

        let question = raw_question.trim();
        if question.is_empty() {
            return Err(tool_err("question cannot be empty"));
        }

        let choices: Option<Vec<String>> = args["choices"]
            .as_array()
            .map(|arr| {
                arr.iter()
                    .take(MAX_CHOICES)
                    .filter_map(|v| v.as_str().map(String::from))
                    .filter(|s| !s.is_empty())
                    .collect()
            })
            .filter(|v: &Vec<String>| !v.is_empty());

        let request_id = uuid::Uuid::new_v4().to_string();

        if let Err(e) = self.event_tx.send(AgentEventPayload::ClarifyRequest {
            id: request_id.clone(),
            question: question.to_string(),
            choices: choices.clone(),
        }).await {
            return Err(tool_err(&format!("Failed to send clarify event to frontend: {e}")));
        }

        let rx = self.gate.request(&request_id).await;
        let user_response =
            wait_for_response(rx, CLARIFY_TIMEOUT_SECS, &self.gate, &request_id).await?;

        let result = serde_json::json!({
            "question": question,
            "choices_offered": choices,
            "user_response": user_response,
        });

        Ok(serde_json::to_string_pretty(&result).unwrap_or_default())
    }
}

fn tool_err(msg: &str) -> IgentError {
    IgentError::ToolExecution {
        name: "clarify".into(),
        message: msg.into(),
    }
}
