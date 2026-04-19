//! Write file contents with path safety, atomic write, and parent directory creation.

use crate::error::{IgentError, Result};
use crate::tools::registry::{Tool, ToolContext};
use crate::tools::util;
use async_trait::async_trait;
use std::path::Path;

const SENSITIVE_PATHS: &[&str] = &[
    "/etc/",
    "/usr/",
    "/bin/",
    "/sbin/",
    "/boot/",
    "/System/",
    ".ssh/",
    ".gnupg/",
    ".aws/",
    ".env",
    "docker.sock",
];

pub struct WriteFileTool;

#[async_trait]
impl Tool for WriteFileTool {
    fn name(&self) -> &str {
        "write_file"
    }

    fn description(&self) -> &str {
        "Write content to a file. Creates parent directories if needed. For system paths, use the shell tool with appropriate permissions instead."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Absolute or relative path to write to"
                },
                "content": {
                    "type": "string",
                    "description": "Content to write to the file"
                }
            },
            "required": ["path", "content"]
        })
    }

    fn requires_approval(&self) -> bool {
        true
    }

    async fn execute(&self, args: serde_json::Value, ctx: &ToolContext) -> Result<String> {
        let raw_path = args["path"]
            .as_str()
            .ok_or_else(|| IgentError::ToolExecution {
                name: "write_file".into(),
                message: "Missing required parameter: path".into(),
            })?;

        let content = args["content"]
            .as_str()
            .ok_or_else(|| IgentError::ToolExecution {
                name: "write_file".into(),
                message: "Missing required parameter: content".into(),
            })?;

        let resolved = resolve_path(raw_path, &ctx.working_directory);
        let path_str_owned = resolved.to_string_lossy().into_owned();
        let path_str: &str = &path_str_owned;
        let path = resolved.as_path();

        // Create parent dirs first (needed before canonicalize for new paths)
        if let Some(parent) = path.parent() {
            if !parent.exists() {
                std::fs::create_dir_all(parent).map_err(|e| IgentError::ToolExecution {
                    name: "write_file".into(),
                    message: format!("Failed to create directory: {e}"),
                })?;
            }
        }

        // For existing files, canonicalize to resolve symlinks; for new files, canonicalize parent
        let check_path = if path.exists() {
            path.canonicalize()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_else(|_| path_str.to_string())
        } else if let Some(parent) = path.parent() {
            let parent_canonical = parent
                .canonicalize()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_else(|_| parent.to_string_lossy().into_owned());
            let filename = path.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default();
            format!("{parent_canonical}/{filename}")
        } else {
            path_str.to_string()
        };

        validate_path(&check_path)?;

        util::atomic_write(Path::new(path_str), content).map_err(|e| IgentError::ToolExecution {
            name: "write_file".into(),
            message: e.to_string(),
        })?;

        Ok(format!("Wrote {} bytes to {path_str}", content.len()))
    }
}

fn resolve_path(raw: &str, cwd: &str) -> std::path::PathBuf {
    let p = Path::new(raw);
    if p.is_absolute() {
        p.to_path_buf()
    } else {
        Path::new(cwd).join(p)
    }
}

fn validate_path(path: &str) -> Result<()> {
    for pattern in SENSITIVE_PATHS {
        if path.contains(pattern) {
            return Err(IgentError::ToolExecution {
                name: "write_file".into(),
                message: format!("Access denied: sensitive path '{pattern}' — use shell tool with sudo"),
            });
        }
    }
    Ok(())
}
