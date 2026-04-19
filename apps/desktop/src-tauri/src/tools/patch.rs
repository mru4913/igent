//! Patch tool: targeted find-and-replace file editing.
//!
//! More precise than write_file (which overwrites the entire file).
//! Supports fuzzy matching with whitespace normalization to tolerate
//! minor indentation differences.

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

pub struct PatchTool;

#[async_trait]
impl Tool for PatchTool {
    fn name(&self) -> &str {
        "patch"
    }

    fn description(&self) -> &str {
        "Targeted find-and-replace edits in files. More precise than write_file — \
         only changes the matched text, leaving the rest untouched. \
         Uses fuzzy whitespace matching so minor indentation differences won't break it. \
         Returns a unified diff of the change. \
         Use replace_all=true to replace all occurrences; otherwise old_string must be unique."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "path": {
                    "type": "string",
                    "description": "File path to edit"
                },
                "old_string": {
                    "type": "string",
                    "description": "Text to find in the file. Must be unique unless replace_all=true. Include enough surrounding context to ensure uniqueness."
                },
                "new_string": {
                    "type": "string",
                    "description": "Replacement text. Can be empty string to delete the matched text."
                },
                "replace_all": {
                    "type": "boolean",
                    "description": "Replace all occurrences instead of requiring a unique match (default: false)"
                }
            },
            "required": ["path", "old_string", "new_string"]
        })
    }

    fn requires_approval(&self) -> bool {
        true
    }

    async fn execute(&self, args: serde_json::Value, ctx: &ToolContext) -> Result<String> {
        let raw_path = args["path"]
            .as_str()
            .ok_or_else(|| tool_err("Missing required parameter: path"))?;
        let resolved = resolve_path(raw_path, &ctx.working_directory);
        let path_str_owned = resolved.to_string_lossy().into_owned();
        let path_str: &str = &path_str_owned;
        let old_string = args["old_string"]
            .as_str()
            .ok_or_else(|| tool_err("Missing required parameter: old_string"))?;
        let new_string = args["new_string"]
            .as_str()
            .ok_or_else(|| tool_err("Missing required parameter: new_string"))?;
        let replace_all = args["replace_all"].as_bool().unwrap_or(false);

        if old_string.is_empty() {
            return Err(tool_err("old_string cannot be empty"));
        }

        let path = resolved.as_path();

        // Path safety
        let canonical = if path.exists() {
            path.canonicalize()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_else(|_| path_str.to_string())
        } else {
            return Err(tool_err(&format!("File not found: {path_str}")));
        };

        validate_path(&canonical)?;

        // Read current content
        let original = std::fs::read_to_string(path).map_err(|e| {
            tool_err(&format!("Failed to read {path_str}: {e}"))
        })?;

        // Try exact match first
        let match_count = original.matches(old_string).count();

        let updated = if match_count == 0 {
            // Try fuzzy matching: normalize whitespace
            try_fuzzy_replace(&original, old_string, new_string, replace_all)?
        } else if match_count == 1 || replace_all {
            if replace_all {
                original.replace(old_string, new_string)
            } else {
                original.replacen(old_string, new_string, 1)
            }
        } else {
            return Err(tool_err(&format!(
                "old_string matches {match_count} locations. \
                 Include more surrounding context to make it unique, \
                 or set replace_all=true to replace all occurrences."
            )));
        };

        if updated == original {
            return Ok("No changes made (old_string equals new_string).".into());
        }

        // Write atomically
        util::atomic_write(path, &updated).map_err(|e| {
            tool_err(&format!("Failed to write {path_str}: {e}"))
        })?;

        // Generate unified diff
        let diff = generate_diff(path_str, &original, &updated);

        Ok(diff)
    }
}

