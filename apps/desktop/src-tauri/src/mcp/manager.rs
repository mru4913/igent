//! MCP Manager: discover, connect, and manage MCP server connections.
//!
//! On startup (or when settings change), connects to each enabled server,
//! discovers tools via `tools/list`, and registers them as `McpTool` instances.

use crate::mcp::schema::McpTool;
use crate::mcp::transport::{
    HttpTransport, JsonRpcRequest, McpTransport, StdioTransport,
};
use crate::tools::ToolRegistry;
use crate::types::ipc::McpServerConfig;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;

const CONNECT_TIMEOUT_SECS: u64 = 15;
const MAX_CONNECT_RETRIES: u32 = 3;
const CIRCUIT_BREAKER_THRESHOLD: u32 = 3;

struct ServerConnection {
    name: String,
    transport: Arc<Mutex<McpTransport>>,
    failure_count: u32,
    disabled: bool,
}

pub struct McpManager {
    connections: Mutex<HashMap<String, ServerConnection>>,
    /// Servers that failed to connect or register tools — tracked so the
    /// Plugins UI can surface their error instead of silently hiding them.
    failures: Mutex<HashMap<String, String>>,
}

impl McpManager {
    pub fn new() -> Self {
        Self {
            connections: Mutex::new(HashMap::new()),
            failures: Mutex::new(HashMap::new()),
        }
    }

    /// Discover and register tools from all enabled MCP servers.
    pub async fn discover_and_register(
        &self,
        registry: &mut ToolRegistry,
        servers: &HashMap<String, McpServerConfig>,
    ) {
        // Clear previous failures — we're re-scanning.
        {
            let mut f = self.failures.lock().await;
            f.clear();
        }

        for (name, config) in servers {
            if !config.enabled {
                tracing::debug!(server = name, "MCP server disabled, skipping");
                continue;
            }

            match self.connect_server(name, config).await {
                Ok(_) => {
                    let transport = {
                        let conns = self.connections.lock().await;
                        conns.get(name).map(|c| c.transport.clone())
                    };
                    if let Some(transport) = transport {
                        match register_server_tools(registry, name, transport).await {
                            Ok(count) => {
                                tracing::info!(server = name, tools = count, "MCP server connected");
                            }
                            Err(e) => {
                                tracing::warn!(server = name, error = %e, "Failed to register MCP tools");
                                self.failures
                                    .lock()
                                    .await
                                    .insert(name.clone(), format!("tool registration: {e}"));
                            }
                        }
                    }
                }
                Err(e) => {
                    tracing::warn!(server = name, error = %e, "Failed to connect MCP server");
                    self.failures
                        .lock()
                        .await
                        .insert(name.clone(), format!("connect: {e}"));
                }
            }
        }
    }

    async fn connect_server(
        &self,
        name: &str,
        config: &McpServerConfig,
    ) -> Result<usize, String> {
        let transport = if let Some(ref command) = config.command {
            let args = config.args.clone().unwrap_or_default();
            let env = config.env.clone().unwrap_or_default();

            let mut last_err = String::new();
            let mut transport = None;

            for attempt in 1..=MAX_CONNECT_RETRIES {
                match tokio::time::timeout(
                    std::time::Duration::from_secs(CONNECT_TIMEOUT_SECS),
                    StdioTransport::connect(command, &args, &env),
                )
                .await
                {
                    Ok(Ok(t)) => {
                        transport = Some(McpTransport::Stdio(t));
                        break;
                    }
                    Ok(Err(e)) => {
                        last_err = e;
                        tracing::warn!(
                            server = name,
                            attempt,
                            error = last_err,
                            "MCP connect retry"
                        );
                    }
                    Err(_) => {
                        last_err = "Connection timeout".into();
                    }
                }

                // Exponential backoff between attempts: 500ms, 1s, 2s.
                // Skip the sleep on the last attempt since we're about to bail.
                if attempt < MAX_CONNECT_RETRIES {
                    let backoff_ms = 500u64 * (1u64 << (attempt - 1));
                    tokio::time::sleep(std::time::Duration::from_millis(backoff_ms)).await;
                }
            }

            transport.ok_or(last_err)?
        } else if let Some(ref url) = config.url {
            let headers = config.headers.clone().unwrap_or_default();
            McpTransport::Http(
                HttpTransport::new(url, headers)
                    .map_err(|e| format!("Build HTTP transport: {e}"))?,
            )
        } else {
            return Err("Server config must have 'command' or 'url'".into());
        };

        let transport = Arc::new(Mutex::new(transport));

        // Send initialize request
        let init_req = JsonRpcRequest::new(
            "initialize",
            Some(serde_json::json!({
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {
                    "name": "igent",
                    "version": "0.3.0"
                }
            })),
        );

        {
            let mut t = transport.lock().await;
            t.send(&init_req).await.map_err(|e| format!("Initialize: {e}"))?;
        }

        let notif = JsonRpcRequest::notification("notifications/initialized", None);
        {
            let mut t = transport.lock().await;
            // Notifications have no response; use the dedicated path so we
            // don't block waiting on stdout or parse a non-existent body.
            if let Err(e) = t.send_notification(&notif).await {
                tracing::warn!(server = name, error = e, "send 'initialized' notification failed");
            }
        }

        let conn = ServerConnection {
            name: name.to_string(),
            transport,
            failure_count: 0,
            disabled: false,
        };

        let mut conns = self.connections.lock().await;
        conns.insert(name.to_string(), conn);

        Ok(0) // Tool count returned after registration
    }

