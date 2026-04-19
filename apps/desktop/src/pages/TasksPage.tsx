import { useMemo, useState } from "react"
import { useTasksStore } from "@/stores/tasksStore"
import { CalendarDays, LayoutList, Plus, Search } from "lucide-react"

import type { CronTask } from "@/types/task"
import { cn } from "@/lib/utils"
import { TaskCard } from "@/components/tasks/TaskCard"
import { TaskDialog } from "@/components/tasks/TaskDialog"
import { TasksCalendarView } from "@/components/tasks/TasksCalendarView"
import { TasksListView } from "@/components/tasks/TasksListView"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"

type ViewMode = "list" | "calendar"

export default function TasksPage() {
  const tasks = useTasksStore((s) => s.tasks)
  const error = useTasksStore((s) => s.error)

  const [mode, setMode] = useState<ViewMode>("calendar")
  const [query, setQuery] = useState("")
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingTask, setEditingTask] = useState<CronTask | null>(null)
  const [focusedTask, setFocusedTask] = useState<CronTask | null>(null)

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return tasks
    return tasks.filter((t) =>
      [t.name, t.description ?? "", t.prompt, t.id]
        .join(" ")
        .toLowerCase()
        .includes(q)
    )
  }, [tasks, query])

  const openCreate = () => {
    setEditingTask(null)
    setDialogOpen(true)
  }

  const openEdit = (task: CronTask) => {
    setEditingTask(task)
    setDialogOpen(true)
  }

  return (
    <div className="flex h-full flex-col bg-background">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex min-w-0 flex-col">
          <h2 className="text-sm font-semibold text-foreground">任务</h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="搜索任务…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-8 w-48 rounded-full border-none bg-muted/50 pl-8 text-xs focus-visible:ring-1"
            />
          </div>

          <ViewToggle mode={mode} onChange={setMode} />

          <Button size="sm" className="h-8 rounded-full" onClick={openCreate}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            新建任务
          </Button>
        </div>
      </header>

      {error && (
        <div className="border-b bg-destructive/10 px-4 py-2 text-xs text-destructive">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-hidden">
        {mode === "list" ? (
          <div className="h-full px-4 py-4">
            <TasksListView
              tasks={filtered}
              onEdit={openEdit}
              onSelect={(t) => setFocusedTask(t)}
            />
          </div>
        ) : (
          <div className="h-full px-4 py-4">
            <TasksCalendarView
              tasks={filtered}
              onSelectTask={(t) => setFocusedTask(t)}
            />
          </div>
        )}
      </div>

      <TaskDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        task={editingTask}
      />

      <Dialog
        open={!!focusedTask}
        onOpenChange={(open) => !open && setFocusedTask(null)}
      >
        <DialogContent className="max-w-xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-sm">任务详情</DialogTitle>
          </DialogHeader>
          {focusedTask && (
            <TaskCard
              task={focusedTask}
              onEdit={(t) => {
                setFocusedTask(null)
                openEdit(t)
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function ViewToggle({
  mode,
  onChange,
}: {
  mode: ViewMode
  onChange: (mode: ViewMode) => void
}) {
  return (
    <div className="inline-flex items-center rounded-full border bg-muted/30 p-0.5">
      {(
        [
          { value: "calendar", label: "日历", Icon: CalendarDays },
          { value: "list", label: "列表", Icon: LayoutList },
        ] as const
      ).map(({ value, label, Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => onChange(value)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium transition-all",
            mode === value
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          )}
        >
          <Icon className="h-3 w-3" />
          {label}
        </button>
      ))}
    </div>
  )
}
