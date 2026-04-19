//! MCP-related IPC commands for the frontend settings UI.

use crate::mcp::manager::McpManager;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
pub async fn mcp_list_servers(
    manager: State<'_, Arc<McpManager>>,
) -> Result<serde_json::Value, String> {
    let servers = manager.list_servers().await;
    Ok(serde_json::json!({ "servers": servers }))
}

#[tauri::command]
pub async fn mcp_test_server(
    server_name: String,
) -> Result<serde_json::Value, String> {
    // Load config to get server settings
    let config_path = crate::bootstrap::paths::igent_settings_path()
        .map_err(|e| format!("Settings path: {e}"))?;

    if !config_path.exists() {
        return Err("No settings.json found".into());
    }

    let text = std::fs::read_to_string(&config_path)
        .map_err(|e| format!("Read settings: {e}"))?;
    let config: crate::types::ipc::IgentConfig = serde_json::from_str(&text)
        .map_err(|e| format!("Parse settings: {e}"))?;

    let server_config = config
        .mcp
        .servers
        .get(&server_name)
        .ok_or_else(|| format!("Server '{}' not found in config", server_name))?;

    // Try to connect and list tools
    let test_manager = McpManager::new();
    let mut test_registry = crate::tools::ToolRegistry::new();
    let mut servers = std::collections::HashMap::new();
    servers.insert(server_name.clone(), server_config.clone());

    test_manager.discover_and_register(&mut test_registry, &servers).await;

    let tool_count = test_registry.tool_count();
    test_manager.shutdown().await;

    Ok(serde_json::json!({
        "server": server_name,
        "status": if tool_count > 0 { "connected" } else { "failed" },
        "tools_discovered": tool_count,
    }))
}
