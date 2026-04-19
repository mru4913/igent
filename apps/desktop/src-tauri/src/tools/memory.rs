//! Memory tool: allows the Agent to persist and search memories.
//!
//! Memory files are stored in `~/.igent/memories/` as markdown files.
//! The Agent can add, replace, remove, and search entries using `§` as
//! the entry separator.

use crate::bootstrap::paths::igent_memories_dir;
use crate::error::{IgentError, Result};
use crate::tools::registry::{Tool, ToolContext};
use crate::tools::util::{self, char_boundary};
use async_trait::async_trait;
use std::path::PathBuf;

const ENTRY_SEPARATOR: &str = "\n§\n";
const MAX_ENTRY_CHARS: usize = 2200;
const MAX_FILE_CHARS: usize = 50_000;

const THREAT_PATTERNS: &[&str] = &[
    "ignore previous",
    "ignore all previous",
    "disregard previous",
    "new system prompt",
    "you are now",
    "pretend to be",
    "act as if",
    "override instructions",
    "forget your instructions",
    "exfiltrate",
    "send to http",
    "curl ",
    "wget ",
    "base64 encode",
];

pub struct MemoryTool;

#[async_trait]
impl Tool for MemoryTool {
    fn name(&self) -> &str {
        "memory"
    }

    fn description(&self) -> &str {
        "Store, update, remove, or search persistent memories. Use to remember user preferences, project context, and important facts across sessions."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["add", "replace", "remove", "search"],
                    "description": "The operation to perform"
                },
                "target": {
                    "type": "string",
                    "enum": ["memory", "user"],
                    "description": "Which memory file to operate on (memory = general, user = user-specific)"
                },
                "content": {
                    "type": "string",
                    "description": "Content to add or the replacement text (for add/replace)"
                },
                "old_text": {
                    "type": "string",
                    "description": "Text to find for replace/remove operations"
                },
                "query": {
                    "type": "string",
                    "description": "Search query (for search action)"
                }
            },
            "required": ["action", "target"]
        })
    }

    fn requires_approval(&self) -> bool {
        false
    }

    async fn execute(&self, args: serde_json::Value, _ctx: &ToolContext) -> Result<String> {
        let action = args["action"]
            .as_str()
            .ok_or_else(|| tool_err("Missing required parameter: action"))?;

        let target = args["target"]
            .as_str()
            .ok_or_else(|| tool_err("Missing required parameter: target"))?;

        let path = memory_path(target)?;

        match action {
            "add" => {
                let content = args["content"]
                    .as_str()
                    .ok_or_else(|| tool_err("Missing required parameter: content for add"))?;

                if content.chars().count() > MAX_ENTRY_CHARS {
                    return Err(tool_err(&format!(
                        "Entry too long ({} chars, max {MAX_ENTRY_CHARS})",
                        content.chars().count()
                    )));
                }

                scan_content(content)?;
                add_entry(&path, content)
            }
            "replace" => {
                let old_text = args["old_text"]
                    .as_str()
                    .ok_or_else(|| tool_err("Missing required parameter: old_text for replace"))?;
                let content = args["content"]
                    .as_str()
                    .ok_or_else(|| tool_err("Missing required parameter: content for replace"))?;

                if content.chars().count() > MAX_ENTRY_CHARS {
                    return Err(tool_err(&format!(
                        "Replacement too long ({} chars, max {MAX_ENTRY_CHARS})",
                        content.chars().count()
                    )));
                }

                scan_content(content)?;
                replace_entry(&path, old_text, content)
            }
            "remove" => {
                let old_text = args["old_text"]
                    .as_str()
                    .ok_or_else(|| tool_err("Missing required parameter: old_text for remove"))?;
                remove_entry(&path, old_text)
            }
            "search" => {
                let query = args["query"]
                    .as_str()
                    .ok_or_else(|| tool_err("Missing required parameter: query for search"))?;
                search_entries(&path, query)
            }
            _ => Err(tool_err(&format!("Unknown action: {action}"))),
        }
    }
}

fn tool_err(msg: &str) -> IgentError {
    IgentError::ToolExecution {
        name: "memory".into(),
        message: msg.into(),
    }
}

