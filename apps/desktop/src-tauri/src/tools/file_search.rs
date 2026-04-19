//! Search files by name pattern or content regex.

use crate::error::{IgentError, Result};
use crate::tools::registry::{Tool, ToolContext};
use async_trait::async_trait;
use regex::Regex;
use std::path::Path;

const DEFAULT_MAX_RESULTS: usize = 50;
const MAX_RESULTS_CAP: usize = 200;

pub struct SearchFilesTool;

#[async_trait]
impl Tool for SearchFilesTool {
    fn name(&self) -> &str {
        "search_files"
    }

    fn description(&self) -> &str {
        "Search for files by name pattern (glob) or search file contents by regex. Returns matching file paths and line numbers."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "pattern": {
                    "type": "string",
                    "description": "Regex pattern to search for in file contents, OR a glob pattern for file names (e.g. '*.rs')"
                },
                "path": {
                    "type": "string",
                    "description": "Directory to search in (optional, defaults to home directory)"
                },
                "max_results": {
                    "type": "integer",
                    "description": "Maximum number of results to return (default 50, max 200)"
                }
            },
            "required": ["pattern"]
        })
    }

    fn requires_approval(&self) -> bool {
        false
    }

    async fn execute(&self, args: serde_json::Value, ctx: &ToolContext) -> Result<String> {
        let pattern = args["pattern"]
            .as_str()
            .ok_or_else(|| IgentError::ToolExecution {
                name: "search_files".into(),
                message: "Missing required parameter: pattern".into(),
            })?;

        let search_path = args["path"]
            .as_str()
            .map(|s| s.to_string())
            .unwrap_or_else(|| ctx.working_directory.clone());

        let max_results = args["max_results"]
            .as_u64()
            .unwrap_or(DEFAULT_MAX_RESULTS as u64)
            .min(MAX_RESULTS_CAP as u64) as usize;

        let is_glob = pattern.contains('*') || pattern.contains('?');

        if is_glob {
            search_by_glob(pattern, &search_path, max_results)
        } else {
            search_by_content(pattern, &search_path, max_results)
        }
    }
}

fn search_by_glob(pattern: &str, base_path: &str, max_results: usize) -> Result<String> {
    let full_pattern = if Path::new(pattern).is_absolute() {
        pattern.to_string()
    } else {
        format!("{base_path}/{pattern}")
    };

    let paths = glob::glob(&full_pattern).map_err(|e| IgentError::ToolExecution {
        name: "search_files".into(),
        message: format!("Invalid glob pattern: {e}"),
    })?;

    let mut results = Vec::new();
    for entry in paths {
        if results.len() >= max_results {
            break;
        }
        if let Ok(path) = entry {
            results.push(path.display().to_string());
        }
    }

    if results.is_empty() {
        Ok("No files matched the pattern.".into())
    } else {
        let count = results.len();
        Ok(format!("{count} file(s) found:\n{}", results.join("\n")))
    }
}

fn search_by_content(pattern: &str, base_path: &str, max_results: usize) -> Result<String> {
    let regex = Regex::new(pattern).map_err(|e| IgentError::ToolExecution {
        name: "search_files".into(),
        message: format!("Invalid regex: {e}"),
    })?;

    let mut results = Vec::new();

    for entry in walkdir::WalkDir::new(base_path)
        .max_depth(8)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| !is_hidden_or_ignored(e))
    {
        if results.len() >= max_results {
            break;
        }

        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };

        if !entry.file_type().is_file() {
            continue;
        }

        let path = entry.path();

        // Skip binary / very large files
        if let Ok(meta) = std::fs::metadata(path) {
            if meta.len() > 1_000_000 {
                continue;
            }
        }

        let content = match std::fs::read_to_string(path) {
            Ok(c) => c,
            Err(_) => continue,
        };

        for (line_num, line) in content.lines().enumerate() {
            if results.len() >= max_results {
                break;
            }
            if regex.is_match(line) {
                results.push(format!(
                    "{}:{}:{}",
                    path.display(),
                    line_num + 1,
                    line.chars().take(200).collect::<String>()
                ));
            }
        }
    }

    if results.is_empty() {
        Ok("No matches found.".into())
    } else {
        let count = results.len();
        Ok(format!("{count} match(es):\n{}", results.join("\n")))
    }
}

fn is_hidden_or_ignored(entry: &walkdir::DirEntry) -> bool {
    let name = entry.file_name().to_string_lossy();
    name.starts_with('.')
        || name == "node_modules"
        || name == "target"
        || name == "__pycache__"
        || name == "dist"
        || name == "build"
        || name == "vendor"
}
