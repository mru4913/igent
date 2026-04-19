//! Tool trait and registry.
//!
//! Trait-object based registry that distinguishes "system tools" (handled in
//! agent loop) from "OS tools" (dispatched through registry).

use crate::error::{IgentError, Result};
use async_trait::async_trait;
use std::collections::HashMap;

/// Execution context passed to every tool invocation.
/// Carries the user-selected working directory so file/shell tools
/// can resolve relative paths consistently.
pub struct ToolContext {
    pub working_directory: String,
}

/// A tool that the Agent can call.
#[async_trait]
pub trait Tool: Send + Sync {
    fn name(&self) -> &str;
    fn description(&self) -> &str;
    /// JSON Schema for the tool's parameters (OpenAI function calling format).
    fn parameters_schema(&self) -> serde_json::Value;
    /// If true, the agent loop will emit ApprovalRequest before executing.
    fn requires_approval(&self) -> bool {
        false
    }
    async fn execute(&self, args: serde_json::Value, ctx: &ToolContext) -> Result<String>;
}

/// Registry of available tools.
///
/// Provides:
/// - list_schemas() → tool definitions for LLM context
/// - execute() → dispatch + error capture
pub struct ToolRegistry {
    tools: HashMap<String, Box<dyn Tool>>,
}

impl ToolRegistry {
    pub fn new() -> Self {
        ToolRegistry {
            tools: HashMap::new(),
        }
    }

    /// Register a tool. Overwrites any existing tool with the same name.
    pub fn register(&mut self, tool: Box<dyn Tool>) {
        let name = tool.name().to_string();
        if self.tools.contains_key(&name) {
            tracing::warn!(tool_name = name, "Overwriting existing tool registration");
        }
        tracing::debug!(tool_name = name, "Registered tool");
        self.tools.insert(name, tool);
    }

    /// Check if a tool requires approval before execution.
    pub fn requires_approval(&self, name: &str) -> bool {
        self.tools
            .get(name)
            .map(|t| t.requires_approval())
            .unwrap_or(false)
    }

    /// Check if a tool name is registered (for hallucination detection).
    pub fn is_registered(&self, name: &str) -> bool {
        self.tools.contains_key(name)
    }

    /// Execute a tool by name.
    ///
    /// Returns Ok(result_string) or an IgentError.
    /// Unregistered tool names return HallucinatedTool (not a panic).
    pub async fn execute(&self, name: &str, args: serde_json::Value, ctx: &ToolContext) -> Result<String> {
        let tool = self
            .tools
            .get(name)
            .ok_or_else(|| IgentError::HallucinatedTool { name: name.into() })?;

        tracing::debug!(tool_name = name, "Executing tool");

        tool.execute(args, ctx).await.map_err(|e| {
            tracing::warn!(tool_name = name, error = %e, "Tool execution failed");
            IgentError::ToolExecution {
                name: name.into(),
                message: e.to_string(),
            }
        })
    }

    /// Return all tool schemas in OpenAI function-calling format.
    pub fn list_schemas(&self) -> Vec<serde_json::Value> {
        self.tools
            .values()
            .map(|t| {
                serde_json::json!({
                    "type": "function",
                    "function": {
                        "name": t.name(),
                        "description": t.description(),
                        "parameters": t.parameters_schema()
                    }
                })
            })
            .collect()
    }

    /// Remove a tool by name. Used to strip blocked tools from child registries.
    pub fn remove(&mut self, name: &str) {
        self.tools.remove(name);
    }

    #[allow(dead_code)]
    pub fn tool_count(&self) -> usize {
        self.tools.len()
    }
}

impl Default for ToolRegistry {
    fn default() -> Self {
        Self::new()
    }
}