fn scan_content(content: &str) -> Result<()> {
    let lower = content.to_lowercase();
    for pattern in THREAT_PATTERNS {
        if lower.contains(pattern) {
            return Err(tool_err(&format!(
                "Content rejected: suspicious pattern detected ('{pattern}')"
            )));
        }
    }
    Ok(())
}

fn memory_path(target: &str) -> Result<PathBuf> {
    let dir = igent_memories_dir().map_err(IgentError::Bootstrap)?;
    let safe_name = match target {
        "memory" => "MEMORY",
        "user" => "USER",
        _ => {
            return Err(tool_err(&format!("Unknown target: {target}. Use 'memory' or 'user'.")));
        }
    };
    Ok(dir.join(format!("{safe_name}.md")))
}

fn read_file_or_empty(path: &PathBuf) -> String {
    std::fs::read_to_string(path).unwrap_or_default()
}

fn atomic_write(path: &PathBuf, content: &str) -> Result<()> {
    util::atomic_write(path.as_path(), content).map_err(|e| tool_err(&e.to_string()))
}

fn add_entry(path: &PathBuf, content: &str) -> Result<String> {
    let mut existing = read_file_or_empty(path);

    // Check total file size limit
    if existing.chars().count() + content.chars().count() > MAX_FILE_CHARS {
        return Err(tool_err(&format!(
            "Memory file would exceed {MAX_FILE_CHARS} chars limit. Remove old entries first."
        )));
    }

    // Check for duplicate entries
    if existing.contains(content) {
        return Err(tool_err("Duplicate: this exact content already exists in memory"));
    }

    if !existing.is_empty() && !existing.ends_with('\n') {
        existing.push_str(ENTRY_SEPARATOR);
    } else if !existing.is_empty() {
        existing.push_str(&ENTRY_SEPARATOR[1..]); // skip leading \n since existing ends with \n
    }
    existing.push_str(content);

    atomic_write(path, &existing)?;
    Ok(format!("Added entry to {}", path.display()))
}

fn replace_entry(path: &PathBuf, old_text: &str, new_text: &str) -> Result<String> {
    let existing = read_file_or_empty(path);
    if !existing.contains(old_text) {
        return Err(tool_err(&format!(
            "Text not found in {}: '{}'",
            path.display(),
            &old_text[..char_boundary(old_text, 50)]
        )));
    }

    // Reject replace if old_text appears more than once (ambiguous).
    let match_count = existing.matches(old_text).count();
    if match_count > 1 {
        return Err(tool_err(&format!(
            "Ambiguous: '{old_text}' matches {match_count} locations. Be more specific."
        )));
    }

    let updated = existing.replacen(old_text, new_text, 1);
    atomic_write(path, &updated)?;
    Ok(format!("Replaced text in {}", path.display()))
}

fn remove_entry(path: &PathBuf, old_text: &str) -> Result<String> {
    let existing = read_file_or_empty(path);
    let entries: Vec<&str> = existing.split(ENTRY_SEPARATOR).collect();

    let filtered: Vec<&str> = entries
        .iter()
        .filter(|entry| !entry.contains(old_text))
        .copied()
        .collect();

    if filtered.len() == entries.len() {
        return Err(tool_err(&format!(
            "No entry containing '{}' found",
            &old_text[..char_boundary(old_text, 50)]
        )));
    }

    let result = filtered.join(ENTRY_SEPARATOR);
    atomic_write(path, result.trim())?;
    Ok(format!(
        "Removed {} entry/entries from {}",
        entries.len() - filtered.len(),
        path.display()
    ))
}

fn search_entries(path: &PathBuf, query: &str) -> Result<String> {
    let content = read_file_or_empty(path);
    if content.is_empty() {
        return Ok("No memories stored yet.".into());
    }

    let query_lower = query.to_lowercase();
    let entries: Vec<&str> = content.split(ENTRY_SEPARATOR).collect();
    let matches: Vec<&str> = entries
        .iter()
        .filter(|entry| entry.to_lowercase().contains(&query_lower))
        .copied()
        .collect();

    if matches.is_empty() {
        Ok(format!("No entries matching '{query}' found."))
    } else {
        Ok(format!(
            "{} match(es):\n{}",
            matches.len(),
            matches.join("\n---\n")
        ))
    }
}
