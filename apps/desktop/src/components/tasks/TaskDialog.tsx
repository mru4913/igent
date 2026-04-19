import { useEffect, useMemo, useState } from "react"
import { useTasksStore } from "@/stores/tasksStore"
import { toast } from "@/stores/toastStore"
import { Loader2, Sparkles } from "lucide-react"

import type { CronTask, Schedule, ScheduleKind } from "@/types/task"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"

import {
  buildSchedule,
  decomposeSchedule,
  formatCalendarDateTime,
  toDatetimeLocalValue,
} from "./scheduleUtils"

interface TaskDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  task?: CronTask | null
}

interface FormState {
  name: string
  description: string
  prompt: string
  kind: ScheduleKind
  onceAt: string
  intervalValue: number
  intervalUnit: "minute" | "hour" | "day"
  cronExpression: string
  repeatMode: "forever" | "limited"
  repeatTimes: number
}

const emptyForm = (): FormState => ({
  name: "",
  description: "",
  prompt: "",
  kind: "once",
  onceAt: toDatetimeLocalValue(new Date(Date.now() + 60 * 60 * 1000)),
  intervalValue: 30,
  intervalUnit: "minute",
  cronExpression: "0 9 * * *",
  repeatMode: "forever",
  repeatTimes: 1,
})

const CRON_EXAMPLES: Array<{ label: string; expr: string }> = [
  { label: "每天 09:00", expr: "0 9 * * *" },
  { label: "每小时整点", expr: "0 * * * *" },
  { label: "工作日 18:00", expr: "0 18 * * 1-5" },
  { label: "每月 1 号 00:00", expr: "0 0 1 * *" },
]

