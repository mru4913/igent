//! `delegate_task` tool: spawn isolated sub-agent sessions.
//!
//! Sub-agents run with restricted tools, fresh sessions, and no parent
//! conversation history. Supports single and batch (parallel) modes.

use crate::context::db::SqliteStore;
use crate::context::traits::MemoryStore;
use crate::core::agent;
use crate::error::{IgentError, Result};
use crate::services::api::LlmClient;
use crate::tools::registry::{Tool, ToolContext};
use crate::types::ipc::{AgentEventPayload, AgentSettings};
use async_trait::async_trait;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Arc;
use tokio::sync::mpsc;

const MAX_DEPTH: u32 = 2;
const MAX_CONCURRENT_CHILDREN: usize = 3;

/// Tools blocked from sub-agent use to prevent recursion and side effects.
const BLOCKED_TOOLS: &[&str] = &["delegate_task", "clarify", "cronjob"];

pub struct DelegateToolDeps {
    pub llm: Arc<dyn LlmClient>,
    pub session_store: Arc<SqliteStore>,
    pub memory_store: Arc<dyn MemoryStore>,
    pub agent_settings: AgentSettings,
    pub working_directory: String,
    pub depth: Arc<AtomicU32>,
}

pub struct DelegateTool {
    deps: Arc<DelegateToolDeps>,
}

impl DelegateTool {
    pub fn new(deps: Arc<DelegateToolDeps>) -> Self {
        Self { deps }
    }
}

#[async_trait]
impl Tool for DelegateTool {
    fn name(&self) -> &str {
        "delegate_task"
    }

    fn description(&self) -> &str {
        "Delegate a task to an independent sub-agent that runs in isolation. \
         The sub-agent gets its own conversation context and restricted tools. \
         Use for independent subtasks that don't need user interaction. \
         Can delegate a single task or multiple tasks in parallel (batch mode). \
         Returns the sub-agent's summary when complete."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "goal": {
                    "type": "string",
                    "description": "Clear description of what the sub-agent should accomplish"
                },
                "context": {
                    "type": "string",
                    "description": "Additional context or constraints for the sub-agent"
                },
                "tasks": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "goal": { "type": "string" },
                            "context": { "type": "string" }
                        },
                        "required": ["goal"]
                    },
                    "description": "For batch mode: array of tasks to run in parallel (max 3)"
                },
                "max_iterations": {
                    "type": "integer",
                    "description": "Max iterations for the sub-agent (default 10)",
                    "minimum": 1,
                    "maximum": 30
                }
            }
        })
    }

    async fn execute(&self, args: serde_json::Value, _ctx: &ToolContext) -> Result<String> {
        let current_depth = self.deps.depth.load(Ordering::Relaxed);
        if current_depth >= MAX_DEPTH {
            return Err(tool_err(&format!(
                "Max delegation depth ({MAX_DEPTH}) reached — cannot delegate further"
            )));
        }

        let max_iterations = args["max_iterations"].as_u64().unwrap_or(10).min(30) as u32;

        // Determine mode. `tasks` takes precedence only if it's a non-empty array.
        let (batch_tasks, batch_warnings) = match args["tasks"].as_array() {
            Some(arr) => {
                let mut warnings: Vec<String> = Vec::new();
                let original_len = arr.len();
                let truncated_len = original_len.min(MAX_CONCURRENT_CHILDREN);
                if original_len > MAX_CONCURRENT_CHILDREN {
                    warnings.push(format!(
                        "tasks truncated from {original_len} to {MAX_CONCURRENT_CHILDREN} (max concurrent)"
                    ));
                }
                let mut tasks: Vec<(String, String)> = Vec::new();
                for (idx, t) in arr.iter().take(truncated_len).enumerate() {
                    let goal = t["goal"].as_str().unwrap_or("").to_string();
                    let context = t["context"].as_str().unwrap_or("").to_string();
                    if goal.is_empty() {
                        warnings.push(format!("task[{idx}] dropped: empty goal"));
                    } else {
                        tasks.push((goal, context));
                    }
                }
                if tasks.is_empty() { (None, warnings) } else { (Some(tasks), warnings) }
            }
            None => (None, Vec::new()),
        };

        if let Some(tasks) = batch_tasks {
            // Increment depth for the duration of this call so nested delegates
            // (if ever allowed) observe the correct value.
            self.deps.depth.fetch_add(1, Ordering::Relaxed);
            let guard = DepthGuard { depth: self.deps.depth.clone() };

            let mut handles = Vec::new();
            for (i, (goal, context)) in tasks.into_iter().enumerate() {
                let deps = self.deps.clone();
                let handle = tokio::spawn(async move {
                    let start = std::time::Instant::now();
                    let result = run_child_agent(&deps, &goal, &context, max_iterations).await;
                    let duration = start.elapsed().as_secs_f64();
                    let (status, summary) = match result {
                        Ok(s) => ("success", s),
                        Err(e) => ("failed", e.to_string()),
                    };
                    serde_json::json!({
                        "task_index": i,
                        "goal": goal,
                        "status": status,
                        "summary": summary,
                        "duration_seconds": duration,
                    })
                });
                handles.push(handle);
            }

            let mut results = Vec::new();
            for handle in handles {
                match handle.await {
                    Ok(v) => results.push(v),
                    Err(e) => results.push(
                        serde_json::json!({"status": "panic", "error": e.to_string()}),
                    ),
                }
            }
            drop(guard);

            let output = serde_json::json!({
                "results": results,
                "warnings": batch_warnings,
            });
            return Ok(serde_json::to_string(&output).unwrap_or_default());
        }

        // Single mode (also the fallback when `tasks` was empty / missing)
        let goal = args["goal"]
            .as_str()
            .ok_or_else(|| tool_err("'goal' is required (or provide 'tasks' for batch mode)"))?;
        let context = args["context"].as_str().unwrap_or("");

        self.deps.depth.fetch_add(1, Ordering::Relaxed);
        let _guard = DepthGuard { depth: self.deps.depth.clone() };

        let start = std::time::Instant::now();
        let result = run_child_agent(&self.deps, goal, context, max_iterations).await;
        let duration = start.elapsed().as_secs_f64();

        let (status, summary) = match result {
            Ok(s) => ("success", s),
            Err(e) => ("failed", e.to_string()),
        };

        let output = serde_json::json!({
            "status": status,
            "summary": summary,
            "duration_seconds": duration,
        });
        Ok(serde_json::to_string(&output).unwrap_or_default())
    }
}

