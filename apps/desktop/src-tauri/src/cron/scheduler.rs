//! Cron scheduler: background tick loop that checks for due jobs
//! and executes them as independent agent sessions.

use crate::cron::jobs::{CronJob, JobStore};
use serde::Serialize;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;

const TICK_INTERVAL_SECS: u64 = 15;
const JOB_EXECUTION_TIMEOUT_SECS: u64 = 600;
const OUTPUT_MAX_CHARS: usize = 4000;

/// Event name emitted when a cron job completes (success or failure).
/// Frontend listens on this to refresh the tasks view.
pub const CRON_JOB_UPDATED_EVENT: &str = "cron://job-updated";

/// Payload for `cron://job-updated` events.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobUpdatedPayload {
    pub job_id: String,
    pub status: String,
    pub manual: bool,
}

pub struct CronScheduler {
    job_store: Arc<JobStore>,
    cancel: CancellationToken,
    wake: Arc<Notify>,
}

impl CronScheduler {
    pub fn new(job_store: Arc<JobStore>) -> Self {
        Self {
            job_store,
            cancel: CancellationToken::new(),
            wake: Arc::new(Notify::new()),
        }
    }

    /// Return a handle that can be used to wake the scheduler early
    /// (e.g. after an immediate `trigger_job` call).
    pub fn waker(&self) -> Arc<Notify> {
        self.wake.clone()
    }

    /// Start the background scheduler loop.
    pub fn start(&self, app_handle: Option<AppHandle>) -> CancellationToken {
        let store = self.job_store.clone();
        let handle = app_handle;
        let cancel = self.cancel.clone();
        let wake = self.wake.clone();

        // Use Tauri's async runtime so this works even when `start` is called
        // from `setup(|app| ...)`, which does not run inside a Tokio reactor.
        tauri::async_runtime::spawn(async move {
            tracing::info!("Cron scheduler started (interval: {}s)", TICK_INTERVAL_SECS);
            loop {
                tokio::select! {
                    biased;
                    _ = cancel.cancelled() => {
                        tracing::info!("Cron scheduler stopped");
                        break;
                    }
                    _ = wake.notified() => {
                        tick(store.clone(), handle.clone()).await;
                    }
                    _ = tokio::time::sleep(std::time::Duration::from_secs(TICK_INTERVAL_SECS)) => {
                        tick(store.clone(), handle.clone()).await;
                    }
                }
            }
        });

        self.cancel.clone()
    }

    #[allow(dead_code)]
    pub fn stop(&self) {
        self.cancel.cancel();
    }
}

async fn tick(store: Arc<JobStore>, app_handle: Option<AppHandle>) {
    let due = store.get_due_jobs();
    if due.is_empty() {
        return;
    }

    tracing::info!(count = due.len(), "Cron: {} due jobs found", due.len());

    for job in due {
        // Atomically claim this job. If another tick already marked it running,
        // skip so long-running jobs aren't dispatched twice.
        if !store.mark_running(&job.id) {
            continue;
        }
        if let Err(e) = store.mark_job_running_state(&job.id) {
            tracing::warn!(job_id = job.id, error = %e, "Failed to persist running state");
        }

        let store_clone = store.clone();
        let handle_clone = app_handle.clone();

        tokio::spawn(async move {
            let (status, output) = run_and_collect(&job).await;
            let truncated = truncate_output(&output);
            if let Err(e) = store_clone.record_output(&job.id, truncated.clone()) {
                tracing::warn!(job_id = job.id, error = %e, "Failed to persist output");
            }
            if let Err(e) = store_clone.mark_job_completed(&job.id, status) {
                tracing::warn!(job_id = job.id, error = %e, "Failed to record job result");
            }
            store_clone.unmark_running(&job.id);
            emit_updated(&handle_clone, &job.id, status, false);
            tracing::info!(job_id = job.id, status = status, "Cron job finished");
        });
    }
}

