//! Chat IPC commands — wired to Agent Runtime via AppState.
//!
//! Session lifecycle:
//! - `session_key` is a stable platform identifier (e.g. "igent:desktop") that never changes.
//! - `session_id` is a per-conversation UUID (DB primary key + JSONL filename).
//! - One key maps to one active session at a time. "New Topic" ends the old and creates a new one.

use super::common::user_err;
use crate::context::db::{FileMemoryStore, SqliteStore};
use crate::context::traits::SessionStore;
use crate::core::agent;
use crate::cron::jobs::JobStore;
use crate::mcp::manager::McpManager;
use crate::services::api::openai::OpenAiClient;
use crate::state::AppState;
use crate::tools::approval::ApprovalGate;
use crate::tools::clarify::ClarifyGate;
use crate::tools::delegate::DelegateToolDeps;
use crate::tools::process::ProcessRegistry;
use crate::tools::todo::TodoStore;
use crate::types::ipc::{AgentEventPayload, ChatSendRequest, ChatSendResponse};
use rusqlite::Connection;
use std::sync::atomic::AtomicU32;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

/// Desktop platform always uses this stable key.
const DESKTOP_SESSION_KEY: &str = "igent:desktop";

fn open_wal_connection() -> Result<Connection, String> {
    let db_path = crate::bootstrap::paths::igent_db_path()
        .map_err(|e| user_err("resolve db path", e))?;
    let conn = Connection::open(&db_path)
        .map_err(|e| user_err("open database", e))?;
    conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")
        .map_err(|e| user_err("configure database", e))?;
    Ok(conn)
}

/// Per-session cancel token, stored as Tauri managed state.
pub struct ActiveCancel(pub Mutex<Option<CancellationToken>>);

/// Per-session approval gate, stored as Tauri managed state.
pub struct ActiveApprovalGate(pub Mutex<Option<Arc<ApprovalGate>>>);

/// Per-session clarify gate, stored as Tauri managed state.
pub struct ActiveClarifyGate(pub Mutex<Option<Arc<ClarifyGate>>>);

/// Per-session todo store, stored as Tauri managed state.
/// Reset only when the session_id changes (new conversation).
pub struct ActiveTodoStore {
    pub store: Mutex<Arc<Mutex<TodoStore>>>,
    pub session_id: Mutex<Option<String>>,
}

