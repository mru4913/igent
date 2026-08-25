// Prevents additional console window on Windows in release
#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

mod bootstrap;
mod commands;
mod context;
mod core;
mod cron;
mod error;
mod logging;
mod mcp;
mod services;
mod state;
mod tools;
mod types;

use std::sync::Arc;
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Manager, WindowEvent,
};

fn main() {
    if let Err(e) = logging::init() {
        eprintln!("Warning: failed to initialize logging: {e}");
    }

    if let Err(e) = bootstrap::run() {
        eprintln!("Bootstrap failed: {e}");
        std::process::exit(1);
    }

    let app_state = match state::AppState::init() {
        Ok(s) => Arc::new(s),
        Err(e) => {
            eprintln!("AppState init failed: {e}");
            std::process::exit(1);
        }
    };

    let process_registry = Arc::new(tools::process::ProcessRegistry::new());
    let job_store = Arc::new(cron::jobs::JobStore::new());
    if let Err(e) = job_store.load_from_disk() {
        tracing::warn!(error = %e, "Failed to load cron jobs, starting fresh");
    }
    let mcp_manager = Arc::new(mcp::manager::McpManager::new());

    // Pre-create the scheduler so we can register its waker handle with
    // Tauri state and reuse it from IPC commands. The background loop is
    // started later in setup() once we have a real AppHandle.
    let cron_scheduler = Arc::new(cron::scheduler::CronScheduler::new(job_store.clone()));
    let cron_waker = commands::cron_cmd::SchedulerWaker(cron_scheduler.waker());

    tauri::Builder::default()
        .manage(app_state)
        .manage(process_registry)
        .manage(job_store.clone())
        .manage(cron_waker)
        .manage(mcp_manager.clone())
        .manage(commands::chat::ActiveCancel(std::sync::Mutex::new(None)))
        .manage(commands::chat::ActiveApprovalGate(std::sync::Mutex::new(None)))
        .manage(commands::chat::ActiveClarifyGate(std::sync::Mutex::new(None)))
        .manage(commands::chat::ActiveTodoStore {
            store: std::sync::Mutex::new(Arc::new(std::sync::Mutex::new(
                tools::todo::TodoStore::new(),
            ))),
            session_id: std::sync::Mutex::new(None),
        })
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_app::init())
        .plugin(tauri_plugin_os::init())
        .plugin(tauri_plugin_shell::init())
        .setup(move |app| {
            // Start the background cron loop with the real AppHandle so
            // it can emit `cron://job-updated` events to the frontend.
            cron_scheduler.start(Some(app.handle().clone()));

            let show = MenuItem::with_id(app, "show", "显示 Igent", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;

            TrayIconBuilder::new()
                .icon(app.default_window_icon().cloned().expect("no icon"))
                .tooltip("Igent")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let tauri::tray::TrayIconEvent::Click { .. } = event {
                        if let Some(win) = tray.app_handle().get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                })
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::common::greet,
            commands::fs::list_files,
            commands::settings::settings_read,
            commands::settings::settings_write,
            commands::settings::settings_apply,
            commands::settings::settings_path_string,
            commands::settings::settings_schema,
            commands::settings::settings_reset_preview,
            commands::settings::settings_reset_execute,
            commands::chat::send_message,
            commands::chat::chat_send,
            commands::chat::chat_stop,
            commands::chat::chat_approve,
            commands::chat::chat_clarify_respond,
            commands::chat::chat_new_session,
            commands::chat::list_sessions,
            commands::chat::get_history,
            commands::chat::search_messages,
            commands::chat::get_usage,
            commands::chat::get_default_cwd,
            commands::assets::list_assets,
            commands::assets::upload_asset,
            commands::memory::save_memory,
            commands::memory::get_memory,
            commands::memory::list_memories,
            commands::cron_cmd::cron_list_jobs,
            commands::cron_cmd::cron_get_job,
            commands::cron_cmd::cron_create_job,
            commands::cron_cmd::cron_update_job,
            commands::cron_cmd::cron_delete_job,
            commands::cron_cmd::cron_pause_job,
            commands::cron_cmd::cron_resume_job,
            commands::cron_cmd::cron_trigger_job,
            commands::cron_cmd::cron_run_now,
            commands::cron_cmd::cron_preview_occurrences,
            commands::cron_cmd::cron_occurrences_for_job,
            commands::mcp_cmd::mcp_list_servers,
            commands::mcp_cmd::mcp_test_server,
            commands::avatar::avatar_list_models,
            commands::avatar::avatar_set_active,
            commands::avatar::avatar_import_models,
            commands::avatar::avatar_delete_model,
            commands::avatar::avatar_list_mods,
            commands::avatar::avatar_install_mod,
            commands::avatar::avatar_enable_mod,
            commands::avatar::avatar_delete_mod,
            commands::avatar::avatar_list_dances,
            commands::avatar::avatar_pet_window_show,
            commands::avatar::avatar_pet_window_hide,
            commands::avatar::avatar_emit_emotion,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(move |_app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                // Gracefully shut down MCP servers (kills stdio children)
                // before the process exits. Uses a scoped runtime since the
                // Tauri runtime may already be winding down.
                let mgr = mcp_manager.clone();
                let rt = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build();
                if let Ok(rt) = rt {
                    rt.block_on(async move {
                        mgr.shutdown().await;
                    });
                }
            }
        });
}
