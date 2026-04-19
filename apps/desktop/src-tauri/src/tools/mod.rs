//! Tool system: trait + registry + built-in tools.
//!
//! - "System tools" (memory, session ops) handled directly in agent loop
//! - "OS tools" (shell, filesystem) go through ToolRegistry
//! - Tools with `requires_approval() == true` trigger human-in-the-loop flow

pub mod registry;
pub mod util;
pub mod shell;
pub mod file_read;
pub mod file_write;
pub mod file_search;
pub mod approval;
pub mod memory;
pub mod web_extract;
pub mod web_search;
pub mod patch;
pub mod todo;
pub mod session_search;
pub mod clarify;
pub mod process;
pub mod process_tool;
pub mod cronjob;
pub mod delegate;

pub use registry::{ToolContext, ToolRegistry};

use crate::context::db::SqliteStore;
use crate::cron::jobs::JobStore;
use crate::tools::process::ProcessRegistry;
use std::sync::{Arc, Mutex};
use tokio::sync::mpsc;
use crate::types::ipc::AgentEventPayload;

/// Register core (stateless or lightly-stateful) tools into a ToolRegistry.
///
/// Does NOT register ShellTool — call `register_extended_tools` afterwards
/// to add shell (with optional ProcessRegistry), process, cron, and delegate.
pub fn register_builtin_tools(
    registry: &mut ToolRegistry,
    todo_store: Arc<Mutex<todo::TodoStore>>,
    session_store: Arc<SqliteStore>,
    clarify_gate: Arc<clarify::ClarifyGate>,
    event_tx: mpsc::Sender<AgentEventPayload>,
    current_session_id: Option<String>,
) {
    registry.register(Box::new(file_read::ReadFileTool));
    registry.register(Box::new(file_write::WriteFileTool));
    registry.register(Box::new(file_search::SearchFilesTool));
    registry.register(Box::new(memory::MemoryTool));
    registry.register(Box::new(web_extract::WebExtractTool));
    registry.register(Box::new(web_search::WebSearchTool));
    registry.register(Box::new(patch::PatchTool));
    registry.register(Box::new(todo::TodoTool::new(todo_store)));
    registry.register(Box::new(session_search::SessionSearchTool::new(
        session_store,
        current_session_id,
    )));
    registry.register(Box::new(clarify::ClarifyTool::new(clarify_gate, event_tx)));
}

/// Register shell + extended stateful tools (process, cron, delegate).
///
/// Must be called after `register_builtin_tools`.
pub fn register_extended_tools(
    registry: &mut ToolRegistry,
    process_registry: Arc<ProcessRegistry>,
    job_store: Arc<JobStore>,
    delegate_deps: Option<Arc<delegate::DelegateToolDeps>>,
) {
    registry.register(Box::new(shell::ShellTool::new(Some(process_registry.clone()))));
    registry.register(Box::new(process_tool::ProcessTool::new(process_registry)));
    registry.register(Box::new(cronjob::CronjobTool::new(job_store)));

    if let Some(deps) = delegate_deps {
        registry.register(Box::new(delegate::DelegateTool::new(deps)));
    }
}

/// Register only a basic ShellTool (no background mode). Used by sub-agents.
pub fn register_shell_basic(registry: &mut ToolRegistry) {
    registry.register(Box::new(shell::ShellTool::new(None)));
}