#[tauri::command]
pub async fn chat_send(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    request: ChatSendRequest,
) -> Result<ChatSendResponse, String> {
    let config = state
        .config_snapshot()
        .map_err(|e| user_err("read config", e))?;

    if config.llm.api_key.as_ref().map_or(true, |k| k.is_empty()) {
        return Err("请先在设置中填写 API Key".into());
    }

    let llm: Arc<dyn crate::services::api::LlmClient> =
        Arc::new(OpenAiClient::from_settings(&config.llm, &config.agent));

    let conn = open_wal_connection()?;
    let session_store = Arc::new(SqliteStore::new(conn));

    // Multi-session: use explicit session_id if provided, otherwise default key
    let session_key = match &request.session_id {
        Some(sid) if !sid.is_empty() => sid.as_str(),
        _ => DESKTOP_SESSION_KEY,
    };

    let session = session_store
        .get_or_create(session_key)
        .await
        .map_err(|e| user_err("load session", e))?;
    let session_id = session.id.clone();

    let _ = crate::context::db::update_sessions_index(session_key, &session_id, &session);

    let memory_store: Arc<dyn crate::context::traits::MemoryStore> =
        Arc::new(FileMemoryStore);

    let cancel = CancellationToken::new();

    if let Some(active) = app.try_state::<ActiveCancel>() {
        if let Ok(mut guard) = active.0.lock() {
            if let Some(old) = guard.take() {
                old.cancel();
            }
            *guard = Some(cancel.clone());
        }
    }

    let approval_gate = Arc::new(ApprovalGate::new());
    if let Some(active_gate) = app.try_state::<ActiveApprovalGate>() {
        if let Ok(mut guard) = active_gate.0.lock() {
            *guard = Some(approval_gate.clone());
        }
    }

    let clarify_gate = Arc::new(ClarifyGate::new());
    if let Some(active_cg) = app.try_state::<ActiveClarifyGate>() {
        if let Ok(mut guard) = active_cg.0.lock() {
            *guard = Some(clarify_gate.clone());
        }
    }

    // Per-session todo store — reset only when session changes
    let todo_store = {
        let active_ts = app.try_state::<ActiveTodoStore>();
        match active_ts {
            Some(ts) => {
                let should_reset = ts
                    .session_id
                    .lock()
                    .ok()
                    .map(|prev| prev.as_deref() != Some(&session_id))
                    .unwrap_or(true);

                if should_reset {
                    if let Ok(mut prev) = ts.session_id.lock() {
                        *prev = Some(session_id.clone());
                    }
                }

                if let Ok(guard) = ts.store.lock() {
                    if should_reset {
                        if let Ok(mut store) = guard.lock() {
                            store.reset();
                        }
                    }
                    guard.clone()
                } else {
                    Arc::new(Mutex::new(TodoStore::new()))
                }
            }
            None => Arc::new(Mutex::new(TodoStore::new())),
        }
    };

    let (event_tx, mut event_rx) = mpsc::channel::<AgentEventPayload>(64);

    // Resolve working directory early (needed by delegate deps)
    let config_cwd = config.general.working_directory.clone();
    let working_directory = request
        .working_directory
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            if config_cwd.is_empty() {
                dirs::home_dir()
                    .unwrap_or_else(|| ".".into())
                    .to_string_lossy()
                    .into_owned()
            } else {
                config_cwd
            }
        });

    let mut tools = crate::tools::ToolRegistry::new();
    crate::tools::register_builtin_tools(
        &mut tools,
        todo_store,
        session_store.clone(),
        clarify_gate,
        event_tx.clone(),
        Some(session_id.clone()),
    );

    // Extended tools: process, cron, delegate.
    // These are managed by `main.rs` via `App::manage`. If they're missing
    // it's a configuration bug — falling back to a new instance would make
    // background processes / cron jobs silently invisible to the rest of
    // the app, so we surface a hard error instead.
    let process_registry = app
        .try_state::<Arc<ProcessRegistry>>()
        .map(|s| s.inner().clone())
        .ok_or_else(|| {
            let msg = "ProcessRegistry not managed by App — please report this bug";
            tracing::error!("{msg}");
            msg.to_string()
        })?;

    let job_store = app
        .try_state::<Arc<JobStore>>()
        .map(|s| s.inner().clone())
        .ok_or_else(|| {
            let msg = "JobStore not managed by App — please report this bug";
            tracing::error!("{msg}");
            msg.to_string()
        })?;

    let memory_store_for_delegate: Arc<dyn crate::context::traits::MemoryStore> =
        Arc::new(FileMemoryStore);

    let delegate_deps = Arc::new(DelegateToolDeps {
        llm: llm.clone(),
        session_store: session_store.clone(),
        memory_store: memory_store_for_delegate,
        agent_settings: config.agent.clone(),
        working_directory: working_directory.clone(),
        depth: Arc::new(AtomicU32::new(0)),
    });

    crate::tools::register_extended_tools(
        &mut tools,
        process_registry,
        job_store,
        Some(delegate_deps),
    );

    // MCP tools: discover and register from configured servers
    if !config.mcp.servers.is_empty() {
        if let Some(mcp_mgr) = app.try_state::<Arc<McpManager>>() {
            mcp_mgr.discover_and_register(&mut tools, &config.mcp.servers).await;
        }
    }

    let tools = Arc::new(tools);

    let app_clone = app.clone();
    tokio::spawn(async move {
        while let Some(event) = event_rx.recv().await {
            let _ = app_clone.emit("agent-event", &event);
        }
    });

    let content = request.content.clone();
    let resp_session_id = session_id.clone();
    let agent_settings = config.agent;
    let session_key_owned = session_key.to_string();

    tokio::spawn(async move {
        if let Err(e) = agent::run(
            &content,
            &session_key_owned,
            llm,
            tools,
            session_store,
            memory_store,
            event_tx.clone(),
            cancel,
            agent_settings,
            approval_gate,
            working_directory,
        )
        .await
        {
            tracing::error!(error = %e, "Agent loop error");
            let _ = event_tx
                .send(AgentEventPayload::Error {
                    message: e.to_string(),
                    user_message: e.to_user_message(),
                })
                .await;
        }
    });

    Ok(ChatSendResponse {
        session_id: resp_session_id,
    })
}

