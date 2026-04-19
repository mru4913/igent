// Mirrors the Rust `CronJob` / `Schedule` types in
// apps/desktop/src-tauri/src/cron/jobs.rs. Kept in sync manually.

export type ScheduleKind = "once" | "interval" | "cron"

export type Schedule =
  | { kind: "once"; at: string }
  | { kind: "interval"; seconds: number }
  | { kind: "cron"; expression: string }

export type TaskState = "scheduled" | "running" | "paused" | "completed"

export type TaskStatus = "success" | "failed" | "running" | null

export interface RepeatConfig {
  /** `null` or `undefined` means repeat forever. */
  times?: number | null
  completed: number
}

export interface CronTask {
  id: string
  name: string
  prompt: string
  description?: string | null
  schedule: Schedule
  enabled: boolean
  state: TaskState
  nextRunAt?: string | null
  lastRunAt?: string | null
  lastStatus?: string | null
  lastOutput?: string | null
  repeat: RepeatConfig
  createdAt: string
}

export interface CronOccurrencesResponse {
  occurrences: string[]
}

/** Event payload emitted on `cron://job-updated`. */
export interface CronJobUpdatedEvent {
  jobId: string
  status: string
  manual: boolean
}
