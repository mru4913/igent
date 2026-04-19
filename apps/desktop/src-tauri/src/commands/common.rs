/// Log technical details server-side, return user-friendly message to frontend.
pub fn user_err(context: &str, err: impl std::fmt::Display) -> String {
    tracing::error!(%err, "{context}");
    "操作失败，请重试".to_string()
}

#[tauri::command]
pub fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}