    /// Check circuit breaker and record failure.
    #[allow(dead_code)]
    pub async fn record_failure(&self, server_name: &str) {
        let mut conns = self.connections.lock().await;
        if let Some(conn) = conns.get_mut(server_name) {
            conn.failure_count += 1;
            if conn.failure_count >= CIRCUIT_BREAKER_THRESHOLD {
                conn.disabled = true;
                tracing::warn!(
                    server = server_name,
                    failures = conn.failure_count,
                    "MCP server circuit breaker tripped"
                );
            }
        }
    }

    /// Shutdown all connections. Best-effort: any transport that still has
    /// outstanding `Arc` refs (e.g. from registered `McpTool` instances) will
    /// be left to die via `kill_on_drop`, and we count those separately so
    /// the log reflects reality.
    pub async fn shutdown(&self) {
        let mut conns = self.connections.lock().await;
        let names: Vec<String> = conns.keys().cloned().collect();
        let total = names.len();
        let mut shut = 0usize;
        let mut leaked = 0usize;
        for name in names {
            if let Some(conn) = conns.remove(&name) {
                match Arc::try_unwrap(conn.transport) {
                    Ok(m) => {
                        let t = m.into_inner();
                        t.shutdown().await;
                        shut += 1;
                    }
                    Err(_) => {
                        // Still referenced by live McpTool objects. Child
                        // will die on Drop via kill_on_drop.
                        leaked += 1;
                    }
                }
            }
        }
        tracing::info!(
            total,
            shut_down = shut,
            kept_alive_by_refs = leaked,
            "MCP shutdown complete"
        );
    }

    /// List server status: both connected and failed. The UI uses this to
    /// show why a plugin isn't running.
    pub async fn list_servers(&self) -> Vec<serde_json::Value> {
        let mut out: Vec<serde_json::Value> = Vec::new();

        {
            let conns = self.connections.lock().await;
            for c in conns.values() {
                out.push(serde_json::json!({
                    "name": c.name,
                    "status": if c.disabled { "disabled" } else { "connected" },
                    "failure_count": c.failure_count,
                    "error": serde_json::Value::Null,
                }));
            }
        }

        {
            let connected: std::collections::HashSet<String> = {
                let conns = self.connections.lock().await;
                conns.keys().cloned().collect()
            };
            let failures = self.failures.lock().await;
            for (name, err) in failures.iter() {
                if connected.contains(name) {
                    continue;
                }
                out.push(serde_json::json!({
                    "name": name,
                    "status": "error",
                    "failure_count": 0,
                    "error": err,
                }));
            }
        }

        out.sort_by(|a, b| a["name"].as_str().unwrap_or("").cmp(b["name"].as_str().unwrap_or("")));
        out
    }
}

async fn register_server_tools(
    registry: &mut ToolRegistry,
    server_name: &str,
    transport: Arc<Mutex<McpTransport>>,
) -> Result<usize, String> {
    let list_req = JsonRpcRequest::new("tools/list", None);

    let response = {
        let mut t = transport.lock().await;
        t.send(&list_req).await?
    };

    if let Some(error) = response.error {
        return Err(format!("tools/list error: {}", error.message));
    }

    let result = response.result.ok_or("No result from tools/list")?;
    let tools = result["tools"]
        .as_array()
        .ok_or("tools/list result has no 'tools' array")?;

    let mut count = 0;
    for tool_def in tools {
        let name = tool_def["name"].as_str().unwrap_or("");
        let description = tool_def["description"].as_str().unwrap_or("");
        let input_schema = tool_def
            .get("inputSchema")
            .cloned()
            .unwrap_or_else(|| serde_json::json!({"type": "object", "properties": {}}));

        if name.is_empty() {
            continue;
        }

        let mcp_tool = McpTool::new(
            server_name,
            name,
            description,
            input_schema,
            transport.clone(),
        );

        registry.register(Box::new(mcp_tool));
        count += 1;
    }

    tracing::info!(
        server = server_name,
        tools = count,
        "Registered MCP tools"
    );

    Ok(count)
}