/// Try replacing with whitespace-normalized matching.
fn try_fuzzy_replace(
    original: &str,
    old_string: &str,
    new_string: &str,
    replace_all: bool,
) -> Result<String> {
    let norm_original = normalize_whitespace(original);
    let norm_old = normalize_whitespace(old_string);

    if norm_original.contains(&norm_old) {
        // Find the actual positions in the original text by scanning
        // line by line with normalized comparison
        let orig_lines: Vec<&str> = original.lines().collect();
        let old_lines: Vec<&str> = old_string.lines().collect();

        if old_lines.is_empty() {
            return Err(tool_err("old_string is empty after normalization"));
        }

        let norm_old_lines: Vec<String> = old_lines.iter().map(|l| l.split_whitespace().collect::<Vec<_>>().join(" ")).collect();
        let mut matches = Vec::new();

        for i in 0..orig_lines.len().saturating_sub(norm_old_lines.len() - 1) {
            let mut all_match = true;
            for (j, norm_old_line) in norm_old_lines.iter().enumerate() {
                let norm_orig_line: String = orig_lines[i + j].split_whitespace().collect::<Vec<_>>().join(" ");
                if norm_orig_line != *norm_old_line {
                    all_match = false;
                    break;
                }
            }
            if all_match {
                matches.push(i);
            }
        }

        if matches.is_empty() {
            return Err(not_found_error());
        }

        if matches.len() > 1 && !replace_all {
            return Err(tool_err(&format!(
                "Fuzzy match found {} locations. Be more specific or set replace_all=true.",
                matches.len()
            )));
        }

        // Replace the matched line ranges (process from end to preserve indices)
        let mut result_lines: Vec<String> = orig_lines.iter().map(|s| s.to_string()).collect();
        let indices: Vec<usize> = if replace_all {
            matches.into_iter().rev().collect()
        } else {
            vec![matches[0]]
        };

        for start in indices {
            let end = start + norm_old_lines.len();
            let new_lines: Vec<&str> = new_string.lines().collect();
            result_lines.splice(start..end, new_lines.iter().map(|s| s.to_string()));
        }

        let mut result = result_lines.join("\n");
        // Preserve trailing newline if the original file had one
        if original.ends_with('\n') && !result.ends_with('\n') {
            result.push('\n');
        }
        Ok(result)
    } else {
        Err(not_found_error())
    }
}

fn not_found_error() -> IgentError {
    tool_err(
        "old_string not found in file. \
         Use read_file to verify the current content, \
         or search_files to locate the text."
    )
}

fn normalize_whitespace(s: &str) -> String {
    s.lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect::<Vec<_>>()
        .join("\n")
}

fn generate_diff(path: &str, original: &str, updated: &str) -> String {
    let orig_lines: Vec<&str> = original.lines().collect();
    let new_lines: Vec<&str> = updated.lines().collect();

    let mut diff = format!("--- a/{path}\n+++ b/{path}\n");

    // Simple diff: find first and last differing lines, show context
    let mut first_diff = None;
    let mut last_diff = None;
    let max_len = orig_lines.len().max(new_lines.len());

    for i in 0..max_len {
        let orig_line = orig_lines.get(i).copied();
        let new_line = new_lines.get(i).copied();
        if orig_line != new_line {
            if first_diff.is_none() {
                first_diff = Some(i);
            }
            last_diff = Some(i);
        }
    }

    if let (Some(start), Some(end)) = (first_diff, last_diff) {
        let ctx_start = start.saturating_sub(3);
        let ctx_end = (end + 4).min(max_len);

        diff.push_str(&format!(
            "@@ -{},{} +{},{} @@\n",
            ctx_start + 1,
            (ctx_end).min(orig_lines.len()).saturating_sub(ctx_start),
            ctx_start + 1,
            (ctx_end).min(new_lines.len()).saturating_sub(ctx_start),
        ));

        for i in ctx_start..ctx_end {
            let in_orig = i < orig_lines.len();
            let in_new = i < new_lines.len();
            let orig_line = orig_lines.get(i).copied();
            let new_line = new_lines.get(i).copied();

            if orig_line == new_line {
                if let Some(line) = orig_line {
                    diff.push_str(&format!(" {line}\n"));
                }
            } else {
                if in_orig {
                    if let Some(line) = orig_line {
                        diff.push_str(&format!("-{line}\n"));
                    }
                }
                if in_new {
                    if let Some(line) = new_line {
                        diff.push_str(&format!("+{line}\n"));
                    }
                }
            }
        }
    }

    diff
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
            return Err(tool_err(&format!(
                "Access denied: sensitive path '{pattern}'"
            )));
        }
    }
    Ok(())
}

fn tool_err(msg: &str) -> IgentError {
    IgentError::ToolExecution {
        name: "patch".into(),
        message: msg.into(),
    }
}
