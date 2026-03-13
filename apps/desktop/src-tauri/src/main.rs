// Prevents additional console window on Windows in release
#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

// Learn more about Tauri commands at https://tauri.app/v1/guides/features/command
mod commands;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            commands::common::greet,
            commands::fs::list_files,
            commands::process::start_sidecar,
            commands::chat::send_message,
            commands::chat::get_history,
            commands::assets::list_assets,
            commands::assets::upload_asset,
            commands::memory::save_memory,
            commands::memory::get_memory,
            commands::memory::list_memories,
            commands::tasks::create_task,
            commands::tasks::list_tasks
        ])
        .plugin(tauri_plugin_app::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_shell::init())
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
