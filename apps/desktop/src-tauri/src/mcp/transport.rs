//! MCP transport layer: stdio and HTTP JSON-RPC.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};

static REQUEST_ID: AtomicU64 = AtomicU64::new(1);

/// Hard ceiling for a single JSON-RPC message body to protect against
/// malformed or malicious `Content-Length` headers that would OOM us.
const MAX_BODY_BYTES: usize = 16 * 1024 * 1024; // 16 MiB

fn next_id() -> u64 {
    REQUEST_ID.fetch_add(1, Ordering::Relaxed)
}

#[derive(Debug, Serialize)]
pub struct JsonRpcRequest {
    pub jsonrpc: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<u64>,
    pub method: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
pub struct JsonRpcResponse {
    #[allow(dead_code)]
    pub jsonrpc: String,
    #[allow(dead_code)]
    pub id: Option<u64>,
    pub result: Option<serde_json::Value>,
    pub error: Option<JsonRpcError>,
}

#[derive(Debug, Deserialize)]
pub struct JsonRpcError {
    pub code: i64,
    pub message: String,
}

impl JsonRpcRequest {
    pub fn new(method: &str, params: Option<serde_json::Value>) -> Self {
        Self {
            jsonrpc: "2.0",
            id: Some(next_id()),
            method: method.into(),
            params,
        }
    }

    /// Create a JSON-RPC notification (no `id` field per spec).
    pub fn notification(method: &str, params: Option<serde_json::Value>) -> Self {
        Self {
            jsonrpc: "2.0",
            id: None,
            method: method.into(),
            params,
        }
    }
}

/// Stdio transport: communicates with an MCP server via stdin/stdout of a child process.
pub struct StdioTransport {
    child: tokio::process::Child,
    stdin: tokio::io::BufWriter<tokio::process::ChildStdin>,
    reader: tokio::io::BufReader<tokio::process::ChildStdout>,
}

impl StdioTransport {
    pub async fn connect(
        command: &str,
        args: &[String],
        env: &HashMap<String, String>,
    ) -> Result<Self, String> {
        let mut cmd = tokio::process::Command::new(command);
        cmd.args(args)
            .envs(env)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true);

        let mut child = cmd.spawn().map_err(|e| format!("Spawn MCP server: {e}"))?;

        let stdin = child.stdin.take()
            .ok_or("No stdin on MCP child process")?;
        let stdout = child.stdout.take()
            .ok_or("No stdout on MCP child process")?;

        // Forward the server's stderr lines to tracing so the user can
        // debug startup issues without an extra console. Each MCP server
        // gets its own task; it exits when the child closes stderr.
        if let Some(stderr) = child.stderr.take() {
            let cmd_name = command.to_string();
            tokio::spawn(async move {
                use tokio::io::AsyncBufReadExt;
                let mut reader = tokio::io::BufReader::new(stderr);
                let mut line = String::new();
                loop {
                    line.clear();
                    match reader.read_line(&mut line).await {
                        Ok(0) => break,
                        Ok(_) => {
                            let trimmed = line.trim_end();
                            if !trimmed.is_empty() {
                                tracing::debug!(mcp = %cmd_name, "stderr: {trimmed}");
                            }
                        }
                        Err(_) => break,
                    }
                }
            });
        }

        Ok(Self {
            child,
            stdin: tokio::io::BufWriter::new(stdin),
            reader: tokio::io::BufReader::new(stdout),
        })
    }

    async fn write_frame(&mut self, request: &JsonRpcRequest) -> Result<(), String> {
        use tokio::io::AsyncWriteExt;
        let body = serde_json::to_string(request).map_err(|e| e.to_string())?;
        let header = format!("Content-Length: {}\r\n\r\n", body.len());
        self.stdin
            .write_all(header.as_bytes())
            .await
            .map_err(|e| format!("Write header: {e}"))?;
        self.stdin
            .write_all(body.as_bytes())
            .await
            .map_err(|e| format!("Write body: {e}"))?;
        self.stdin.flush().await.map_err(|e| format!("Flush: {e}"))?;
        Ok(())
    }

