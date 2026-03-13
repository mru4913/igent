#[tauri::command]
pub fn list_files(_path: &str) -> Result<Vec<String>, String> {
    // Placeholder for now
    Ok(vec![])
}
