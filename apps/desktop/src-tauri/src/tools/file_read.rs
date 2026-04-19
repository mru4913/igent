//! Read file contents with line numbers, binary detection, and path safety.

use crate::error::{IgentError, Result};
use crate::tools::registry::{Tool, ToolContext};
use async_trait::async_trait;
use std::io::Read as _;
use std::path::Path;

const MAX_READ_BYTES: usize = 100_000;
const BINARY_PROBE_BYTES: usize = 8192;

const SENSITIVE_PREFIXES: &[&str] = &[
    "/etc/shadow",
    "/etc/passwd",
    ".ssh/",
    ".gnupg/",
    ".aws/credentials",
    ".env",
];

const BINARY_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "bmp", "ico", "webp", "svg",
    "mp3", "mp4", "avi", "mov", "mkv", "wav", "flac",
    "zip", "tar", "gz", "bz2", "xz", "7z", "rar",
    "exe", "dll", "so", "dylib", "o", "a",
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
    "wasm", "class", "pyc", "pyo",
    "vrm", "glb", "gltf", "fbx",
];

pub struct ReadFileTool;

#[async_trait]
impl Tool for ReadFileTool {
    fn name(&self) -> &str {
        "read_file"
    }

    fn description(&self) -> &str {
        "Read the contents of a text file. Returns line-numbered output for easy reference. Do NOT use for binary files (images, archives, etc.)."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "Absolute or relative path to the file to read"
                },
                "offset": {
                    "type": "integer",
                    "description": "Start reading from this line number (1-based, optional)"
                },
                "limit": {
                    "type": "integer",
                    "description": "Maximum number of lines to read (optional)"
                }
            },
            "required": ["path"]
        })
    }

    fn requires_approval(&self) -> bool {
        false
    }

    async fn execute(&self, args: serde_json::Value, ctx: &ToolContext) -> Result<String> {
        let raw_path = args["path"]
            .as_str()
            .ok_or_else(|| IgentError::ToolExecution {
                name: "read_file".into(),
                message: "Missing required parameter: path".into(),
            })?;

        let resolved = resolve_path(raw_path, &ctx.working_directory);
        let path_str = resolved.to_string_lossy();
        let path = resolved.as_path();
        if !path.exists() {
            return Err(IgentError::ToolExecution {
                name: "read_file".into(),
                message: format!("File not found: {path_str}"),
            });
        }

        // Canonicalize to resolve symlinks and .. before validation
        let canonical = path.canonicalize().map_err(|e| IgentError::ToolExecution {
            name: "read_file".into(),
            message: format!("Cannot resolve path: {e}"),
        })?;
        let canonical_str = canonical.to_string_lossy();

        validate_path(&canonical_str)?;

        // Reject known binary extensions early
        if let Some(ext) = canonical.extension().and_then(|e| e.to_str()) {
            if BINARY_EXTENSIONS.contains(&ext.to_lowercase().as_str()) {
                return Err(IgentError::ToolExecution {
                    name: "read_file".into(),
                    message: format!("Binary file type '.{ext}' — use shell tool to inspect"),
                });
            }
        }

        let metadata = std::fs::metadata(&canonical).map_err(|e| IgentError::ToolExecution {
            name: "read_file".into(),
            message: e.to_string(),
        })?;

        // Binary detection: read only first 8KB, not the whole file
        if metadata.len() > BINARY_PROBE_BYTES as u64 {
            let mut file = std::fs::File::open(&canonical).map_err(|e| IgentError::ToolExecution {
                name: "read_file".into(),
                message: e.to_string(),
            })?;
            let mut probe = vec![0u8; BINARY_PROBE_BYTES];
            let n = file.read(&mut probe).unwrap_or(0);
            let null_count = probe[..n].iter().filter(|&&b| b == 0).count();
            if null_count > n / 100 {
                return Err(IgentError::ToolExecution {
                    name: "read_file".into(),
                    message: "File appears to be binary".into(),
                });
            }
        }

        let content = std::fs::read_to_string(&canonical).map_err(|e| IgentError::ToolExecution {
            name: "read_file".into(),
            message: e.to_string(),
        })?;

        let offset = args["offset"].as_u64().unwrap_or(1).max(1) as usize;
        let limit = args["limit"].as_u64().map(|l| l as usize);

        let lines: Vec<&str> = content.lines().collect();
        let total = lines.len();
        let start = (offset - 1).min(total);
        let end = match limit {
            Some(l) => (start + l).min(total),
            None => total,
        };

        let mut result = String::new();
        let mut byte_count = 0usize;
        for (i, line) in lines[start..end].iter().enumerate() {
            let line_num = start + i + 1;
            let formatted = format!("{line_num:>6}|{line}\n");
            byte_count += formatted.len();
            if byte_count > MAX_READ_BYTES {
                result.push_str(&format!("... [truncated at {MAX_READ_BYTES} bytes, {total} total lines]\n"));
                break;
            }
            result.push_str(&formatted);
        }

        if result.is_empty() {
            result = "[empty file]".into();
        }

        Ok(result)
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

fn validate_path(canonical_path: &str) -> Result<()> {
    for prefix in SENSITIVE_PREFIXES {
        if canonical_path.contains(prefix) {
            return Err(IgentError::ToolExecution {
                name: "read_file".into(),
                message: format!("Access denied: sensitive path pattern '{prefix}'"),
            });
        }
    }
    Ok(())
}