/// RAII guard that decrements the depth counter on drop. Ensures we never
/// leak depth slots on panic or early return.
struct DepthGuard {
    depth: Arc<AtomicU32>,
}
impl Drop for DepthGuard {
    fn drop(&mut self) {
        self.depth.fetch_sub(1, Ordering::Relaxed);
    }
}

async fn run_child_agent(
    deps: &DelegateToolDeps,
    goal: &str,
    context: &str,
    max_iterations: u32,
) -> Result<String> {
    // Create child session with unique key
    let child_session_key = format!(
        "igent:delegate:{}",
        &uuid::Uuid::new_v4().simple().to_string()[..8]
    );

    // Build child tools with blocked tools removed
    let mut child_tools = crate::tools::ToolRegistry::new();
    let todo_store = Arc::new(std::sync::Mutex::new(crate::tools::todo::TodoStore::new()));
    let clarify_gate = Arc::new(crate::tools::clarify::ClarifyGate::new());
    let (noop_tx, _noop_rx) = mpsc::channel::<AgentEventPayload>(8);

    crate::tools::register_builtin_tools(
        &mut child_tools,
        todo_store,
        deps.session_store.clone(),
        clarify_gate,
        noop_tx.clone(),
        None,
    );
    crate::tools::register_shell_basic(&mut child_tools);

    for name in BLOCKED_TOOLS {
        child_tools.remove(name);
    }

    let child_tools = Arc::new(child_tools);

    // Build the child prompt
    let prompt = if context.is_empty() {
        goal.to_string()
    } else {
        format!("{goal}\n\nContext:\n{context}")
    };

    let cancel = tokio_util::sync::CancellationToken::new();
    let (event_tx, mut event_rx) = mpsc::channel::<AgentEventPayload>(32);

    // Collect the final response in a background task. We save the JoinHandle
    // so we can await it after agent::run completes — without this, there's a
    // race where the collector might not yet have received the final Response
    // event when we read the buffer.
    let response_collector = Arc::new(std::sync::Mutex::new(String::new()));
    let collector_clone = response_collector.clone();
    let collector_handle = tokio::spawn(async move {
        while let Some(event) = event_rx.recv().await {
            if let AgentEventPayload::Response { content, .. } = event {
                if let Ok(mut buf) = collector_clone.lock() {
                    *buf = content;
                }
            }
        }
    });

    let mut child_settings = deps.agent_settings.clone();
    child_settings.max_iterations = max_iterations;

    let approval_gate = Arc::new(crate::tools::approval::ApprovalGate::new());

    let run_result = agent::run(
        &prompt,
        &child_session_key,
        deps.llm.clone(),
        child_tools,
        deps.session_store.clone(),
        deps.memory_store.clone(),
        event_tx, // dropped when agent::run returns, which closes the channel
        cancel,
        child_settings,
        approval_gate,
        deps.working_directory.clone(),
    )
    .await;

    // Wait for the collector to drain the channel fully before reading the
    // buffer. agent::run has dropped its Sender by now, so recv() will return
    // None once all pending events are consumed and the task will exit.
    let _ = collector_handle.await;

    run_result?;

    let summary = response_collector
        .lock()
        .map(|s| s.clone())
        .unwrap_or_else(|_| "(no response collected)".into());

    Ok(summary)
}

fn tool_err(msg: &str) -> IgentError {
    IgentError::ToolExecution {
        name: "delegate_task".into(),
        message: msg.into(),
    }
}
