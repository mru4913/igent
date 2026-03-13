use tauri::{AppHandle, Manager};
use tauri_plugin_shell::ShellExt;
use tauri_plugin_shell::process::CommandEvent;

#[tauri::command]
pub fn start_sidecar(app: AppHandle) -> Result<String, String> {
    let sidecar_command = app.shell().sidecar("gateway").map_err(|e| e.to_string())?;
    let (mut rx, _child) = sidecar_command
        .spawn()
        .map_err(|e| e.to_string())?;

    tauri::async_runtime::spawn(async move {
        // read events such as stdout
        while let Some(event) = rx.recv().await {
            match event {
                CommandEvent::Stdout(line) => {
                     let msg = String::from_utf8_lossy(&line);
                     println!("Sidecar stdout: {}", msg);
                }
                CommandEvent::Stderr(line) => {
                    let msg = String::from_utf8_lossy(&line);
                    eprintln!("Sidecar stderr: {}", msg);
                }
                _ => {}
            }
        }
    });

    Ok("Sidecar started".to_string())
}
