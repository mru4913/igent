//! Canonical path constants for ~/.igent/ layout.
//!
//! All paths are derived from the user's home directory.

use std::path::PathBuf;

fn igent_home() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "Cannot resolve home directory".to_string())?;
    Ok(home.join(".igent"))
}

pub fn igent_dir() -> Result<PathBuf, String> {
    igent_home()
}

pub fn igent_db_path() -> Result<PathBuf, String> {
    Ok(igent_home()?.join("igent.db"))
}

pub fn igent_settings_path() -> Result<PathBuf, String> {
    Ok(igent_home()?.join("settings.json"))
}

pub fn igent_memories_dir() -> Result<PathBuf, String> {
    Ok(igent_home()?.join("memories"))
}

pub fn igent_sessions_dir() -> Result<PathBuf, String> {
    Ok(igent_home()?.join("sessions"))
}

pub fn igent_skills_dir() -> Result<PathBuf, String> {
    Ok(igent_home()?.join("skills"))
}

pub fn igent_logs_dir() -> Result<PathBuf, String> {
    Ok(igent_home()?.join("logs"))
}

pub fn igent_cache_dir() -> Result<PathBuf, String> {
    Ok(igent_home()?.join(".cache"))
}

pub fn igent_cron_dir() -> Result<PathBuf, String> {
    Ok(igent_home()?.join("cron"))
}

// ─── Avatar ─────────────────────────────────────────────────────

pub fn igent_avatars_dir() -> Result<PathBuf, String> {
    Ok(igent_home()?.join("avatars"))
}

pub fn igent_avatar_mods_dir() -> Result<PathBuf, String> {
    Ok(igent_home()?.join("avatars").join("mods"))
}

pub fn igent_avatar_thumbs_dir() -> Result<PathBuf, String> {
    Ok(igent_home()?.join("avatars").join("thumbnails"))
}

pub fn igent_avatar_blendshapes_dir() -> Result<PathBuf, String> {
    Ok(igent_home()?.join("avatars").join("blendshapes"))
}
