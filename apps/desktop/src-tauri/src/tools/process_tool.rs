//! `process` tool: manage background processes spawned by `shell(background=true)`.

use crate::error::{IgentError, Result};
use crate::tools::process::ProcessRegistry;
use crate::tools::registry::{Tool, ToolContext};
use async_trait::async_trait;
use std::sync::Arc;

pub struct ProcessTool {
    registry: Arc<ProcessRegistry>,
}

impl ProcessTool {
    pub fn new(registry: Arc<ProcessRegistry>) -> Self {
        Self { registry }
    }
}

#[async_trait]
impl Tool for ProcessTool {
    fn name(&self) -> &str {
        "process"
    }

    fn description(&self) -> &str {
        "Manage background processes started with shell(background=true). \
         Actions: 'list' (show all), 'poll' (check status + recent output), \
         'log' (full output with pagination), 'wait' (check current status), \
         'kill' (terminate), 'write' (send raw stdin data), \
         'submit' (send data + Enter), 'close' (close stdin/send EOF)."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["list", "poll", "log", "wait", "kill", "write", "submit", "close"],
                    "description": "Action to perform on background processes"
                },
                "session_id": {
                    "type": "string",
                    "description": "Process session ID (from shell background output). Required for all actions except 'list'."
                },
                "data": {
                    "type": "string",
                    "description": "Text to send to process stdin (for 'write' and 'submit' actions)"
                },
                "offset": {
                    "type": "integer",
                    "description": "Line offset for 'log' action (default: last 200 lines)"
                },
                "limit": {
                    "type": "integer",
                    "description": "Max lines to return for 'log' action",
                    "minimum": 1
                }
            },
            "required": ["action"]
        })
    }

    async fn execute(&self, args: serde_json::Value, _ctx: &ToolContext) -> Result<String> {
        let action = args["action"]
            .as_str()
            .ok_or_else(|| tool_err("Missing required parameter: action"))?;

        let session_id = args["session_id"].as_str().unwrap_or("");

        let result = match action {
            "list" => self.registry.list(),
            "poll" => {
                require_id(session_id, action)?;
                self.registry.poll(session_id)
            }
            "log" => {
                require_id(session_id, action)?;
                let offset = args["offset"].as_u64().unwrap_or(0) as usize;
                let limit = args["limit"].as_u64().unwrap_or(200) as usize;
                self.registry.read_log(session_id, offset, limit)
            }
            "wait" => {
                require_id(session_id, action)?;
                self.registry.wait_sync(session_id)
            }
            "kill" => {
                require_id(session_id, action)?;
                self.registry.kill(session_id)
            }
            "write" => {
                require_id(session_id, action)?;
                let data = args["data"].as_str().unwrap_or("");
                self.registry.write_stdin(session_id, data).await
            }
            "submit" => {
                require_id(session_id, action)?;
                let data = args["data"].as_str().unwrap_or("");
                self.registry.submit_stdin(session_id, data).await
            }
            "close" => {
                require_id(session_id, action)?;
                self.registry.close_stdin(session_id)
            }
            _ => return Err(tool_err(&format!(
                "Unknown action: {action}. Use: list, poll, log, wait, kill, write, submit, close"
            ))),
        };

        Ok(serde_json::to_string(&result).unwrap_or_default())
    }
}

fn require_id(id: &str, action: &str) -> Result<()> {
    if id.is_empty() {
        Err(tool_err(&format!("session_id is required for '{action}'")))
    } else {
        Ok(())
    }
}

fn tool_err(msg: &str) -> IgentError {
    IgentError::ToolExecution {
        name: "process".into(),
        message: msg.into(),
    }
}