export function TaskDialog({ open, onOpenChange, task }: TaskDialogProps) {
  const createTask = useTasksStore((s) => s.createTask)
  const updateTask = useTasksStore((s) => s.updateTask)
  const previewOccurrences = useTasksStore((s) => s.previewOccurrences)

  const [form, setForm] = useState<FormState>(emptyForm)
  const [submitting, setSubmitting] = useState(false)
  const [preview, setPreview] = useState<string[]>([])
  const [previewError, setPreviewError] = useState<string | null>(null)

  const isEdit = !!task

  useEffect(() => {
    if (!open) return
    if (task) {
      const s = decomposeSchedule(task.schedule)
      setForm({
        name: task.name,
        description: task.description ?? "",
        prompt: task.prompt,
        kind: s.kind,
        onceAt: s.onceAt || toDatetimeLocalValue(new Date(Date.now() + 3600_000)),
        intervalValue: s.intervalValue,
        intervalUnit: s.intervalUnit,
        cronExpression: s.cronExpression || "0 9 * * *",
        repeatMode:
          task.repeat.times && task.repeat.times > 0 ? "limited" : "forever",
        repeatTimes: task.repeat.times ?? 1,
      })
    } else {
      setForm(emptyForm())
    }
    setPreview([])
    setPreviewError(null)
  }, [open, task])

  const currentSchedule = useMemo<Schedule | { error: string }>(() => {
    return buildSchedule({
      kind: form.kind,
      onceAt: form.onceAt,
      intervalValue: Number(form.intervalValue),
      intervalUnit: form.intervalUnit,
      cronExpression: form.cronExpression,
    })
  }, [
    form.kind,
    form.onceAt,
    form.intervalValue,
    form.intervalUnit,
    form.cronExpression,
  ])

  // Debounced preview of upcoming occurrences so users see what they'll build.
  useEffect(() => {
    if (!open) return
    if ("error" in currentSchedule) {
      setPreview([])
      setPreviewError(null)
      return
    }
    let cancelled = false
    const t = setTimeout(async () => {
      try {
        const occ = await previewOccurrences(currentSchedule, 30, 5)
        if (!cancelled) {
          setPreview(occ)
          setPreviewError(null)
        }
      } catch (err) {
        if (!cancelled) {
          setPreview([])
          setPreviewError(String(err))
        }
      }
    }, 200)
    return () => {
      cancelled = true
      clearTimeout(t)
    }
  }, [open, currentSchedule, previewOccurrences])

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }))

  const canSubmit =
    form.name.trim().length > 0 &&
    form.prompt.trim().length > 0 &&
    !("error" in currentSchedule)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if ("error" in currentSchedule) {
      toast({ title: "调度无效", description: currentSchedule.error, variant: "destructive" })
      return
    }
    if (!canSubmit) return

    setSubmitting(true)
    try {
      const repeat =
        form.repeatMode === "forever"
          ? null
          : {
              times: Math.max(1, Math.floor(form.repeatTimes)),
              completed: task?.repeat.completed ?? 0,
            }

      if (isEdit && task) {
        await updateTask({
          id: task.id,
          name: form.name.trim(),
          description: form.description.trim() || null,
          prompt: form.prompt.trim(),
          schedule: currentSchedule,
          repeat: repeat ?? { times: null, completed: task.repeat.completed },
        })
        toast({ title: "任务已更新", description: form.name })
      } else {
        await createTask({
          name: form.name.trim(),
          description: form.description.trim() || null,
          prompt: form.prompt.trim(),
          schedule: currentSchedule,
          repeat,
        })
        toast({ title: "任务已创建", description: form.name })
      }
      onOpenChange(false)
    } catch (err) {
      toast({
        title: isEdit ? "更新失败" : "创建失败",
        description: String(err),
        variant: "destructive",
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl rounded-2xl p-0">
        <ScrollArea className="max-h-[85vh]">
          <form onSubmit={handleSubmit} className="flex flex-col">
            <DialogHeader className="space-y-1 px-6 pb-2 pt-6">
              <DialogTitle className="text-lg">
                {isEdit ? "编辑定时任务" : "新建定时任务"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                定时任务会在到达执行时间后作为独立会话运行，并把结果记录到任务详情。
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-5 px-6 pb-5 pt-4">
              <div className="space-y-2">
                <Label htmlFor="task-name">任务名称</Label>
                <Input
                  id="task-name"
                  placeholder="例如：每日晨报"
                  value={form.name}
                  onChange={(e) => setField("name", e.target.value)}
                  autoFocus={!isEdit}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="task-desc">任务描述（可选）</Label>
                <Input
                  id="task-desc"
                  placeholder="一句话描述这个任务的目的"
                  value={form.description}
                  onChange={(e) => setField("description", e.target.value)}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="task-prompt">任务要求 / Prompt</Label>
                <Textarea
                  id="task-prompt"
                  placeholder="到达执行时间时，Agent 需要完成的具体任务…"
                  rows={4}
                  value={form.prompt}
                  onChange={(e) => setField("prompt", e.target.value)}
                  className="resize-none text-sm leading-relaxed"
                />
              </div>

              <div className="space-y-3 rounded-xl border bg-muted/30 p-4">
                <Label className="text-sm font-medium">执行方式</Label>
                <RadioGroup
                  value={form.kind}
                  onValueChange={(v) => setField("kind", v as ScheduleKind)}
                  className="flex flex-wrap gap-2"
                >
                  {(
                    [
                      { value: "once", label: "一次性" },
                      { value: "interval", label: "每隔一段时间" },
                      { value: "cron", label: "Cron 表达式" },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.value}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition-colors",
                        form.kind === opt.value
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background hover:bg-accent"
                      )}
                    >
                      <RadioGroupItem value={opt.value} className="h-3 w-3" />
                      {opt.label}
                    </label>
                  ))}
                </RadioGroup>

                {form.kind === "once" && (
                  <div className="space-y-1.5">
                    <Label htmlFor="once-at" className="text-xs text-muted-foreground">
                      执行时间
                    </Label>
                    <Input
                      id="once-at"
                      type="datetime-local"
                      value={form.onceAt}
                      onChange={(e) => setField("onceAt", e.target.value)}
                    />
                  </div>
                )}

                {form.kind === "interval" && (
                  <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1.5">
                      <Label htmlFor="interval-value" className="text-xs text-muted-foreground">
                        每隔
                      </Label>
                      <Input
                        id="interval-value"
                        type="number"
                        min={1}
                        value={form.intervalValue}
                        onChange={(e) =>
                          setField("intervalValue", Number(e.target.value))
                        }
                      />
                    </div>
                    <div className="w-32 space-y-1.5">
                      <Label className="text-xs text-muted-foreground">单位</Label>
                      <Select
                        value={form.intervalUnit}
                        onValueChange={(v) =>
                          setField("intervalUnit", v as "minute" | "hour" | "day")
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="minute">分钟</SelectItem>
                          <SelectItem value="hour">小时</SelectItem>
                          <SelectItem value="day">天</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                {form.kind === "cron" && (
                  <div className="space-y-2">
                    <Label htmlFor="cron-expr" className="text-xs text-muted-foreground">
                      Cron 表达式（支持 5/6/7 字段）
                    </Label>
                    <Input
                      id="cron-expr"
                      placeholder="0 9 * * *"
                      value={form.cronExpression}
                      onChange={(e) => setField("cronExpression", e.target.value)}
                      className="font-mono"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {CRON_EXAMPLES.map((ex) => (
                        <button
                          key={ex.expr}
                          type="button"
                          onClick={() => setField("cronExpression", ex.expr)}
                          className="rounded-full border px-2.5 py-0.5 text-[10px] text-muted-foreground hover:border-primary hover:text-primary"
                        >
                          {ex.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {form.kind !== "once" && (
                <div className="space-y-2">
                  <Label className="text-sm font-medium">重复次数</Label>
                  <div className="flex items-center gap-3">
                    <RadioGroup
                      value={form.repeatMode}
                      onValueChange={(v) =>
                        setField("repeatMode", v as "forever" | "limited")
                      }
                      className="flex gap-2"
                    >
                      <label className="flex cursor-pointer items-center gap-2 text-xs">
                        <RadioGroupItem value="forever" className="h-3 w-3" />
                        永久
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 text-xs">
                        <RadioGroupItem value="limited" className="h-3 w-3" />
                        限定次数
                      </label>
                    </RadioGroup>
                    {form.repeatMode === "limited" && (
                      <Input
                        type="number"
                        min={1}
                        value={form.repeatTimes}
                        onChange={(e) =>
                          setField("repeatTimes", Number(e.target.value))
                        }
                        className="h-8 w-24"
                      />
                    )}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-dashed bg-background/50 p-3">
                <div className="mb-2 flex items-center gap-2 text-[11px] font-medium text-muted-foreground">
                  <Sparkles className="h-3 w-3" />
                  即将执行的时间
                </div>
                {"error" in currentSchedule ? (
                  <p className="text-xs text-destructive">
                    {currentSchedule.error}
                  </p>
                ) : previewError ? (
                  <p className="text-xs text-destructive">{previewError}</p>
                ) : preview.length === 0 ? (
                  <p className="text-xs text-muted-foreground">暂无预览</p>
                ) : (
                  <ul className="space-y-1 text-xs">
                    {preview.map((iso) => (
                      <li key={iso} className="text-muted-foreground">
                        · {formatCalendarDateTime(new Date(iso))}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <DialogFooter className="border-t bg-muted/30 px-6 py-3">
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
              >
                取消
              </Button>
              <Button type="submit" disabled={!canSubmit || submitting}>
                {submitting && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
                {isEdit ? "保存" : "创建任务"}
              </Button>
            </DialogFooter>
          </form>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}
