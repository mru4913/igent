//! Memory IPC commands.
//!
//! Reads/writes from ~/.igent/memories/ (aligned with bootstrap layout).

use super::common::user_err;
use crate::bootstrap::paths::igent_memories_dir;
use std::fs;

fn get_memory_path(key: &str) -> Result<std::path::PathBuf, String> {
    let memory_dir = igent_memories_dir()?;

    if !memory_dir.exists() {
        fs::create_dir_all(&memory_dir)
            .map_err(|e| user_err("create memory dir", e))?;
    }

    let safe_key = key.replace('/', "_").replace('\\', "_").replace("..", "");
    Ok(memory_dir.join(format!("{safe_key}.md")))
}

#[tauri::command]
pub fn save_memory(key: &str, value: &str) -> Result<(), String> {
    let path = get_memory_path(key)?;
    fs::write(path, value).map_err(|e| user_err("save memory", e))?;
    Ok(())
}

#[tauri::command]
pub fn get_memory(key: &str) -> Result<String, String> {
    let path = get_memory_path(key)?;
    if !path.exists() {
        return Ok(String::new());
    }
    fs::read_to_string(path).map_err(|e| user_err("read memory", e))
}

#[tauri::command]
pub fn list_memories() -> Result<Vec<String>, String> {
    let memory_dir = igent_memories_dir()?;

    if !memory_dir.exists() {
        return Ok(vec![]);
    }

    let mut memories = Vec::new();
    for entry in fs::read_dir(memory_dir).map_err(|e| user_err("list memories", e))? {
        let entry = entry.map_err(|e| user_err("read memory entry", e))?;
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("md") {
            if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                memories.push(stem.to_string());
            }
        }
    }
    Ok(memories)
}
