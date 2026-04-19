//! MCP schema conversion: translate MCP tool definitions into Igent Tool trait objects.

use crate::error::{IgentError, Result};
use crate::mcp::transport::{JsonRpcRequest, McpTransport};
use crate::tools::registry::{Tool, ToolContext};
use async_trait::async_trait;
use std::sync::Arc;
use tokio::sync::Mutex;

/// An MCP-backed tool that forwards execution to the remote MCP server.
pub struct McpTool {
    tool_name: String,
    display_name: String,
    description: String,
    parameters: serde_json::Value,
    transport: Arc<Mutex<McpTransport>>,
}

impl McpTool {
    pub fn new(
        server_name: &str,
        mcp_name: &str,
        description: &str,
        parameters: serde_json::Value,
        transport: Arc<Mutex<McpTransport>>,
    ) -> Self {
        let sanitized = sanitize_name(mcp_name);
        let display_name = format!("mcp_{}_{}", sanitize_name(server_name), sanitized);
        Self {
            tool_name: mcp_name.to_string(),
            display_name,
            description: description.to_string(),
            parameters,
            transport,
        }
    }
}

#[async_trait]
impl Tool for McpTool {
    fn name(&self) -> &str {
        &self.display_name
    }

    fn description(&self) -> &str {
        &self.description
    }

    fn parameters_schema(&self) -> serde_json::Value {
        self.parameters.clone()
    }

    async fn execute(&self, args: serde_json::Value, _ctx: &ToolContext) -> Result<String> {
        let request = JsonRpcRequest::new(
            "tools/call",
            Some(serde_json::json!({
                "name": self.tool_name,
                "arguments": args,
            })),
        );

        let send_fut = async {
            let mut transport = self.transport.lock().await;
            transport.send(&request).await
        };

        // Cap per-call time so a hung MCP server doesn't stall the whole agent.
        let response = match tokio::time::timeout(
            std::time::Duration::from_secs(MCP_CALL_TIMEOUT_SECS),
            send_fut,
        )
        .await
        {
            Ok(Ok(r)) => r,
            Ok(Err(e)) => {
                return Err(IgentError::ToolExecution {
                    name: self.display_name.clone(),
                    message: format!("MCP call failed: {e}"),
                });
            }
            Err(_) => {
                return Err(IgentError::ToolExecution {
                    name: self.display_name.clone(),
                    message: format!(
                        "MCP call timed out after {MCP_CALL_TIMEOUT_SECS}s"
                    ),
                });
            }
        };

        if let Some(error) = response.error {
            return Err(IgentError::ToolExecution {
                name: self.display_name.clone(),
                message: format!("MCP error {}: {}", error.code, error.message),
            });
        }

        match response.result {
            Some(result) => {
                // MCP `tools/call` convention: a CallToolResult may set
                // `isError=true` to signal a tool-side failure while still
                // returning HTTP/JSON-RPC success. Surface that as an error
                // so the agent can react, rather than silently treating the
                // failure message as a normal answer.
                let is_error = result
                    .get("isError")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);

                let text = if let Some(content) = result["content"].as_array() {
                    let texts: Vec<&str> = content
                        .iter()
                        .filter_map(|c| c["text"].as_str())
                        .collect();
                    if !texts.is_empty() {
                        texts.join("\n")
                    } else {
                        serde_json::to_string(&result).unwrap_or_default()
                    }
                } else {
                    serde_json::to_string(&result).unwrap_or_default()
                };

                if is_error {
                    Err(IgentError::ToolExecution {
                        name: self.display_name.clone(),
                        message: text,
                    })
                } else {
                    Ok(text)
                }
            }
            None => Ok("(no result)".into()),
        }
    }
}

const MCP_CALL_TIMEOUT_SECS: u64 = 60;

fn sanitize_name(name: &str) -> String {
    name.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}
