//! Shell command execution tool.
//!
//! Runs system commands via the user's default shell with stdout/stderr capture,
//! timeout enforcement, ANSI stripping, and safety guards.
//!
//! Three-tier safety model:
//! - Safe commands (ls, cat, echo, etc.) → auto-execute
//! - Dangerous commands (rm, sudo, etc.) → requires_approval
//! - Blocked commands (rm -rf /, mkfs, dd) → rejected outright

use crate::error::{IgentError, Result};
use crate::tools::process::ProcessRegistry;
use crate::tools::registry::{Tool, ToolContext};
use crate::tools::util::{char_boundary, char_boundary_back};
use async_trait::async_trait;
use std::sync::Arc;
use std::time::Duration;
use tokio::process::Command;

const DEFAULT_TIMEOUT_SECS: u64 = 30;
const MAX_TIMEOUT_SECS: u64 = 300;
const MAX_OUTPUT_CHARS: usize = 50_000;

const BLOCKED_PATTERNS: &[&str] = &[
    "rm -rf /",
    "rm -rf /*",
    "rm -fr /",
    "rm -fr /*",
    "mkfs",
    "dd if=",
    "> /dev/sda",
    ":(){:|:&};:",
    "chmod -R 777 /",
    "shutdown",
    "reboot",
    "init 0",
    "init 6",
    "halt",
];

const DANGEROUS_PATTERNS: &[&str] = &[
    "rm ",
    "sudo ",
    "chmod ",
    "chown ",
    "mv /",
    "cp /",
    "kill ",
    "killall ",
    "pkill ",
    "docker ",
    "npm publish",
    "cargo publish",
    "git push",
    "git reset --hard",
    "curl ",
    "wget ",
    "pip install",
    "brew install",
    "apt install",
    "apt-get install",
    "yum install",
    "> /",
    ">> /",
];

pub struct ShellTool {
    process_registry: Option<Arc<ProcessRegistry>>,
}

impl ShellTool {
    pub fn new(process_registry: Option<Arc<ProcessRegistry>>) -> Self {
        Self { process_registry }
    }

    /// Classify a command's safety level.
    /// Returns: "blocked", "dangerous", or "safe".
    fn classify_command(command: &str) -> &'static str {
        let cmd_lower = command.to_lowercase();
        let cmd_trimmed = cmd_lower.trim();

        for pattern in BLOCKED_PATTERNS {
            if cmd_trimmed.contains(pattern) {
                return "blocked";
            }
        }

        for pattern in DANGEROUS_PATTERNS {
            if cmd_trimmed.contains(pattern) {
                return "dangerous";
            }
        }

        "safe"
    }
}

#[async_trait]
impl Tool for ShellTool {
    fn name(&self) -> &str {
        "shell"
    }

    fn description(&self) -> &str {
        "Execute a shell command and return its output. Use for system operations and running programs. Do NOT use for reading files (use read_file) or searching files (use search_files)."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "command": {
                    "type": "string",
                    "description": "The shell command to execute"
                },
                "workdir": {
                    "type": "string",
                    "description": "Working directory for the command (optional, defaults to home directory)"
                },
                "timeout": {
                    "type": "integer",
                    "description": "Timeout in seconds (default 30, max 300)"
                },
                "background": {
                    "type": "boolean",
                    "description": "Run in background and return immediately with a session_id. Use the 'process' tool to check on it later.",
                    "default": false
                }
            },
            "required": ["command"]
        })
    }

    fn requires_approval(&self) -> bool {
        // Shell approval is handled dynamically in agent.rs via command_requires_approval().
        // Registry-level default is false so safe commands auto-execute.
        false
    }

    async fn execute(&self, args: serde_json::Value, ctx: &ToolContext) -> Result<String> {
        let command = args["command"]
            .as_str()
            .ok_or_else(|| IgentError::ToolExecution {
                name: "shell".into(),
                message: "Missing required parameter: command".into(),
            })?;

        // Safety check
        match Self::classify_command(command) {
            "blocked" => {
                return Err(IgentError::ToolExecution {
                    name: "shell".into(),
                    message: format!("Command blocked for safety: {}", &command[..char_boundary(command, 80)]),
                });
            }
            _ => {} // "dangerous" and "safe" both proceed (approval handled by agent loop)
        }

        let workdir = args["workdir"].as_str().map(|s| s.to_string());
        let cwd = workdir.as_deref().unwrap_or(&ctx.working_directory);

        // Background mode: spawn via ProcessRegistry and return immediately
        let background = args["background"].as_bool().unwrap_or(false);
        if background {
            if let Some(ref registry) = self.process_registry {
                let result = registry.spawn(command, cwd)
                    .map_err(|e| IgentError::ToolExecution {
                        name: "shell".into(),
                        message: e,
                    })?;
                return Ok(serde_json::to_string(&result).unwrap_or_default());
            }
            return Err(IgentError::ToolExecution {
                name: "shell".into(),
                message: "Background mode not available (no process registry)".into(),
            });
        }

        let timeout_secs = args["timeout"]
            .as_u64()
            .unwrap_or(DEFAULT_TIMEOUT_SECS)
            .min(MAX_TIMEOUT_SECS);

        let shell = if cfg!(target_os = "windows") { "cmd" } else { "sh" };
        let flag = if cfg!(target_os = "windows") { "/C" } else { "-c" };

        let mut cmd = Command::new(shell);
        cmd.arg(flag).arg(command);

        cmd.current_dir(cwd);

        cmd.stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped());

        let output = tokio::time::timeout(Duration::from_secs(timeout_secs), cmd.output())
            .await
            .map_err(|_| IgentError::ToolTimeout {
                name: "shell".into(),
                seconds: timeout_secs,
            })?
            .map_err(|e| IgentError::ToolExecution {
                name: "shell".into(),
                message: e.to_string(),
            })?;

        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);

        let mut result = String::new();
        if !stdout.is_empty() {
            result.push_str(&stdout);
        }
        if !stderr.is_empty() {
            if !result.is_empty() {
                result.push('\n');
            }
            result.push_str("[stderr]\n");
            result.push_str(&stderr);
        }

        // Strip ANSI escape sequences
        result = strip_ansi_escapes::strip_str(&result);

        if result.len() > MAX_OUTPUT_CHARS {
            let head_budget = MAX_OUTPUT_CHARS * 4 / 5;
            let tail_budget = MAX_OUTPUT_CHARS / 5;

            let head_end = char_boundary(&result, head_budget);
            let tail_start = char_boundary_back(&result, tail_budget);

            result = if tail_start > head_end {
                let omitted = tail_start - head_end;
                format!(
                    "{}\n\n[...truncated {omitted} chars...]\n\n{}",
                    &result[..head_end],
                    &result[tail_start..]
                )
            } else {
                let end = char_boundary(&result, MAX_OUTPUT_CHARS);
                format!("{}\n[output truncated]", &result[..end])
            };
        }

        let exit_code = output.status.code().unwrap_or(-1);
        if !output.status.success() {
            result = format!("[exit code: {exit_code}]\n{result}");
        }

        if result.is_empty() {
            result = format!("[completed with exit code {exit_code}]");
        }

        Ok(result)
    }
}

/// Check if a specific command should require approval.
/// Exposed for the agent loop to make fine-grained decisions.
pub fn command_requires_approval(command: &str) -> bool {
    matches!(ShellTool::classify_command(command), "dangerous" | "blocked")
}