#[tauri::command]
pub async fn chat_stop(app: AppHandle) -> Result<(), String> {
    if let Some(active) = app.try_state::<ActiveCancel>() {
        if let Ok(mut guard) = active.0.lock() {
            if let Some(token) = guard.take() {
                token.cancel();
                tracing::info!("Agent cancelled by user");
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn chat_approve(
    app: AppHandle,
    call_id: String,
    approved: bool,
) -> Result<(), String> {
    let gate = app
        .try_state::<ActiveApprovalGate>()
        .and_then(|g| g.0.lock().ok().and_then(|g| g.clone()));

    match gate {
        Some(gate) => {
            gate.resolve(&call_id, approved)
                .await
                .map_err(|e| user_err("resolve approval", e))
        }
        None => Err("No active approval gate".into()),
    }
}

#[tauri::command]
pub async fn chat_new_session() -> Result<serde_json::Value, String> {
    let conn = open_wal_connection()?;
    let store = SqliteStore::new(conn);

    if let Some(old) = store
        .find_active_session(DESKTOP_SESSION_KEY)
        .await
        .map_err(|e| user_err("find session", e))?
    {
        // If the current session has no messages, reuse it instead of creating a new one
        let msgs = store
            .get_messages(&old.id, 1)
            .await
            .map_err(|e| user_err("check messages", e))?;
        if msgs.is_empty() {
            tracing::debug!(session_id = old.id, "Reusing empty session");
            return Ok(serde_json::json!({ "sessionId": old.id }));
        }

        store
            .end_session(&old.id, "manual")
            .await
            .map_err(|e| user_err("end session", e))?;
        tracing::info!(session_id = old.id, "Session ended by user (new topic)");
    }

    let session = store
        .get_or_create(DESKTOP_SESSION_KEY)
        .await
        .map_err(|e| user_err("create session", e))?;

    let _ = crate::context::db::update_sessions_index(DESKTOP_SESSION_KEY, &session.id, &session);

    tracing::info!(session_id = session.id, "New session created");

    Ok(serde_json::json!({
        "sessionId": session.id,
    }))
}

#[tauri::command]
pub async fn get_history(
    session_id: Option<String>,
) -> Result<Vec<serde_json::Value>, String> {
    let conn = open_wal_connection()?;
    let store = SqliteStore::new(conn);

    let sid = match session_id {
        Some(id) if !id.is_empty() => id,
        _ => {
            match store
                .find_active_session(DESKTOP_SESSION_KEY)
                .await
                .map_err(|e| user_err("find session", e))?
            {
                Some(s) => s.id,
                None => return Ok(vec![]),
            }
        }
    };

    let messages = store
        .get_messages(&sid, 200)
        .await
        .map_err(|e| user_err("load messages", e))?;

    let json_msgs: Vec<serde_json::Value> = messages
        .into_iter()
        .map(|m| serde_json::to_value(m).unwrap_or_default())
        .collect();

    Ok(json_msgs)
}

#[tauri::command]
pub async fn list_sessions() -> Result<Vec<serde_json::Value>, String> {
    let conn = open_wal_connection()?;
    let store = SqliteStore::new(conn);

    let sessions = store
        .list_sessions(50)
        .await
        .map_err(|e| user_err("list sessions", e))?;

    let json: Vec<serde_json::Value> = sessions
        .into_iter()
        .map(|s| serde_json::to_value(s).unwrap_or_default())
        .collect();

    Ok(json)
}

#[tauri::command]
pub fn send_message(message: &str) -> Result<String, String> {
    Ok(format!("Echo: {}", message))
}

#[tauri::command]
pub async fn search_messages(
    query: String,
    limit: Option<usize>,
) -> Result<Vec<serde_json::Value>, String> {
    let conn = open_wal_connection()?;
    let store = SqliteStore::new(conn);
    let limit = limit.unwrap_or(20).min(100);

    let messages = store
        .search_messages(&query, limit)
        .await
        .map_err(|e| user_err("search messages", e))?;

    let json: Vec<serde_json::Value> = messages
        .into_iter()
        .map(|m| serde_json::to_value(m).unwrap_or_default())
        .collect();

    Ok(json)
}

#[tauri::command]
pub async fn chat_clarify_respond(
    app: AppHandle,
    id: String,
    response: String,
) -> Result<(), String> {
    let gate = app
        .try_state::<ActiveClarifyGate>()
        .and_then(|g| g.0.lock().ok().and_then(|g| g.clone()));

    match gate {
        Some(gate) => gate
            .resolve(&id, response)
            .await
            .map_err(|e| user_err("resolve clarify", e)),
        None => Err("No active clarify gate".into()),
    }
}

#[tauri::command]
pub fn get_default_cwd() -> Result<String, String> {
    dirs::home_dir()
        .map(|p| p.to_string_lossy().into_owned())
        .ok_or_else(|| "Cannot determine home directory".into())
}

#[tauri::command]
pub async fn get_usage() -> Result<serde_json::Value, String> {
    let conn = open_wal_connection()?;

    let usages = crate::state::metering::get_today_usage(&conn)
        .map_err(|e| user_err("get usage", e))?;

    let date = chrono::Utc::now().format("%Y-%m-%d").to_string();

    let models: Vec<serde_json::Value> = usages
        .into_iter()
        .map(|u| {
            serde_json::json!({
                "model": u.model,
                "promptTokens": u.prompt_tokens,
                "completionTokens": u.completion_tokens,
            })
        })
        .collect();

    Ok(serde_json::json!({
        "date": date,
        "models": models,
    }))
}
