use std::fs;
use tauri::{AppHandle, Manager};

fn get_memory_path(app: &AppHandle, key: &str) -> Result<std::path::PathBuf, String> {
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let memory_dir = app_dir.join("memories");

    if !memory_dir.exists() {
        fs::create_dir_all(&memory_dir).map_err(|e| e.to_string())?;
    }

    // Sanitize key to prevent directory traversal
    let safe_key = key.replace("/", "_").replace("\\", "_").replace("..", "");
    Ok(memory_dir.join(format!("{}.md", safe_key)))
}

#[tauri::command]
pub fn save_memory(app: AppHandle, key: &str, value: &str) -> Result<(), String> {
    let path = get_memory_path(&app, key)?;
    fs::write(path, value).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn get_memory(app: AppHandle, key: &str) -> Result<String, String> {
    let path = get_memory_path(&app, key)?;
    if !path.exists() {
        return Ok(String::new());
    }
    let content = fs::read_to_string(path).map_err(|e| e.to_string())?;
    Ok(content)
}

#[tauri::command]
pub fn list_memories(app: AppHandle) -> Result<Vec<String>, String> {
    let app_dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let memory_dir = app_dir.join("memories");

    if !memory_dir.exists() {
        return Ok(vec![]);
    }

    let mut memories = Vec::new();
    for entry in fs::read_dir(memory_dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) == Some("md") {
            if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                memories.push(stem.to_string());
            }
        }
    }
    Ok(memories)
}