/// Execute a job once immediately (manual "run now"). Does not advance
/// the schedule. Records last_output and last_status.
///
/// This is called from the `cron_run_now` IPC command.
pub async fn run_once_manual(
    store: Arc<JobStore>,
    app_handle: Option<AppHandle>,
    job: CronJob,
) -> Result<String, String> {
    if !store.mark_running(&job.id) {
        return Err("Job is already running".into());
    }

    let (status, output) = run_and_collect(&job).await;
    let truncated = truncate_output(&output);

    if let Err(e) = store.mark_job_manual_run(&job.id, status, Some(truncated.clone())) {
        tracing::warn!(job_id = job.id, error = %e, "Failed to record manual run");
    }
    store.unmark_running(&job.id);
    emit_updated(&app_handle, &job.id, status, true);

    if status == "success" {
        Ok(truncated)
    } else {
        Err(truncated)
    }
}

async fn run_and_collect(job: &CronJob) -> (&'static str, String) {
    tracing::info!(job_id = job.id, "Executing cron job");
    let result = match tokio::time::timeout(
        std::time::Duration::from_secs(JOB_EXECUTION_TIMEOUT_SECS),
        execute_job_prompt(&job.prompt),
    )
    .await
    {
        Ok(r) => r,
        Err(_) => Err(format!(
            "Job execution timed out after {JOB_EXECUTION_TIMEOUT_SECS}s"
        )),
    };
    match result {
        Ok(text) => ("success", text),
        Err(e) => {
            tracing::warn!(job_id = job.id, error = %e, "Cron job failed");
            ("failed", e)
        }
    }
}

fn truncate_output(text: &str) -> String {
    if text.chars().count() <= OUTPUT_MAX_CHARS {
        return text.to_string();
    }
    let mut out: String = text.chars().take(OUTPUT_MAX_CHARS).collect();
    out.push_str("\n…(truncated)");
    out
}

fn emit_updated(handle: &Option<AppHandle>, job_id: &str, status: &str, manual: bool) {
    if let Some(h) = handle {
        let payload = JobUpdatedPayload {
            job_id: job_id.to_string(),
            status: status.to_string(),
            manual,
        };
        if let Err(e) = h.emit(CRON_JOB_UPDATED_EVENT, payload) {
            tracing::debug!(error = %e, "Failed to emit cron job-updated event");
        }
    }
}

/// Execute a job prompt as an independent agent session.
/// For now, this creates a standalone LLM call. In a later phase this can
/// be upgraded to a full agent::run with tools.
pub async fn execute_job_prompt(prompt: &str) -> Result<String, String> {
    let config_path = crate::bootstrap::paths::igent_settings_path()
        .map_err(|e| format!("Settings path: {e}"))?;

    if !config_path.exists() {
        return Err("No settings.json found".into());
    }

    let text = std::fs::read_to_string(&config_path)
        .map_err(|e| format!("Read settings: {e}"))?;
    let config: crate::types::ipc::IgentConfig = serde_json::from_str(&text)
        .map_err(|e| format!("Parse settings: {e}"))?;

    if config.llm.api_key.as_ref().map_or(true, |k| k.is_empty()) {
        return Err("No API key configured".into());
    }

    let client = crate::services::api::openai::OpenAiClient::from_settings(
        &config.llm,
        &config.agent,
    );

    use crate::services::api::LlmClient;
    let messages = vec![
        crate::services::api::LlmMessage::system(
            "You are Igent, executing a scheduled task. Be concise.",
        ),
        crate::services::api::LlmMessage::user(prompt),
    ];

    let noop_callback: Box<dyn Fn(String) + Send + 'static> = Box::new(|_| {});
    let response = client
        .chat_stream(&messages, None, noop_callback)
        .await
        .map_err(|e| format!("LLM call failed: {e}"))?;

    match response {
        crate::services::api::LlmResponse::Message { content, .. } => Ok(content),
        crate::services::api::LlmResponse::ToolCalls { .. } => {
            Ok("(cron job returned tool calls — not supported in lightweight mode)".into())
        }
    }
}
