//! CronJob data model and persistence to `~/.igent/cron/jobs.json`.

use crate::bootstrap::paths::igent_cron_dir;
use crate::tools::util::atomic_write;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;

fn jobs_path() -> Result<PathBuf, String> {
    Ok(igent_cron_dir()?.join("jobs.json"))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CronJob {
    pub id: String,
    pub name: String,
    pub schedule: Schedule,
    pub prompt: String,
    pub enabled: bool,
    #[serde(default = "default_state")]
    pub state: String,
    pub next_run_at: Option<DateTime<Utc>>,
    pub last_run_at: Option<DateTime<Utc>>,
    pub last_status: Option<String>,
    /// Truncated final output / error message from the most recent run.
    /// Surfaced in the UI so users can inspect what the job produced.
    #[serde(default)]
    pub last_output: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub repeat: RepeatConfig,
    pub created_at: DateTime<Utc>,
}

fn default_state() -> String {
    "scheduled".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Schedule {
    Interval { seconds: u64 },
    Cron { expression: String },
    Once { at: DateTime<Utc> },
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RepeatConfig {
    pub times: Option<u64>,
    pub completed: u64,
}

/// Normalize a user-supplied cron expression to the 7-field format used by
/// the `cron` crate (seconds minutes hours day-of-month month day-of-week year).
///
/// Accepts standard 5-field ("m h dom mon dow"), 6-field ("s m h dom mon dow"),
/// or 7-field input. Returns the normalized 7-field string.
pub fn normalize_cron_expression(expr: &str) -> String {
    let parts: Vec<&str> = expr.split_whitespace().collect();
    match parts.len() {
        5 => format!("0 {} *", parts.join(" ")),
        6 => format!("{} *", parts.join(" ")),
        _ => expr.to_string(),
    }
}

impl CronJob {
    pub fn compute_next_run(&self, from: DateTime<Utc>) -> Option<DateTime<Utc>> {
        Self::next_run_for(&self.schedule, from)
    }

    pub fn next_run_for(schedule: &Schedule, from: DateTime<Utc>) -> Option<DateTime<Utc>> {
        match schedule {
            Schedule::Interval { seconds } => {
                Some(from + chrono::Duration::seconds(*seconds as i64))
            }
            Schedule::Cron { expression } => {
                use cron::Schedule as CronSchedule;
                use std::str::FromStr;
                let normalized = normalize_cron_expression(expression);
                if let Ok(schedule) = CronSchedule::from_str(&normalized) {
                    schedule.after(&from).next()
                } else {
                    None
                }
            }
            Schedule::Once { at } => {
                if *at > from {
                    Some(*at)
                } else {
                    None
                }
            }
        }
    }

    /// Project up to `limit` future occurrences of this schedule, up to `until`.
    /// Primarily used by the calendar view to render recurring jobs.
    pub fn upcoming_occurrences(
        schedule: &Schedule,
        from: DateTime<Utc>,
        until: DateTime<Utc>,
        limit: usize,
    ) -> Vec<DateTime<Utc>> {
        let mut out = Vec::new();
        if limit == 0 || from >= until {
            return out;
        }

        match schedule {
            Schedule::Once { at } => {
                if *at >= from && *at <= until {
                    out.push(*at);
                }
            }
            Schedule::Interval { seconds } => {
                if *seconds == 0 {
                    return out;
                }
                let step = chrono::Duration::seconds(*seconds as i64);
                let mut cur = from + step;
                while cur <= until && out.len() < limit {
                    out.push(cur);
                    cur = cur + step;
                }
            }
            Schedule::Cron { expression } => {
                use cron::Schedule as CronSchedule;
                use std::str::FromStr;
                let normalized = normalize_cron_expression(expression);
                if let Ok(sched) = CronSchedule::from_str(&normalized) {
                    for occ in sched.after(&from) {
                        if occ > until || out.len() >= limit {
                            break;
                        }
                        out.push(occ);
                    }
                }
            }
        }
        out
    }

    pub fn is_exhausted(&self) -> bool {
        if let Some(max) = self.repeat.times {
            self.repeat.completed >= max
        } else {
            false
        }
    }
}

pub struct JobStore {
    jobs: Mutex<HashMap<String, CronJob>>,
    /// IDs of jobs currently executing. Prevents the scheduler from
    /// re-dispatching the same long-running job when its next_run_at ticks
    /// again.
    running: Mutex<HashSet<String>>,
}

impl JobStore {
    pub fn new() -> Self {
        JobStore {
            jobs: Mutex::new(HashMap::new()),
            running: Mutex::new(HashSet::new()),
        }
    }

    /// Validate that a schedule will actually fire in the future.
    /// For Cron, ensures the expression parses and has upcoming occurrences.
    pub fn validate_schedule(schedule: &Schedule) -> Result<(), String> {
        match schedule {
            Schedule::Interval { seconds } => {
                if *seconds == 0 {
                    Err("interval seconds must be > 0".into())
                } else {
                    Ok(())
                }
            }
            Schedule::Cron { expression } => {
                use cron::Schedule as CronSchedule;
                use std::str::FromStr;
                let normalized = normalize_cron_expression(expression);
                let parsed = CronSchedule::from_str(&normalized)
                    .map_err(|e| format!("Invalid cron expression: {e}"))?;
                if parsed.upcoming(Utc).next().is_none() {
                    Err("Cron expression has no upcoming occurrences".into())
                } else {
                    Ok(())
                }
            }
            Schedule::Once { at } => {
                if *at <= Utc::now() {
                    Err("'once' schedule time is in the past".into())
                } else {
                    Ok(())
                }
            }
        }
    }

    pub fn mark_running(&self, id: &str) -> bool {
        if let Ok(mut set) = self.running.lock() {
            set.insert(id.to_string())
        } else {
            false
        }
    }

    pub fn unmark_running(&self, id: &str) {
        if let Ok(mut set) = self.running.lock() {
            set.remove(id);
        }
    }

    fn is_running(&self, id: &str) -> bool {
        self.running.lock().map(|s| s.contains(id)).unwrap_or(false)
    }

    pub fn load_from_disk(&self) -> Result<(), String> {
        let path = jobs_path()?;
        if !path.exists() {
            return Ok(());
        }
        let text = std::fs::read_to_string(&path).map_err(|e| format!("Read jobs: {e}"))?;
        let list: Vec<CronJob> = serde_json::from_str(&text).map_err(|e| format!("Parse jobs: {e}"))?;
        let mut map = self.jobs.lock().map_err(|e| e.to_string())?;
        map.clear();
        for job in list {
            map.insert(job.id.clone(), job);
        }
        Ok(())
    }

    fn save_to_disk(&self) -> Result<(), String> {
        // Clone owned data under the lock, then release before I/O.
        let list: Vec<CronJob> = {
            let map = self.jobs.lock().map_err(|e| e.to_string())?;
            map.values().cloned().collect()
        };

        let json = serde_json::to_string_pretty(&list).map_err(|e| e.to_string())?;

        let dir = igent_cron_dir()?;
        if !dir.exists() {
            std::fs::create_dir_all(&dir).map_err(|e| format!("Create cron dir: {e}"))?;
        }

        let path = jobs_path()?;
        atomic_write(&path, &json).map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn create_job(
        &self,
        name: &str,
        schedule: Schedule,
        prompt: &str,
        description: Option<String>,
        repeat: Option<RepeatConfig>,
    ) -> Result<CronJob, String> {
        Self::validate_schedule(&schedule)?;

        let now = Utc::now();
        let id = format!("cron_{}", &uuid::Uuid::new_v4().simple().to_string()[..8]);

        let mut job = CronJob {
            id: id.clone(),
            name: name.to_string(),
            schedule,
            prompt: prompt.to_string(),
            enabled: true,
            state: "scheduled".into(),
            next_run_at: None,
            last_run_at: None,
            last_status: None,
            last_output: None,
            description,
            repeat: repeat.unwrap_or_default(),
            created_at: now,
        };
        job.next_run_at = job.compute_next_run(now);
        if job.next_run_at.is_none() {
            return Err("Schedule did not produce a next run time".into());
        }

        let mut map = self.jobs.lock().map_err(|e| e.to_string())?;
        map.insert(id, job.clone());
        drop(map);
        self.save_to_disk()?;
        Ok(job)
    }

    pub fn get_job(&self, id: &str) -> Option<CronJob> {
        self.jobs.lock().ok()?.get(id).cloned()
    }

    pub fn list_jobs(&self) -> Vec<CronJob> {
        self.jobs.lock()
            .map(|m| m.values().cloned().collect())
            .unwrap_or_default()
    }

    pub fn update_job(&self, id: &str, updates: serde_json::Value) -> Result<CronJob, String> {
        let mut map = self.jobs.lock().map_err(|e| e.to_string())?;
        let job = map.get_mut(id).ok_or_else(|| format!("Job {id} not found"))?;

        if let Some(name) = updates["name"].as_str() {
            job.name = name.to_string();
        }
        if let Some(prompt) = updates["prompt"].as_str() {
            job.prompt = prompt.to_string();
        }
        if let Some(description) = updates.get("description") {
            if description.is_null() {
                job.description = None;
            } else if let Some(s) = description.as_str() {
                job.description = Some(s.to_string());
            }
        }
        if let Some(enabled) = updates["enabled"].as_bool() {
            job.enabled = enabled;
            job.state = if enabled { "scheduled".into() } else { "paused".into() };
        }
        if let Some(schedule) = updates.get("schedule") {
            let parsed: Schedule = serde_json::from_value(schedule.clone())
                .map_err(|e| format!("Invalid schedule: {e}"))?;
            Self::validate_schedule(&parsed)?;
            job.schedule = parsed;
            job.next_run_at = job.compute_next_run(Utc::now());
        }
        if let Some(repeat) = updates.get("repeat") {
            let parsed: RepeatConfig = serde_json::from_value(repeat.clone())
                .map_err(|e| format!("Invalid repeat config: {e}"))?;
            job.repeat = parsed;
        }

        let result = job.clone();
        drop(map);
        self.save_to_disk()?;
        Ok(result)
    }

    pub fn remove_job(&self, id: &str) -> Result<(), String> {
        let mut map = self.jobs.lock().map_err(|e| e.to_string())?;
        map.remove(id).ok_or_else(|| format!("Job {id} not found"))?;
        drop(map);
        self.save_to_disk()
    }

    pub fn pause_job(&self, id: &str) -> Result<CronJob, String> {
        let mut map = self.jobs.lock().map_err(|e| e.to_string())?;
        let job = map.get_mut(id).ok_or_else(|| format!("Job {id} not found"))?;
        job.enabled = false;
        job.state = "paused".into();
        let result = job.clone();
        drop(map);
        self.save_to_disk()?;
        Ok(result)
    }

    pub fn resume_job(&self, id: &str) -> Result<CronJob, String> {
        let mut map = self.jobs.lock().map_err(|e| e.to_string())?;
        let job = map.get_mut(id).ok_or_else(|| format!("Job {id} not found"))?;
        job.enabled = true;
        job.state = "scheduled".into();
        job.next_run_at = job.compute_next_run(Utc::now());
        let result = job.clone();
        drop(map);
        self.save_to_disk()?;
        Ok(result)
    }

    /// Schedule the job to run on the next scheduler tick by setting
    /// `next_run_at` to now. Keeps the existing schedule intact.
    pub fn trigger_job(&self, id: &str) -> Result<CronJob, String> {
        let mut map = self.jobs.lock().map_err(|e| e.to_string())?;
        let job = map.get_mut(id).ok_or_else(|| format!("Job {id} not found"))?;
        job.enabled = true;
        job.state = "scheduled".into();
        job.next_run_at = Some(Utc::now());
        let result = job.clone();
        drop(map);
        self.save_to_disk()?;
        Ok(result)
    }

    /// Mark a job's state as "running" in the persisted record without
    /// advancing next_run_at. The scheduler must separately call
    /// `mark_running` on the in-memory running set to prevent re-dispatch.
    pub fn mark_job_running_state(&self, id: &str) -> Result<(), String> {
        let mut map = self.jobs.lock().map_err(|e| e.to_string())?;
        let job = map.get_mut(id).ok_or_else(|| format!("Job {id} not found"))?;
        job.state = "running".into();
        drop(map);
        self.save_to_disk()
    }

    pub fn get_due_jobs(&self) -> Vec<CronJob> {
        let now = Utc::now();
        let jobs: Vec<CronJob> = match self.jobs.lock() {
            Ok(m) => m
                .values()
                .filter(|j| {
                    j.enabled
                        && !j.is_exhausted()
                        && j.next_run_at.map(|t| t <= now).unwrap_or(false)
                })
                .cloned()
                .collect(),
            Err(_) => return Vec::new(),
        };
        // Exclude jobs currently executing (prevents long-running job pile-up)
        jobs.into_iter().filter(|j| !self.is_running(&j.id)).collect()
    }

    /// Record a manual / ad-hoc run. Does NOT advance `next_run_at` or increment
    /// `repeat.completed` — the normal schedule continues untouched.
    pub fn mark_job_manual_run(
        &self,
        id: &str,
        status: &str,
        output: Option<String>,
    ) -> Result<(), String> {
        let mut map = self.jobs.lock().map_err(|e| e.to_string())?;
        let job = map.get_mut(id).ok_or_else(|| format!("Job {id} not found"))?;
        job.last_run_at = Some(Utc::now());
        job.last_status = Some(status.to_string());
        if let Some(o) = output {
            job.last_output = Some(o);
        }
        drop(map);
        self.save_to_disk()
    }

    /// Update last_output text (truncated by caller if needed).
    pub fn record_output(&self, id: &str, output: String) -> Result<(), String> {
        let mut map = self.jobs.lock().map_err(|e| e.to_string())?;
        let job = map.get_mut(id).ok_or_else(|| format!("Job {id} not found"))?;
        job.last_output = Some(output);
        drop(map);
        self.save_to_disk()
    }

    pub fn mark_job_completed(&self, id: &str, status: &str) -> Result<(), String> {
        let mut map = self.jobs.lock().map_err(|e| e.to_string())?;
        let job = map.get_mut(id).ok_or_else(|| format!("Job {id} not found"))?;
        let now = Utc::now();
        job.last_run_at = Some(now);
        job.last_status = Some(status.to_string());
        job.repeat.completed += 1;

        if job.is_exhausted() {
            job.enabled = false;
            job.state = "completed".into();
            job.next_run_at = None;
        } else if matches!(job.schedule, Schedule::Once { .. }) {
            job.enabled = false;
            job.state = "completed".into();
            job.next_run_at = None;
        } else {
            job.state = "scheduled".into();
            // Compute next run from the previous scheduled time (which was
            // <= now when we picked it up) so Interval jitter doesn't
            // accumulate. If the job ran longer than its interval the next
            // candidate will also be in the past, so re-anchor from `now`.
            let base = job.next_run_at.unwrap_or(now);
            let mut next = job.compute_next_run(base);
            if let Some(t) = next {
                if t <= now {
                    next = job.compute_next_run(now);
                }
            }
            job.next_run_at = next;
        }

        drop(map);
        self.save_to_disk()
    }
}
