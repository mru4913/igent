#[tauri::command]
pub fn send_message(message: &str) -> Result<String, String> {
    // Placeholder for sending a message
    Ok(format!("Echo: {}", message))
}

#[tauri::command]
pub fn get_history() -> Result<Vec<String>, String> {
    // Placeholder for retrieving chat history
    Ok(vec![])
}
