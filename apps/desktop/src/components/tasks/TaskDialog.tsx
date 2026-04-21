import { useEffect, useMemo, useState } from "react"
import { useTasksStore } from "@/stores/tasksStore"
import { toast } from "@/stores/toastStore"
import { format } from "date-fns"
import { zhCN } from "date-fns/locale"
import { CalendarIcon, Loader2, Sparkles } from "lucide-react"

import type { CronTask, Schedule, ScheduleKind } from "@/types/task"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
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
        prompt: task.prompt,
        kind: s.kind,
        onceAt:
          s.onceAt || toDatetimeLocalValue(new Date(Date.now() + 3600_000)),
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

  // Effective preview length: when the user picked "limited N" we should
  // never show more than the remaining runs (times - completed). For
  // "forever" (or once) keep the default window.
  const effectivePreviewLimit = useMemo(() => {
    if (form.kind === "once") return 1
    if (form.repeatMode !== "limited") return 5
    const remaining = Math.max(
      0,
      Math.floor(form.repeatTimes) - (task?.repeat.completed ?? 0)
    )
    return Math.min(5, Math.max(1, remaining))
  }, [form.kind, form.repeatMode, form.repeatTimes, task?.repeat.completed])

  // Choose a search horizon wide enough that `limit` occurrences can
  // actually fit. For interval we compute directly from seconds; for
  // cron we pick 10 years (cron iteration is lazy so this is cheap);
  // for once, a single-day window is enough.
  const previewUntilDays = useMemo(() => {
    if ("error" in currentSchedule) return 30
    switch (currentSchedule.kind) {
      case "once":
        return 30
      case "interval": {
        const secs = currentSchedule.seconds
        const needed = Math.ceil((secs * effectivePreviewLimit) / 86400) + 1
        return Math.max(7, Math.min(3650, needed))
      }
      case "cron":
        return 3650
    }
  }, [currentSchedule, effectivePreviewLimit])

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
        const occ = await previewOccurrences(
          currentSchedule,
          previewUntilDays,
          effectivePreviewLimit
        )
        if (!cancelled) {
          setPreview(occ.slice(0, effectivePreviewLimit))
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
  }, [
    open,
    currentSchedule,
    previewOccurrences,
    effectivePreviewLimit,
    previewUntilDays,
  ])

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }))

  // Switching back to "once" has no concept of repeat times; keep state tidy
  // so the next switch back to interval/cron defaults to "forever".
  const setKind = (kind: ScheduleKind) => {
    setForm((prev) => ({
      ...prev,
      kind,
      repeatMode: kind === "once" ? "forever" : prev.repeatMode,
    }))
  }

  const minCompleted = task?.repeat.completed ?? 0
  const repeatBelowCompleted =
    form.repeatMode === "limited" &&
    form.repeatTimes < Math.max(1, minCompleted)

  const canSubmit =
    form.name.trim().length > 0 &&
    form.prompt.trim().length > 0 &&
    !("error" in currentSchedule) &&
    !(
      form.repeatMode === "limited" &&
      (!Number.isFinite(form.repeatTimes) || form.repeatTimes < 1)
    )

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if ("error" in currentSchedule) {
      toast({
        title: "调度无效",
        description: currentSchedule.error,
        variant: "destructive",
      })
      return
    }
    if (!canSubmit) return

    setSubmitting(true)
    try {
      const repeat =
        form.repeatMode === "forever" || form.kind === "once"
          ? null
          : {
              times: Math.max(1, Math.floor(form.repeatTimes)),
              completed: task?.repeat.completed ?? 0,
            }

      if (isEdit && task) {
        await updateTask({
          id: task.id,
          name: form.name.trim(),
          description: null,
          prompt: form.prompt.trim(),
          schedule: currentSchedule,
          repeat: repeat ?? { times: null, completed: task.repeat.completed },
        })
        toast({ title: "任务已更新", description: form.name })
      } else {
        await createTask({
          name: form.name.trim(),
          description: null,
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
      <DialogContent className="max-w-xl rounded-2xl p-0">
        <ScrollArea className="max-h-[85vh]">
          <form onSubmit={handleSubmit} className="flex flex-col">
            <DialogHeader className="space-y-0.5 px-5 pb-1.5 pt-5">
              <DialogTitle className="text-[15px]">
                {isEdit ? "编辑定时任务" : "新建定时任务"}
              </DialogTitle>
              <DialogDescription className="text-[11px] leading-relaxed">
                定时任务会在到达执行时间后作为独立会话运行，并把结果记录到任务详情。
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 px-5 pb-4 pt-3">
              <div className="space-y-1.5">
                <Label htmlFor="task-name" className="text-xs">
                  任务名称
                </Label>
                <Input
                  id="task-name"
                  placeholder="例如：每日晨报"
                  value={form.name}
                  onChange={(e) => setField("name", e.target.value)}
                  autoFocus={!isEdit}
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="task-prompt" className="text-xs">
                  任务要求 / Prompt
                </Label>
                <Textarea
                  id="task-prompt"
                  placeholder="到达执行时间时，Agent 需要完成的具体任务…"
                  rows={4}
                  value={form.prompt}
                  onChange={(e) => setField("prompt", e.target.value)}
                  className="resize-none text-xs leading-relaxed"
                />
              </div>

              <div className="space-y-2.5 rounded-xl border bg-muted/30 p-3">
                <Label className="text-xs font-medium">执行方式</Label>
                <RadioGroup
                  value={form.kind}
                  onValueChange={(v) => setKind(v as ScheduleKind)}
                  className="flex flex-wrap gap-1.5"
                >
                  {(
                    [
                      { value: "once", label: "一次性" },
                      { value: "interval", label: "每隔一段时间" },
                      { value: "cron", label: "Cron 表达式" },
                    ] as const
                  ).map((opt) => {
                    const id = `kind-${opt.value}`
                    return (
                      <label
                        key={opt.value}
                        htmlFor={id}
                        className={cn(
                          "flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors",
                          form.kind === opt.value
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-background hover:bg-accent"
                        )}
                      >
                        <RadioGroupItem
                          id={id}
                          value={opt.value}
                          className="h-3 w-3"
                        />
                        {opt.label}
                      </label>
                    )
                  })}
                </RadioGroup>

                {form.kind === "once" && (
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">
                      执行时间
                    </Label>
                    <DateTimeField
                      value={form.onceAt}
                      onChange={(v) => setField("onceAt", v)}
                    />
                  </div>
                )}

                {form.kind === "interval" && (
                  <div className="flex items-end gap-2">
                    <div className="flex-1 space-y-1">
                      <Label
                        htmlFor="interval-value"
                        className="text-[11px] text-muted-foreground"
                      >
                        每隔
                      </Label>
                      <NumberField
                        id="interval-value"
                        value={form.intervalValue}
                        onChange={(v) => setField("intervalValue", v)}
                        min={1}
                        max={9999}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="w-28 space-y-1">
                      <Label className="text-[11px] text-muted-foreground">
                        单位
                      </Label>
                      <Select
                        value={form.intervalUnit}
                        onValueChange={(v) =>
                          setField(
                            "intervalUnit",
                            v as "minute" | "hour" | "day"
                          )
                        }
                      >
                        <SelectTrigger className="h-8 text-xs">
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
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="cron-expr"
                      className="text-[11px] text-muted-foreground"
                    >
                      Cron 表达式（支持 5/6/7 字段）
                    </Label>
                    <Input
                      id="cron-expr"
                      placeholder="0 9 * * *"
                      value={form.cronExpression}
                      onChange={(e) =>
                        setField("cronExpression", e.target.value)
                      }
                      className="h-8 font-mono text-xs"
                    />
                    <div className="flex flex-wrap gap-1">
                      {CRON_EXAMPLES.map((ex) => (
                        <button
                          key={ex.expr}
                          type="button"
                          onClick={() => setField("cronExpression", ex.expr)}
                          className="rounded-full border px-2 py-0.5 text-[10px] text-muted-foreground hover:border-primary hover:text-primary"
                        >
                          {ex.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {form.kind !== "once" && (
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">重复次数</Label>
                  <div className="flex items-center gap-3">
                    <RadioGroup
                      value={form.repeatMode}
                      onValueChange={(v) =>
                        setField("repeatMode", v as "forever" | "limited")
                      }
                      className="flex gap-3"
                    >
                      <label
                        htmlFor="repeat-forever"
                        className="flex cursor-pointer items-center gap-1.5 text-[11px]"
                      >
                        <RadioGroupItem
                          id="repeat-forever"
                          value="forever"
                          className="h-3 w-3"
                        />
                        永久
                      </label>
                      <label
                        htmlFor="repeat-limited"
                        className="flex cursor-pointer items-center gap-1.5 text-[11px]"
                      >
                        <RadioGroupItem
                          id="repeat-limited"
                          value="limited"
                          className="h-3 w-3"
                        />
                        限定次数
                      </label>
                    </RadioGroup>
                    {form.repeatMode === "limited" && (
                      <NumberField
                        value={form.repeatTimes}
                        onChange={(v) => setField("repeatTimes", v)}
                        min={Math.max(1, minCompleted)}
                        max={9999}
                        className="h-7 w-20 text-xs"
                      />
                    )}
                  </div>
                  {repeatBelowCompleted && (
                    <p className="text-[11px] text-destructive">
                      次数不能小于已完成次数（{minCompleted}）
                    </p>
                  )}
                </div>
              )}

              <div className="rounded-xl border border-dashed bg-background/50 p-3">
                <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <Sparkles className="h-3 w-3" />
                  即将执行的时间
                </div>
                {"error" in currentSchedule ? (
                  <p className="text-[11px] text-destructive">
                    {currentSchedule.error}
                  </p>
                ) : previewError ? (
                  <p className="text-[11px] text-destructive">{previewError}</p>
                ) : preview.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">暂无预览</p>
                ) : (
                  <ul className="space-y-0.5 text-[11px]">
                    {preview.map((iso) => (
                      <li key={iso} className="text-muted-foreground">
                        · {formatCalendarDateTime(new Date(iso))}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <DialogFooter className="border-t bg-muted/30 px-5 py-2.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
                className="h-8 text-xs"
              >
                取消
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={!canSubmit || submitting}
                className="h-8 text-xs"
              >
                {submitting && (
                  <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />
                )}
                {isEdit ? "保存" : "创建任务"}
              </Button>
            </DialogFooter>
          </form>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Buffered numeric input. Keeps a local string `draft` so the user can
 * freely clear / retype the value without the controlled `value` snapping
 * back to a default. Only valid numbers are committed while typing; on
 * blur, empty / invalid input falls back to `min` (or the current value),
 * and valid numbers are clamped to `[min, max]`.
 */
function NumberField({
  id,
  value,
  onChange,
  min,
  max,
  className,
}: {
  id?: string
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  className?: string
}) {
  const [draft, setDraft] = useState(() =>
    Number.isFinite(value) ? String(value) : ""
  )

  useEffect(() => {
    setDraft((prev) => {
      const parsed = parseFloat(prev)
      if (!Number.isNaN(parsed) && parsed === value) return prev
      return Number.isFinite(value) ? String(value) : ""
    })
  }, [value])

  const commit = () => {
    const raw = draft.trim()
    if (raw === "") {
      const fallback = typeof min === "number" ? min : value
      onChange(fallback)
      setDraft(String(fallback))
      return
    }
    const num = parseFloat(raw)
    if (Number.isNaN(num)) {
      setDraft(String(value))
      return
    }
    let clamped = num
    if (typeof min === "number") clamped = Math.max(min, clamped)
    if (typeof max === "number") clamped = Math.min(max, clamped)
    onChange(clamped)
    setDraft(String(clamped))
  }

  return (
    <Input
      id={id}
      type="number"
      inputMode="numeric"
      value={draft}
      min={min}
      max={max}
      onChange={(e) => {
        const raw = e.target.value
        setDraft(raw)
        if (raw.trim() === "") return
        const num = parseFloat(raw)
        if (!Number.isNaN(num)) onChange(num)
      }}
      onBlur={commit}
      className={className}
    />
  )
}

/**
 * Composite date + time picker that stores its value in the same
 * "YYYY-MM-DDTHH:mm" format `<input type="datetime-local">` produces,
 * so surrounding code (buildSchedule / preview / submit) doesn't change.
 *
 * - Date half: shadcn Popover + Calendar (react-day-picker), so the popup
 *   matches the rest of the UI – no native OS calendar.
 * - Time half: two shadcn Select dropdowns (hour / minute).
 */
function DateTimeField({
  value,
  onChange,
}: {
  value: string
  onChange: (next: string) => void
}) {
  const [datePart, timePart] = value.split("T")
  const [hh = "00", mm = "00"] = (timePart ?? "").split(":")

  const emit = (d: string, h: string, m: string) => {
    const safeDate =
      d || datePart || toDatetimeLocalValue(new Date()).split("T")[0]
    onChange(`${safeDate}T${h}:${m}`)
  }

  const selectedDate = useMemo(() => {
    if (!datePart) return undefined
    const [y, m, d] = datePart.split("-").map(Number)
    if (!y || !m || !d) return undefined
    return new Date(y, m - 1, d)
  }, [datePart])

  const hourOptions = Array.from({ length: 24 }, (_, i) =>
    String(i).padStart(2, "0")
  )
  const minuteOptions = Array.from({ length: 60 }, (_, i) =>
    String(i).padStart(2, "0")
  )

  const [dateOpen, setDateOpen] = useState(false)

  return (
    <div className="flex items-center gap-2">
      <Popover open={dateOpen} onOpenChange={setDateOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className={cn(
              "h-8 flex-1 justify-start gap-2 text-xs font-normal",
              !selectedDate && "text-muted-foreground"
            )}
          >
            <CalendarIcon className="h-3.5 w-3.5" />
            {selectedDate
              ? format(selectedDate, "yyyy 年 MM 月 dd 日 (EEE)", {
                  locale: zhCN,
                })
              : "选择日期"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={selectedDate}
            onSelect={(d) => {
              if (!d) return
              const iso = toDatetimeLocalValue(d).split("T")[0]
              emit(iso, hh, mm)
              setDateOpen(false)
            }}
            defaultMonth={selectedDate}
            disabled={{ before: new Date(new Date().setHours(0, 0, 0, 0)) }}
          />
        </PopoverContent>
      </Popover>
      <Select value={hh} onValueChange={(v) => emit(datePart ?? "", v, mm)}>
        <SelectTrigger className="h-8 w-[68px] text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-60">
          {hourOptions.map((h) => (
            <SelectItem key={h} value={h} className="text-xs">
              {h}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <span className="text-xs text-muted-foreground">:</span>
      <Select value={mm} onValueChange={(v) => emit(datePart ?? "", hh, v)}>
        <SelectTrigger className="h-8 w-[68px] text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-60">
          {minuteOptions.map((m) => (
            <SelectItem key={m} value={m} className="text-xs">
              {m}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
