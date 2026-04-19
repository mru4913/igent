//! Global AppState managed by Tauri.
//!
//! Holds shared resources: DB connection and unified IgentConfig.
//! Injected via `.manage(Arc<AppState>)` in main.rs and accessed in
//! async commands via `State<Arc<AppState>>`.

pub mod metering;

use crate::bootstrap::paths::{igent_db_path, igent_settings_path};
use crate::error::{IgentError, Result};
use crate::types::ipc::IgentConfig;
use rusqlite::Connection;
use std::sync::Mutex;

/// Global application state, shared across all Tauri commands.
pub struct AppState {
    /// SQLite connection for non-agent uses (settings reads, usage queries).
    /// Agent tasks open their own connections to avoid holding this lock across awaits.
    #[allow(dead_code)]
    pub db: Mutex<Connection>,

    /// Unified configuration loaded from `~/.igent/settings.json` on startup.
    /// Updated atomically when the user saves settings from the UI.
    config: Mutex<IgentConfig>,
}

impl AppState {
    pub fn init() -> Result<Self> {
        let db_path = igent_db_path().map_err(|e| IgentError::Bootstrap(e))?;
        let conn = Connection::open(&db_path).map_err(|e| {
            IgentError::Bootstrap(format!("Cannot open igent.db for AppState: {e}"))
        })?;

        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")
            .map_err(IgentError::Database)?;

        let config = load_config_from_disk();

        tracing::info!(
            model = config.llm.model,
            mode = ?config.llm.mode,
            api_key = crate::logging::redact::redact_api_key(&config.llm.api_key),
            max_iterations = config.agent.max_iterations,
            stream_stall_timeout_secs = config.agent.stream_stall_timeout_secs,
            context_window_messages = config.agent.context_window_messages,
            "AppState initialized"
        );

        Ok(AppState {
            db: Mutex::new(conn),
            config: Mutex::new(config),
        })
    }

    /// Get a snapshot of the entire config.
    pub fn config_snapshot(&self) -> Result<IgentConfig> {
        self.config
            .lock()
            .map(|g| g.clone())
            .map_err(|_| IgentError::Other("Config lock poisoned".into()))
    }

    /// Replace the entire config atomically (called when user saves settings).
    pub fn update_config(&self, new_config: IgentConfig) -> Result<()> {
        let mut guard = self
            .config
            .lock()
            .map_err(|_| IgentError::Other("Config lock poisoned".into()))?;
        *guard = new_config;
        Ok(())
    }
}

/// Load IgentConfig from `~/.igent/settings.json`.
/// Returns defaults for any missing keys (via serde `#[serde(default)]`).
fn load_config_from_disk() -> IgentConfig {
    let config = (|| -> anyhow::Result<IgentConfig> {
        let path = igent_settings_path().map_err(|e| anyhow::anyhow!(e))?;
        if !path.exists() {
            return Ok(IgentConfig::default());
        }
        let text = std::fs::read_to_string(&path)?;
        Ok(serde_json::from_str(&text)?)
    })();

    match config {
        Ok(c) => c,
        Err(e) => {
            tracing::warn!(error = %e, "Failed to load settings.json, using defaults");
            IgentConfig::default()
        }
    }
}
