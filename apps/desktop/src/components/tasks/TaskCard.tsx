import { useState } from "react"
import { useTasksStore } from "@/stores/tasksStore"
import { toast } from "@/stores/toastStore"
import {
  CheckCircle2,
  ChevronDown,
  Clock,
  History,
  Loader2,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Repeat,
  Timer,
  Trash2,
  Zap,
} from "lucide-react"

import type { CronTask } from "@/types/task"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

import {
  formatCalendarDateTime,
  formatRelative,
  formatSchedule,
  isRecurring,
} from "./scheduleUtils"

interface TaskCardProps {
  task: CronTask
  onEdit: (task: CronTask) => void
}

const STATE_META: Record<
  CronTask["state"],
  { label: string; className: string }
> = {
  scheduled: {
    label: "已排程",
    className:
      "bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300",
  },
  running: {
    label: "执行中",
    className:
      "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
  },
  paused: {
    label: "已暂停",
    className:
      "bg-slate-100 text-slate-700 dark:bg-slate-900/60 dark:text-slate-300",
  },
  completed: {
    label: "已完成",
    className:
      "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
}

export function TaskCard({ task, onEdit }: TaskCardProps) {
  const runNow = useTasksStore((s) => s.runNow)
  const pauseTask = useTasksStore((s) => s.pauseTask)
  const resumeTask = useTasksStore((s) => s.resumeTask)
  const deleteTask = useTasksStore((s) => s.deleteTask)
  const runningIds = useTasksStore((s) => s.runningIds)
  const [expanded, setExpanded] = useState(false)

  const isRunning = runningIds.has(task.id) || task.state === "running"
  const stateMeta = STATE_META[task.state] ?? STATE_META.scheduled
  const recurring = isRecurring(task.schedule)
  const nextRel = formatRelative(task.nextRunAt)
  const lastRel = formatRelative(task.lastRunAt)

  const handleRunNow = async () => {
    try {
      await runNow(task.id)
      toast({ title: "任务已执行", description: task.name })
    } catch (err) {
      toast({
        title: "执行失败",
        description: String(err),
        variant: "destructive",
      })
    }
  }

  const handleToggleEnabled = async () => {
    try {
      if (task.enabled) {
        await pauseTask(task.id)
      } else {
        await resumeTask(task.id)
      }
    } catch (err) {
      toast({
        title: "操作失败",
        description: String(err),
        variant: "destructive",
      })
    }
  }

  const handleDelete = async () => {
    try {
      await deleteTask(task.id)
      toast({ title: "任务已删除", description: task.name })
    } catch (err) {
      toast({
        title: "删除失败",
        description: String(err),
        variant: "destructive",
      })
    }
  }

  return (
    <Collapsible
      open={expanded}
      onOpenChange={setExpanded}
      className={cn(
        "rounded-2xl border bg-card shadow-sm transition-all hover:shadow-md",
        isRunning && "ring-1 ring-primary/30"
      )}
    >
      <div className="flex items-start gap-3 p-4">
        <div
          className={cn(
            "mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground",
            recurring
              ? "bg-violet-100 text-violet-600 dark:bg-violet-950/60 dark:text-violet-300"
              : "bg-sky-100 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300"
          )}
        >
          {recurring ? <Repeat className="h-4 w-4" /> : <Timer className="h-4 w-4" />}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="truncate text-sm font-medium text-foreground">
              {task.name}
            </h3>
            <Badge
              variant="secondary"
              className={cn(
                "h-5 rounded-full px-1.5 text-[10px] font-medium",
                stateMeta.className
              )}
            >
              {stateMeta.label}
            </Badge>
            <span className="font-mono text-[10px] text-muted-foreground/70">
              {task.id}
            </span>
          </div>

          {task.description && (
            <p className="mt-1 truncate text-xs text-muted-foreground">
              {task.description}
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {formatSchedule(task.schedule)}
            </span>
            {task.nextRunAt && task.enabled && (
              <span className="inline-flex items-center gap-1">
                <Play className="h-3 w-3" />
                下次：{formatCalendarDateTime(new Date(task.nextRunAt))}
                {nextRel && (
                  <span className="text-muted-foreground/70">（{nextRel}）</span>
                )}
              </span>
            )}
            {task.lastRunAt && (
              <span className="inline-flex items-center gap-1">
                <History className="h-3 w-3" />
                上次：{lastRel}
                {task.lastStatus && (
                  <span
                    className={cn(
                      "ml-0.5",
                      task.lastStatus === "success"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    )}
                  >
                    · {task.lastStatus === "success" ? "成功" : "失败"}
                  </span>
                )}
              </span>
            )}
            {task.repeat.times ? (
              <span className="inline-flex items-center gap-1">
                <Repeat className="h-3 w-3" />
                {task.repeat.completed}/{task.repeat.times}
              </span>
            ) : (
              recurring && (
                <span className="inline-flex items-center gap-1">
                  <Repeat className="h-3 w-3" />
                  已执行 {task.repeat.completed} 次
                </span>
              )
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            onClick={handleRunNow}
            disabled={isRunning}
            className="h-8 rounded-full px-3 text-xs"
          >
            {isRunning ? (
              <Loader2 className="mr-1 h-3 w-3 animate-spin" />
            ) : (
              <Zap className="mr-1 h-3 w-3" />
            )}
            立即执行
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-full data-[state=open]:bg-muted"
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
                <span className="sr-only">更多</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44 rounded-xl">
              <DropdownMenuItem onClick={() => onEdit(task)}>
                <Pencil className="mr-2 h-3.5 w-3.5 text-muted-foreground/70" />
                编辑
              </DropdownMenuItem>
              <DropdownMenuItem onClick={handleToggleEnabled}>
                {task.enabled ? (
                  <>
                    <Pause className="mr-2 h-3.5 w-3.5 text-muted-foreground/70" />
                    暂停
                  </>
                ) : (
                  <>
                    <Play className="mr-2 h-3.5 w-3.5 text-muted-foreground/70" />
                    恢复
                  </>
                )}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setExpanded((v) => !v)}>
                <CheckCircle2 className="mr-2 h-3.5 w-3.5 text-muted-foreground/70" />
                {expanded ? "收起详情" : "查看详情"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={handleDelete}
                className="text-red-600 focus:text-red-600"
              >
                <Trash2 className="mr-2 h-3.5 w-3.5" />
                删除
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center justify-center gap-1 border-t py-1.5 text-[10px] text-muted-foreground/70 transition-colors hover:bg-muted/50"
        >
          <ChevronDown
            className={cn(
              "h-3 w-3 transition-transform",
              expanded && "rotate-180"
            )}
          />
          {expanded ? "收起" : "展开详情"}
        </button>
      </CollapsibleTrigger>

      <CollapsibleContent>
        <div className="space-y-3 border-t px-4 py-3">
          <section>
            <p className="mb-1 text-[11px] font-medium text-muted-foreground">
              任务要求
            </p>
            <p className="whitespace-pre-wrap rounded-lg bg-muted/50 px-3 py-2 text-xs leading-relaxed text-foreground/90">
              {task.prompt || "（无）"}
            </p>
          </section>

          {task.lastOutput && (
            <section>
              <p className="mb-1 text-[11px] font-medium text-muted-foreground">
                上次执行输出
              </p>
              <pre className="max-h-48 overflow-auto rounded-lg bg-muted/50 px-3 py-2 text-[11px] leading-relaxed text-foreground/90">
                {task.lastOutput}
              </pre>
            </section>
          )}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
