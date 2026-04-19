//! Todo tool: in-memory session task list for multi-step task tracking.
//!
//! Allows the agent to plan, track, and update tasks within a conversation.
//! State is per-session and lives in memory (reset on new session).

use crate::error::{IgentError, Result};
use crate::tools::registry::{Tool, ToolContext};
use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TodoItem {
    pub id: String,
    pub content: String,
    pub status: TodoStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum TodoStatus {
    Pending,
    InProgress,
    Completed,
    Cancelled,
}

impl std::fmt::Display for TodoStatus {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            TodoStatus::Pending => write!(f, "pending"),
            TodoStatus::InProgress => write!(f, "in_progress"),
            TodoStatus::Completed => write!(f, "completed"),
            TodoStatus::Cancelled => write!(f, "cancelled"),
        }
    }
}

#[derive(Debug, Default)]
pub struct TodoStore {
    items: Vec<TodoItem>,
}

impl TodoStore {
    pub fn new() -> Self {
        Self { items: Vec::new() }
    }

    pub fn reset(&mut self) {
        self.items.clear();
    }

    pub fn write(&mut self, items: Vec<TodoItem>, merge: bool) {
        let deduped = Self::dedupe_by_id(items);

        if !merge {
            self.items = deduped;
            return;
        }

        for new_item in deduped {
            if let Some(existing) = self.items.iter_mut().find(|i| i.id == new_item.id) {
                existing.content = new_item.content;
                existing.status = new_item.status;
            } else {
                self.items.push(new_item);
            }
        }
    }

    /// Collapse duplicate IDs, keeping the last occurrence (same as hermes-agent).
    fn dedupe_by_id(items: Vec<TodoItem>) -> Vec<TodoItem> {
        let mut last_index = std::collections::HashMap::new();
        for (i, item) in items.iter().enumerate() {
            last_index.insert(item.id.clone(), i);
        }
        let mut indices: Vec<usize> = last_index.into_values().collect();
        indices.sort();
        indices
            .into_iter()
            .map(|i| items[i].clone())
            .collect()
    }

    pub fn format_list(&self) -> String {
        if self.items.is_empty() {
            return "No tasks in the list.".to_string();
        }

        let mut out = String::new();
        let mut pending = 0u32;
        let mut in_progress = 0u32;
        let mut completed = 0u32;
        let mut cancelled = 0u32;

        for item in &self.items {
            let marker = match item.status {
                TodoStatus::Pending => "○",
                TodoStatus::InProgress => "◉",
                TodoStatus::Completed => "✓",
                TodoStatus::Cancelled => "✗",
            };
            out.push_str(&format!("{marker} [{}] {} ({})\n", item.id, item.content, item.status));
            match item.status {
                TodoStatus::Pending => pending += 1,
                TodoStatus::InProgress => in_progress += 1,
                TodoStatus::Completed => completed += 1,
                TodoStatus::Cancelled => cancelled += 1,
            }
        }

        out.push_str(&format!(
            "\nSummary: {} total | {} pending | {} in_progress | {} completed | {} cancelled",
            self.items.len(),
            pending,
            in_progress,
            completed,
            cancelled,
        ));

        out
    }
}

pub struct TodoTool {
    store: Arc<Mutex<TodoStore>>,
}

impl TodoTool {
    pub fn new(store: Arc<Mutex<TodoStore>>) -> Self {
        Self { store }
    }
}

#[async_trait]
impl Tool for TodoTool {
    fn name(&self) -> &str {
        "todo"
    }

    fn description(&self) -> &str {
        "Manage a task list for the current session. \
         Use to plan multi-step tasks, track progress, and stay organized. \
         Call without 'todos' to read the current list. \
         Call with 'todos' array to write/update tasks. \
         Valid statuses: pending, in_progress, completed, cancelled. \
         Set merge=true to update existing items by ID and append new ones, \
         or merge=false to replace the entire list."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "todos": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "properties": {
                            "id": { "type": "string" },
                            "content": { "type": "string" },
                            "status": { "type": "string", "enum": ["pending", "in_progress", "completed", "cancelled"] }
                        },
                        "required": ["id", "content", "status"]
                    },
                    "description": "Array of task items to write. Omit to read current list."
                },
                "merge": {
                    "type": "boolean",
                    "description": "If true, merge into existing list by ID. If false, replace entire list. Default: false"
                }
            }
        })
    }

    async fn execute(&self, args: serde_json::Value, _ctx: &ToolContext) -> Result<String> {
        let mut store = self.store.lock().map_err(|_| tool_err("Lock poisoned"))?;

        // Read mode: no todos provided
        if args.get("todos").is_none() || args["todos"].is_null() {
            return Ok(store.format_list());
        }

        // Write mode
        let todos_array = args["todos"]
            .as_array()
            .ok_or_else(|| tool_err("'todos' must be an array"))?;

        let mut items = Vec::new();
        for item_val in todos_array {
            let id = item_val["id"]
                .as_str()
                .ok_or_else(|| tool_err("Each todo item needs an 'id' string"))?
                .to_string();
            let content = item_val["content"]
                .as_str()
                .ok_or_else(|| tool_err("Each todo item needs a 'content' string"))?
                .to_string();
            let status_str = item_val["status"]
                .as_str()
                .ok_or_else(|| tool_err("Each todo item needs a 'status' string"))?;
            let status = match status_str {
                "pending" => TodoStatus::Pending,
                "in_progress" => TodoStatus::InProgress,
                "completed" => TodoStatus::Completed,
                "cancelled" => TodoStatus::Cancelled,
                other => {
                    return Err(tool_err(&format!(
                        "Invalid status '{other}'. Must be: pending, in_progress, completed, cancelled"
                    )));
                }
            };
            items.push(TodoItem { id, content, status });
        }

        let merge = args["merge"].as_bool().unwrap_or(false);
        store.write(items, merge);

        Ok(store.format_list())
    }
}

fn tool_err(msg: &str) -> IgentError {
    IgentError::ToolExecution {
        name: "todo".into(),
        message: msg.into(),
    }
}
