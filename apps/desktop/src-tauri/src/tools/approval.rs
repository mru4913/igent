//! Human-in-the-loop approval gate for dangerous tool executions.
//!
//! When a tool has `requires_approval() == true`, the agent loop emits an
//! `ApprovalRequest` event to the frontend and blocks until the user responds
//! via the `chat_approve` IPC command.

use crate::error::{IgentError, Result};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{oneshot, Mutex};

/// Manages pending approval requests. One instance per agent run, stored as
/// Tauri managed state so `chat_approve` can resolve the channel.
pub struct ApprovalGate {
    pending: Arc<Mutex<HashMap<String, oneshot::Sender<bool>>>>,
}

impl ApprovalGate {
    pub fn new() -> Self {
        ApprovalGate {
            pending: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    /// Register a pending approval and return a receiver that resolves when
    /// the user approves or denies.
    pub async fn request(&self, call_id: &str) -> oneshot::Receiver<bool> {
        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(call_id.to_string(), tx);
        rx
    }

    /// Resolve a pending approval request. Called from `chat_approve` IPC.
    pub async fn resolve(&self, call_id: &str, approved: bool) -> Result<()> {
        let tx = self
            .pending
            .lock()
            .await
            .remove(call_id)
            .ok_or_else(|| IgentError::Other(format!("No pending approval for call_id: {call_id}")))?;

        let _ = tx.send(approved);
        Ok(())
    }
}

impl Default for ApprovalGate {
    fn default() -> Self {
        Self::new()
    }
}

/// Wait for user approval with a timeout. Returns `true` if approved.
pub async fn wait_for_approval(
    rx: oneshot::Receiver<bool>,
    timeout_secs: u64,
) -> Result<bool> {
    match tokio::time::timeout(
        std::time::Duration::from_secs(timeout_secs),
        rx,
    )
    .await
    {
        Ok(Ok(approved)) => Ok(approved),
        Ok(Err(_)) => {
            // Channel dropped (agent cancelled)
            Ok(false)
        }
        Err(_) => {
            // Timeout — treat as denied
            tracing::warn!(timeout_secs, "Approval timed out, treating as denied");
            Ok(false)
        }
    }
}
