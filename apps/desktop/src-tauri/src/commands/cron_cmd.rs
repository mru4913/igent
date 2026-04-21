//! IPC commands for cron / scheduled-task management.
//!
//! Exposes a CRUD surface on top of `cron::jobs::JobStore`, plus
//! schedule preview and immediate-run helpers used by the Tasks UI.

use crate::cron::jobs::{CronJob, JobStore, RepeatConfig, Schedule};
use crate::cron::scheduler::{self, JobUpdatedPayload, CRON_JOB_UPDATED_EVENT};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tokio::sync::Notify;

/// Wrapper around the scheduler's wake-up `Notify` handle so we can poke
/// the loop the moment a new job is created or triggered.
pub struct SchedulerWaker(pub Arc<Notify>);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCronJobRequest {
    pub name: String,
    pub prompt: String,
    pub schedule: Schedule,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub repeat: Option<RepeatConfig>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCronJobRequest {
    pub id: String,
    pub updates: serde_json::Value,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OccurrencesResponse {
    pub occurrences: Vec<DateTime<Utc>>,
}

fn wake(waker: &State<'_, SchedulerWaker>) {
    waker.0.notify_one();
}

#[tauri::command]
pub fn cron_list_jobs(store: State<'_, Arc<JobStore>>) -> Result<Vec<CronJob>, String> {
    let mut jobs = store.list_jobs();
    // Deterministic ordering: upcoming first, then recently created.
    jobs.sort_by(|a, b| match (a.next_run_at, b.next_run_at) {
        (Some(x), Some(y)) => x.cmp(&y),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => b.created_at.cmp(&a.created_at),
    });
    Ok(jobs)
}

#[tauri::command]
pub fn cron_get_job(
    store: State<'_, Arc<JobStore>>,
    id: String,
) -> Result<Option<CronJob>, String> {
    Ok(store.get_job(&id))
}

#[tauri::command]
pub fn cron_create_job(
    store: State<'_, Arc<JobStore>>,
    waker: State<'_, SchedulerWaker>,
    request: CreateCronJobRequest,
) -> Result<CronJob, String> {
    let name = request.name.trim();
    if name.is_empty() {
        return Err("任务名称不能为空".into());
    }
    if request.prompt.trim().is_empty() {
        return Err("任务描述 / Prompt 不能为空".into());
    }
    let job = store.create_job(
        name,
        request.schedule,
        &request.prompt,
        request.description,
        request.repeat,
    )?;
    wake(&waker);
    Ok(job)
}

#[tauri::command]
pub fn cron_update_job(
    store: State<'_, Arc<JobStore>>,
    waker: State<'_, SchedulerWaker>,
    request: UpdateCronJobRequest,
) -> Result<CronJob, String> {
    let job = store.update_job(&request.id, request.updates)?;
    wake(&waker);
    Ok(job)
}

#[tauri::command]
pub fn cron_delete_job(
    store: State<'_, Arc<JobStore>>,
    id: String,
) -> Result<(), String> {
    store.remove_job(&id)
}

#[tauri::command]
pub fn cron_pause_job(
    store: State<'_, Arc<JobStore>>,
    id: String,
) -> Result<CronJob, String> {
    store.pause_job(&id)
}

#[tauri::command]
pub fn cron_resume_job(
    store: State<'_, Arc<JobStore>>,
    waker: State<'_, SchedulerWaker>,
    id: String,
) -> Result<CronJob, String> {
    let job = store.resume_job(&id)?;
    wake(&waker);
    Ok(job)
}

/// Trigger a job: set `next_run_at` to now so the scheduler picks it up
/// on the next wake. Returns the updated job.
#[tauri::command]
pub fn cron_trigger_job(
    store: State<'_, Arc<JobStore>>,
    waker: State<'_, SchedulerWaker>,
    id: String,
) -> Result<CronJob, String> {
    let job = store.trigger_job(&id)?;
    wake(&waker);
    Ok(job)
}

/// Run a job immediately in an ad-hoc session. Does not affect the normal
/// schedule. Emits `cron://job-updated` on completion. Blocks until the
/// job finishes (or errors out) and returns the captured output.
#[tauri::command]
pub async fn cron_run_now(
    app: AppHandle,
    store: State<'_, Arc<JobStore>>,
    id: String,
) -> Result<String, String> {
    let job = store
        .get_job(&id)
        .ok_or_else(|| format!("Job {id} not found"))?;

    // Optimistic state update so the UI can render a running indicator.
    let _ = store.mark_job_running_state(&id);
    let _ = app.emit(
        CRON_JOB_UPDATED_EVENT,
        JobUpdatedPayload {
            job_id: id.clone(),
            status: "running".into(),
            manual: true,
        },
    );

    scheduler::run_once_manual(store.inner().clone(), Some(app.clone()), job).await
}

#[tauri::command]
pub fn cron_preview_occurrences(
    schedule: Schedule,
    until_days: Option<u32>,
    limit: Option<usize>,
) -> Result<OccurrencesResponse, String> {
    JobStore::validate_schedule(&schedule)?;
    let from = Utc::now();
    let span = chrono::Duration::days(until_days.unwrap_or(7) as i64);
    let until = from + span;
    let limit = limit.unwrap_or(10).min(200);
    let occurrences = CronJob::upcoming_occurrences(&schedule, from, until, limit);
    Ok(OccurrencesResponse { occurrences })
}

#[tauri::command]
pub fn cron_occurrences_for_job(
    store: State<'_, Arc<JobStore>>,
    id: String,
    until_iso: String,
    limit: Option<usize>,
) -> Result<OccurrencesResponse, String> {
    let job = store
        .get_job(&id)
        .ok_or_else(|| format!("Job {id} not found"))?;
    let until = DateTime::parse_from_rfc3339(&until_iso)
        .map_err(|e| format!("Invalid until timestamp: {e}"))?
        .with_timezone(&Utc);
    let from = Utc::now();
    // Respect the repeat limit: never project more than the remaining runs
    // so the calendar doesn't paint endless occurrences for limited jobs.
    let remaining_cap: Option<usize> = job.repeat.times.map(|t| {
        (t as i64 - job.repeat.completed as i64).max(0) as usize
    });
    let raw_limit = limit.unwrap_or(64).min(500);
    let effective_limit = match remaining_cap {
        Some(cap) => raw_limit.min(cap),
        None => raw_limit,
    };

    let mut occurrences = Vec::new();
    if effective_limit == 0 {
        return Ok(OccurrencesResponse { occurrences });
    }
    if let Some(next) = job.next_run_at {
        if next >= from && next <= until {
            occurrences.push(next);
        }
    }
    let base = job.next_run_at.unwrap_or(from);
    let remaining_slots = effective_limit.saturating_sub(occurrences.len());
    if remaining_slots > 0 {
        occurrences.extend(CronJob::upcoming_occurrences(
            &job.schedule,
            base,
            until,
            remaining_slots,
        ));
    }
    occurrences.truncate(effective_limit);
    Ok(OccurrencesResponse { occurrences })
}
