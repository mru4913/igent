//! `cronjob` tool: CRUD for scheduled background tasks.
//!
//! Jobs are persisted to `~/.igent/cron/jobs.json` and executed by the
//! CronScheduler background task.

use crate::cron::jobs::{JobStore, RepeatConfig, Schedule};
use crate::error::{IgentError, Result};
use crate::tools::registry::{Tool, ToolContext};
use async_trait::async_trait;
use std::sync::Arc;

pub struct CronjobTool {
    store: Arc<JobStore>,
}

impl CronjobTool {
    pub fn new(store: Arc<JobStore>) -> Self {
        Self { store }
    }
}

#[async_trait]
impl Tool for CronjobTool {
    fn name(&self) -> &str {
        "cronjob"
    }

    fn description(&self) -> &str {
        "Create and manage scheduled background tasks. \
         Actions: 'create' (new job), 'list' (all jobs), 'get' (one job), \
         'update' (modify), 'delete' (remove), 'pause', 'resume', 'trigger' (run now). \
         Schedule types: interval (seconds), cron (expression), once (ISO datetime)."
    }

    fn parameters_schema(&self) -> serde_json::Value {
        serde_json::json!({
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["create", "list", "get", "update", "delete", "pause", "resume", "trigger"],
                    "description": "Action to perform"
                },
                "job_id": {
                    "type": "string",
                    "description": "Job ID (required for get/update/delete/pause/resume/trigger)"
                },
                "name": {
                    "type": "string",
                    "description": "Human-readable job name (for create/update)"
                },
                "schedule": {
                    "type": "object",
                    "description": "Schedule config: {kind:'interval', seconds:N} | {kind:'cron', expression:'...'} | {kind:'once', at:'ISO8601'}"
                },
                "prompt": {
                    "type": "string",
                    "description": "The prompt/instruction to execute on schedule"
                },
                "repeat_times": {
                    "type": "integer",
                    "description": "Max executions (null = unlimited)"
                }
            },
            "required": ["action"]
        })
    }

    fn requires_approval(&self) -> bool {
        true
    }

    async fn execute(&self, args: serde_json::Value, _ctx: &ToolContext) -> Result<String> {
        let action = args["action"]
            .as_str()
            .ok_or_else(|| tool_err("Missing required parameter: action"))?;

        let job_id = args["job_id"].as_str().unwrap_or("");

        let result: serde_json::Value = match action {
            "create" => {
                let name = args["name"].as_str()
                    .ok_or_else(|| tool_err("'name' required for create"))?;
                let prompt = args["prompt"].as_str()
                    .ok_or_else(|| tool_err("'prompt' required for create"))?;
                let schedule_val = args.get("schedule")
                    .ok_or_else(|| tool_err("'schedule' required for create"))?;
                let schedule: Schedule = serde_json::from_value(schedule_val.clone())
                    .map_err(|e| tool_err(&format!("Invalid schedule: {e}")))?;

                let repeat = args["repeat_times"]
                    .as_u64()
                    .map(|t| RepeatConfig { times: Some(t), completed: 0 });

                let description = args.get("description")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let job = self.store.create_job(name, schedule, prompt, description, repeat)
                    .map_err(|e| tool_err(&e))?;
                serde_json::to_value(&job).unwrap_or_default()
            }

            "list" => {
                let jobs = self.store.list_jobs();
                serde_json::json!({ "jobs": jobs })
            }

            "get" => {
                require_id(job_id, action)?;
                match self.store.get_job(job_id) {
                    Some(j) => serde_json::to_value(&j).unwrap_or_default(),
                    None => serde_json::json!({"error": format!("Job {job_id} not found")}),
                }
            }

            "update" => {
                require_id(job_id, action)?;
                let job = self.store.update_job(job_id, args.clone())
                    .map_err(|e| tool_err(&e))?;
                serde_json::to_value(&job).unwrap_or_default()
            }

            "delete" => {
                require_id(job_id, action)?;
                self.store.remove_job(job_id)
                    .map_err(|e| tool_err(&e))?;
                serde_json::json!({"status": "deleted", "job_id": job_id})
            }

            "pause" => {
                require_id(job_id, action)?;
                let job = self.store.pause_job(job_id)
                    .map_err(|e| tool_err(&e))?;
                serde_json::to_value(&job).unwrap_or_default()
            }

            "resume" => {
                require_id(job_id, action)?;
                let job = self.store.resume_job(job_id)
                    .map_err(|e| tool_err(&e))?;
                serde_json::to_value(&job).unwrap_or_default()
            }

            "trigger" => {
                require_id(job_id, action)?;
                let job = self.store.trigger_job(job_id)
                    .map_err(|e| tool_err(&e))?;
                serde_json::to_value(&job).unwrap_or_default()
            }

            _ => return Err(tool_err(&format!(
                "Unknown action: {action}. Use: create, list, get, update, delete, pause, resume, trigger"
            ))),
        };

        Ok(serde_json::to_string(&result).unwrap_or_default())
    }
}

fn require_id(id: &str, action: &str) -> Result<()> {
    if id.is_empty() {
        Err(tool_err(&format!("job_id required for '{action}'")))
    } else {
        Ok(())
    }
}

fn tool_err(msg: &str) -> IgentError {
    IgentError::ToolExecution {
        name: "cronjob".into(),
        message: msg.into(),
    }
}
