#[tauri::command]
pub fn create_task(description: &str) -> Result<String, String> {
    // Placeholder for creating a task
    Ok(format!("Created task: {}", description))
}

#[tauri::command]
pub fn list_tasks() -> Result<Vec<String>, String> {
    // Placeholder for listing tasks
    Ok(vec![])
}