    async fn read_frame(&mut self) -> Result<JsonRpcResponse, String> {
        use tokio::io::AsyncBufReadExt;
        use tokio::io::AsyncReadExt;

        // Bound the scan so a buggy server that never emits Content-Length
        // can't lock us into an infinite loop.
        const MAX_HEADER_LINES: usize = 64;

        let mut header_line = String::new();
        let mut scanned = 0usize;
        loop {
            if scanned >= MAX_HEADER_LINES {
                return Err(format!(
                    "No Content-Length header within {MAX_HEADER_LINES} lines"
                ));
            }
            scanned += 1;

            header_line.clear();
            let n = self.reader
                .read_line(&mut header_line)
                .await
                .map_err(|e| format!("Read header: {e}"))?;
            if n == 0 {
                return Err("MCP server closed stdout".into());
            }

            let trimmed = header_line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if trimmed.to_lowercase().starts_with("content-length:") {
                break;
            }
        }

        let content_length: usize = header_line
            .trim()
            .split(':')
            .nth(1)
            .ok_or("Bad Content-Length header")?
            .trim()
            .parse()
            .map_err(|e| format!("Parse Content-Length: {e}"))?;

        if content_length == 0 {
            return Err("Content-Length is zero".into());
        }
        if content_length > MAX_BODY_BYTES {
            return Err(format!(
                "Content-Length {content_length} exceeds max {MAX_BODY_BYTES}"
            ));
        }

        // Read blank line after header
        let mut blank = String::new();
        self.reader
            .read_line(&mut blank)
            .await
            .map_err(|e| format!("Read blank: {e}"))?;

        let mut body_buf = vec![0u8; content_length];
        self.reader
            .read_exact(&mut body_buf)
            .await
            .map_err(|e| format!("Read body: {e}"))?;

        serde_json::from_slice(&body_buf).map_err(|e| format!("Parse response: {e}"))
    }

    pub async fn send(&mut self, request: &JsonRpcRequest) -> Result<JsonRpcResponse, String> {
        self.write_frame(request).await?;
        self.read_frame().await
    }

    /// JSON-RPC notification: no response is expected. Only writes.
    pub async fn send_notification(&mut self, request: &JsonRpcRequest) -> Result<(), String> {
        self.write_frame(request).await
    }

    pub async fn shutdown(mut self) {
        let _ = self.child.kill().await;
    }
}

/// HTTP transport: communicates with an MCP server via HTTP POST JSON-RPC.
pub struct HttpTransport {
    url: String,
    headers: HashMap<String, String>,
    client: reqwest::Client,
}

impl HttpTransport {
    pub fn new(url: &str, headers: HashMap<String, String>) -> Result<Self, String> {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(30))
            .build()
            .map_err(|e| format!("Build HTTP client: {e}"))?;
        Ok(Self {
            url: url.to_string(),
            headers,
            client,
        })
    }

    pub async fn send(&self, request: &JsonRpcRequest) -> Result<JsonRpcResponse, String> {
        let mut req = self.client
            .post(&self.url)
            .header("Content-Type", "application/json");

        for (k, v) in &self.headers {
            req = req.header(k, v);
        }

        let response = req
            .json(request)
            .send()
            .await
            .map_err(|e| format!("HTTP request: {e}"))?;

        if !response.status().is_success() {
            return Err(format!("HTTP {}", response.status()));
        }

        let body = response.text().await.map_err(|e| format!("Read body: {e}"))?;
        serde_json::from_str(&body).map_err(|e| format!("Parse response: {e}"))
    }

    /// HTTP notification: fire-and-forget. Some servers return 204; we just
    /// don't parse the body.
    pub async fn send_notification(&self, request: &JsonRpcRequest) -> Result<(), String> {
        let mut req = self.client
            .post(&self.url)
            .header("Content-Type", "application/json");
        for (k, v) in &self.headers {
            req = req.header(k, v);
        }
        let response = req
            .json(request)
            .send()
            .await
            .map_err(|e| format!("HTTP request: {e}"))?;
        if !response.status().is_success() {
            return Err(format!("HTTP {}", response.status()));
        }
        Ok(())
    }
}

/// Unified MCP transport enum.
pub enum McpTransport {
    Stdio(StdioTransport),
    Http(HttpTransport),
}

impl McpTransport {
    pub async fn send(&mut self, request: &JsonRpcRequest) -> Result<JsonRpcResponse, String> {
        match self {
            McpTransport::Stdio(t) => t.send(request).await,
            McpTransport::Http(t) => t.send(request).await,
        }
    }

    /// Send a JSON-RPC notification (no `id`, no response expected).
    /// For Stdio this writes only; for HTTP this discards the body.
    pub async fn send_notification(
        &mut self,
        request: &JsonRpcRequest,
    ) -> Result<(), String> {
        match self {
            McpTransport::Stdio(t) => t.send_notification(request).await,
            McpTransport::Http(t) => t.send_notification(request).await,
        }
    }

    pub async fn shutdown(self) {
        if let McpTransport::Stdio(t) = self {
            t.shutdown().await;
        }
    }
}
