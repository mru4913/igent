//! Bootstrap module: ensure ~/.igent/ layout, run DB migrations, write defaults.
//!
//! Called once at application startup before AppState is constructed.
//! - Explicit DB versioning with tracked migrations
//! - Default memory files (SOUL/AGENTS/USER/MEMORY)
//! - Directory layout validation

pub mod defaults;
pub mod migration;
pub mod paths;

use crate::error::{IgentError, Result};
use paths::*;
use rusqlite::Connection;
use std::fs;

/// Run the full bootstrap sequence.
///
/// Safe to call on every startup — all operations are idempotent.
pub fn run() -> Result<()> {
    tracing::info!("Bootstrap: starting");

    ensure_directories()?;
    ensure_memory_defaults()?;
    run_db_migrations()?;

    tracing::info!("Bootstrap: complete");
    Ok(())
}

/// Create all required ~/.igent/ subdirectories.
fn ensure_directories() -> Result<()> {
    let memories = igent_memories_dir().map_err(|e| IgentError::Bootstrap(e))?;
    let dirs = [
        igent_dir().map_err(|e| IgentError::Bootstrap(e))?,
        memories.clone(),
        igent_sessions_dir().map_err(|e| IgentError::Bootstrap(e))?,
        igent_skills_dir().map_err(|e| IgentError::Bootstrap(e))?,
        igent_logs_dir().map_err(|e| IgentError::Bootstrap(e))?,
        igent_cache_dir().map_err(|e| IgentError::Bootstrap(e))?,
        igent_cron_dir().map_err(|e| IgentError::Bootstrap(e))?,
        igent_avatars_dir().map_err(|e| IgentError::Bootstrap(e))?,
        igent_avatar_mods_dir().map_err(|e| IgentError::Bootstrap(e))?,
        igent_avatar_thumbs_dir().map_err(|e| IgentError::Bootstrap(e))?,
        igent_avatar_blendshapes_dir().map_err(|e| IgentError::Bootstrap(e))?,
        memories.join("user"),
        memories.join("daily"),
    ];

    for dir in &dirs {
        if !dir.exists() {
            fs::create_dir_all(dir)
                .map_err(|e| IgentError::Bootstrap(format!("Cannot create {}: {e}", dir.display())))?;
            tracing::debug!("Created directory: {}", dir.display());
        }
    }

    Ok(())
}

/// Write default memory files if they don't exist yet.
/// Never overwrites user-edited files.
fn ensure_memory_defaults() -> Result<()> {
    let memories_dir = igent_memories_dir().map_err(|e| IgentError::Bootstrap(e))?;

    let defaults: &[(&str, &str)] = &[
        ("SOUL.md", defaults::DEFAULT_SOUL_MD),
        ("AGENTS.md", defaults::DEFAULT_AGENTS_MD),
        ("USER.md", defaults::DEFAULT_USER_MD),
        ("MEMORY.md", defaults::DEFAULT_MEMORY_MD),
    ];

    for (filename, content) in defaults {
        let path = memories_dir.join(filename);
        if !path.exists() {
            fs::write(&path, content)
                .map_err(|e| IgentError::Bootstrap(format!("Cannot write {filename}: {e}")))?;
            tracing::info!("Created default memory file: {filename}");
        }
    }

    Ok(())
}

/// Open igent.db and run pending schema migrations.
fn run_db_migrations() -> Result<()> {
    let db_path = igent_db_path().map_err(|e| IgentError::Bootstrap(e))?;
    let conn = Connection::open(&db_path)
        .map_err(|e| IgentError::Bootstrap(format!("Cannot open igent.db: {e}")))?;

    // Enable WAL mode for better concurrent read performance
    conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")
        .map_err(|e| IgentError::Bootstrap(format!("Cannot set PRAGMA: {e}")))?;

    migration::run_migrations(&conn)
        .map_err(|e| IgentError::Bootstrap(format!("Migration failed: {e}")))?;

    tracing::info!("DB migrations complete: {}", db_path.display());
    Ok(())
}
