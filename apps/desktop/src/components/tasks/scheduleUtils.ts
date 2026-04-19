import { format, formatDistanceToNow, isToday, isTomorrow } from "date-fns"

import type { Schedule, ScheduleKind } from "@/types/task"

export const SCHEDULE_KIND_LABEL: Record<ScheduleKind, string> = {
  once: "一次性",
  interval: "周期性",
  cron: "Cron 表达式",
}

/**
 * Human-friendly label for a schedule. Used in both list and calendar views.
 */
export function formatSchedule(schedule: Schedule): string {
  switch (schedule.kind) {
    case "once": {
      const d = new Date(schedule.at)
      if (Number.isNaN(d.getTime())) return "未知时间"
      return `一次性 · ${formatCalendarDateTime(d)}`
    }
    case "interval":
      return `每 ${humanizeSeconds(schedule.seconds)}`
    case "cron":
      return `Cron · ${schedule.expression}`
  }
}

export function humanizeSeconds(seconds: number): string {
  if (seconds % 86400 === 0 && seconds > 0) return `${seconds / 86400} 天`
  if (seconds % 3600 === 0 && seconds > 0) return `${seconds / 3600} 小时`
  if (seconds % 60 === 0 && seconds > 0) return `${seconds / 60} 分钟`
  return `${seconds} 秒`
}

export function formatCalendarDateTime(d: Date): string {
  if (isToday(d)) return `今天 ${format(d, "HH:mm")}`
  if (isTomorrow(d)) return `明天 ${format(d, "HH:mm")}`
  return format(d, "MM-dd HH:mm")
}

export function formatRelative(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return formatDistanceToNow(d, { addSuffix: true })
}

export function isRecurring(schedule: Schedule): boolean {
  return schedule.kind !== "once"
}

/** Compose a new schedule from form values. */
export function buildSchedule(input: {
  kind: ScheduleKind
  onceAt?: string
  intervalValue?: number
  intervalUnit?: "minute" | "hour" | "day"
  cronExpression?: string
}): Schedule | { error: string } {
  switch (input.kind) {
    case "once": {
      if (!input.onceAt) return { error: "请选择执行时间" }
      const d = new Date(input.onceAt)
      if (Number.isNaN(d.getTime())) return { error: "时间格式不正确" }
      if (d.getTime() <= Date.now()) return { error: "时间必须在未来" }
      return { kind: "once", at: d.toISOString() }
    }
    case "interval": {
      const v = input.intervalValue ?? 0
      if (!Number.isFinite(v) || v <= 0)
        return { error: "间隔必须是大于 0 的数字" }
      const multiplier =
        input.intervalUnit === "hour"
          ? 3600
          : input.intervalUnit === "day"
            ? 86400
            : 60
      return { kind: "interval", seconds: Math.floor(v * multiplier) }
    }
    case "cron": {
      const expr = (input.cronExpression ?? "").trim()
      if (!expr) return { error: "请输入 Cron 表达式" }
      return { kind: "cron", expression: expr }
    }
  }
}

/** Decompose a schedule into form values for editing. */
export function decomposeSchedule(schedule: Schedule): {
  kind: ScheduleKind
  onceAt: string
  intervalValue: number
  intervalUnit: "minute" | "hour" | "day"
  cronExpression: string
} {
  const base = {
    onceAt: "",
    intervalValue: 30,
    intervalUnit: "minute" as const,
    cronExpression: "",
  }
  if (schedule.kind === "once") {
    return {
      kind: "once",
      ...base,
      onceAt: toDatetimeLocalValue(new Date(schedule.at)),
    }
  }
  if (schedule.kind === "interval") {
    const s = schedule.seconds
    if (s % 86400 === 0) {
      return { kind: "interval", ...base, intervalValue: s / 86400, intervalUnit: "day" }
    }
    if (s % 3600 === 0) {
      return {
        kind: "interval",
        ...base,
        intervalValue: s / 3600,
        intervalUnit: "hour",
      }
    }
    return {
      kind: "interval",
      ...base,
      intervalValue: Math.max(1, Math.round(s / 60)),
      intervalUnit: "minute",
    }
  }
  return { kind: "cron", ...base, cronExpression: schedule.expression }
}

/** Convert a Date to a `<input type="datetime-local">` value in local time. */
export function toDatetimeLocalValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  )
}
