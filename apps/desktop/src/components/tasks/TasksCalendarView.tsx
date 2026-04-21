import { useEffect, useMemo, useState } from "react"
import { useTasksStore } from "@/stores/tasksStore"
import {
  addMonths,
  addYears,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns"
import {
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Repeat,
  Timer,
} from "lucide-react"

import type { CronTask } from "@/types/task"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip"

import { formatSchedule, isRecurring } from "./scheduleUtils"

const WEEK_DAYS = ["一", "二", "三", "四", "五", "六", "日"]

interface TasksCalendarViewProps {
  tasks: CronTask[]
  onSelectTask: (task: CronTask) => void
}

interface DayOccurrence {
  task: CronTask
  at: Date
}

export function TasksCalendarView({
  tasks,
  onSelectTask,
}: TasksCalendarViewProps) {
  const [cursor, setCursor] = useState(() => startOfDay(new Date()))
  const occurrencesForJob = useTasksStore((s) => s.occurrencesForJob)
  const [projected, setProjected] = useState<Record<string, string[]>>({})

  // Compute visible 6-week grid for the cursor month.
  const visibleRange = useMemo(() => {
    const monthStart = startOfMonth(cursor)
    const monthEnd = endOfMonth(cursor)
    const start = startOfWeek(monthStart, { weekStartsOn: 1 })
    const end = endOfWeek(monthEnd, { weekStartsOn: 1 })
    const days: Date[] = []
    const cur = new Date(start)
    while (cur <= end) {
      days.push(new Date(cur))
      cur.setDate(cur.getDate() + 1)
    }
    return { start, end, days }
  }, [cursor])

  // Fetch projected occurrences for recurring jobs within the visible range.
  useEffect(() => {
    let cancelled = false
    const until = visibleRange.end.toISOString()
    const tasksToProject = tasks.filter(
      (t) => t.enabled && isRecurring(t.schedule)
    )
    Promise.all(
      tasksToProject.map(async (t) => {
        try {
          const occ = await occurrencesForJob(t.id, until, 80)
          return [t.id, occ] as const
        } catch {
          return [t.id, [] as string[]] as const
        }
      })
    ).then((entries) => {
      if (cancelled) return
      const next: Record<string, string[]> = {}
      for (const [id, occ] of entries) next[id] = occ
      setProjected(next)
    })
    return () => {
      cancelled = true
    }
  }, [tasks, visibleRange.end, occurrencesForJob])

  // Merge all occurrences: one-shot jobs use `nextRunAt`, recurring jobs use projection.
  const occurrencesByDay = useMemo(() => {
    const map = new Map<string, DayOccurrence[]>()
    for (const t of tasks) {
      if (!isRecurring(t.schedule)) {
        if (t.nextRunAt) {
          const d = new Date(t.nextRunAt)
          pushOccurrence(map, d, { task: t, at: d })
        }
        continue
      }
      const isos = projected[t.id] ?? []
      for (const iso of isos) {
        const d = new Date(iso)
        pushOccurrence(map, d, { task: t, at: d })
      }
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.at.getTime() - b.at.getTime())
    }
    return map
  }, [tasks, projected])

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-center justify-between px-1">
        <h3 className="text-sm font-semibold">
          {format(cursor, "yyyy 年 M 月")}
        </h3>
        <div className="flex items-center gap-1">
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 rounded-full"
                  onClick={() => setCursor((c) => addYears(c, -1))}
                >
                  <ChevronsLeft className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-[11px]">上一年</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 rounded-full"
                  onClick={() => setCursor((c) => addMonths(c, -1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-[11px]">上一月</TooltipContent>
            </Tooltip>
            <Button
              variant="outline"
              size="sm"
              className="h-7 rounded-full px-3 text-xs"
              onClick={() => setCursor(startOfDay(new Date()))}
            >
              今天
            </Button>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 rounded-full"
                  onClick={() => setCursor((c) => addMonths(c, 1))}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-[11px]">下一月</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 rounded-full"
                  onClick={() => setCursor((c) => addYears(c, 1))}
                >
                  <ChevronsRight className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="text-[11px]">下一年</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </div>

      <div className="flex-1 overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="grid grid-cols-7 border-b bg-muted/40 text-[11px] font-medium text-muted-foreground">
          {WEEK_DAYS.map((w) => (
            <div key={w} className="px-2 py-1.5 text-center">
              {w}
            </div>
          ))}
        </div>
        <div className="grid h-[calc(100%-30px)] grid-cols-7 grid-rows-6">
          {visibleRange.days.map((day) => {
            const key = day.toDateString()
            const occ = occurrencesByDay.get(key) ?? []
            const inMonth = isSameMonth(day, cursor)
            const today = isSameDay(day, new Date())
            return (
              <DayCell
                key={key}
                day={day}
                occurrences={occ}
                inMonth={inMonth}
                today={today}
                onSelectTask={onSelectTask}
              />
            )
          })}
        </div>
      </div>
    </div>
  )
}

function pushOccurrence(
  map: Map<string, DayOccurrence[]>,
  d: Date,
  entry: DayOccurrence
) {
  const key = d.toDateString()
  const list = map.get(key)
  if (list) list.push(entry)
  else map.set(key, [entry])
}

function DayCell({
  day,
  occurrences,
  inMonth,
  today,
  onSelectTask,
}: {
  day: Date
  occurrences: DayOccurrence[]
  inMonth: boolean
  today: boolean
  onSelectTask: (task: CronTask) => void
}) {
  const max = 3
  const extra = occurrences.length - max

  return (
    <div
      className={cn(
        "flex min-h-0 flex-col gap-1 overflow-hidden border-b border-r p-1.5 text-xs last:border-r-0",
        !inMonth && "bg-muted/20 text-muted-foreground/60"
      )}
    >
      <div className="flex items-center justify-between">
        <span
          className={cn(
            "flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-medium",
            today && "bg-primary text-primary-foreground"
          )}
        >
          {day.getDate()}
        </span>
        {occurrences.length > 0 && (
          <span className="text-[9px] text-muted-foreground">
            {occurrences.length}
          </span>
        )}
      </div>
      <div className="flex min-h-0 flex-col gap-0.5 overflow-hidden">
        {occurrences.slice(0, max).map((occ, i) => (
          <OccurrenceChip
            key={`${occ.task.id}-${occ.at.toISOString()}-${i}`}
            occurrence={occ}
            onClick={() => onSelectTask(occ.task)}
          />
        ))}
        {extra > 0 && (
          <div className="px-1 text-[9px] text-muted-foreground">
            +{extra} 个
          </div>
        )}
      </div>
      {occurrences.length === 0 && inMonth && (
        <div className="flex flex-1 items-end justify-end opacity-0">
          <CalendarClock className="h-3 w-3" />
        </div>
      )}
    </div>
  )
}

function OccurrenceChip({
  occurrence,
  onClick,
}: {
  occurrence: DayOccurrence
  onClick: () => void
}) {
  const recurring = isRecurring(occurrence.task.schedule)
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onClick}
            className={cn(
              "group flex w-full items-center gap-1 rounded-md px-1.5 py-0.5 text-left transition-colors",
              recurring
                ? "bg-violet-100 text-violet-700 hover:bg-violet-200 dark:bg-violet-950/50 dark:text-violet-200 dark:hover:bg-violet-900/60"
                : "bg-sky-100 text-sky-700 hover:bg-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:hover:bg-sky-900/60"
            )}
          >
            {recurring ? (
              <Repeat className="h-2.5 w-2.5 shrink-0" />
            ) : (
              <Timer className="h-2.5 w-2.5 shrink-0" />
            )}
            <span className="truncate text-[10px] font-medium">
              {format(occurrence.at, "HH:mm")} {occurrence.task.name}
            </span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-xs">
          <div className="font-medium">{occurrence.task.name}</div>
          <div className="text-muted-foreground">
            {formatSchedule(occurrence.task.schedule)}
          </div>
          <div className="text-muted-foreground">
            {format(occurrence.at, "yyyy-MM-dd HH:mm")}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
