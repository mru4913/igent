import * as React from "react"
import { useTasksStore } from "@/stores/tasksStore"
import { toast } from "@/stores/toastStore"
import {
  ArrowUpDown,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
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
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table"

import type { CronTask } from "@/types/task"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

import {
  formatCalendarDateTime,
  formatRelative,
  formatSchedule,
  isRecurring,
} from "./scheduleUtils"

interface TasksListViewProps {
  tasks: CronTask[]
  onEdit: (task: CronTask) => void
  onSelect?: (task: CronTask) => void
}

const STATE_META: Record<
  CronTask["state"],
  { label: string; className: string }
> = {
  scheduled: {
    label: "已排程",
    className:
      "bg-blue-100 text-blue-700 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-300",
  },
  running: {
    label: "执行中",
    className:
      "bg-amber-100 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300",
  },
  paused: {
    label: "已暂停",
    className:
      "bg-slate-100 text-slate-700 hover:bg-slate-100 dark:bg-slate-900/60 dark:text-slate-300",
  },
  completed: {
    label: "已完成",
    className:
      "bg-emerald-100 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300",
  },
}

export function TasksListView({
  tasks,
  onEdit,
  onSelect,
}: TasksListViewProps) {
  const [sorting, setSorting] = React.useState<SortingState>([
    { id: "createdAt", desc: true },
  ])

  const columns = React.useMemo<ColumnDef<CronTask>[]>(
    () => [
      {
        accessorKey: "name",
        header: ({ column }) => (
          <SortHeader column={column}>任务</SortHeader>
        ),
        cell: ({ row }) => <NameCell task={row.original} />,
        sortingFn: (a, b) =>
          a.original.name.localeCompare(b.original.name, "zh-Hans-CN"),
      },
      {
        accessorKey: "state",
        header: "状态",
        cell: ({ row }) => {
          const meta =
            STATE_META[row.original.state] ?? STATE_META.scheduled
          return (
            <Badge
              variant="secondary"
              className={cn(
                "h-5 rounded-full px-1.5 text-[10px] font-medium",
                meta.className
              )}
            >
              {meta.label}
            </Badge>
          )
        },
      },
      {
        id: "schedule",
        header: "调度",
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">
            {formatSchedule(row.original.schedule)}
          </span>
        ),
      },
      {
        accessorKey: "nextRunAt",
        header: ({ column }) => (
          <SortHeader column={column}>下次执行</SortHeader>
        ),
        cell: ({ row }) => {
          const t = row.original
          if (!t.nextRunAt || !t.enabled) {
            return <span className="text-xs text-muted-foreground/60">—</span>
          }
          const rel = formatRelative(t.nextRunAt)
          return (
            <div className="flex flex-col">
              <span className="text-xs text-foreground">
                {formatCalendarDateTime(new Date(t.nextRunAt))}
              </span>
              {rel && (
                <span className="text-[10px] text-muted-foreground/70">
                  {rel}
                </span>
              )}
            </div>
          )
        },
        sortingFn: (a, b) => {
          const av = a.original.nextRunAt
            ? new Date(a.original.nextRunAt).getTime()
            : Number.POSITIVE_INFINITY
          const bv = b.original.nextRunAt
            ? new Date(b.original.nextRunAt).getTime()
            : Number.POSITIVE_INFINITY
          return av - bv
        },
      },
      {
        accessorKey: "lastRunAt",
        header: ({ column }) => (
          <SortHeader column={column}>上次执行</SortHeader>
        ),
        cell: ({ row }) => {
          const t = row.original
          if (!t.lastRunAt) {
            return <span className="text-xs text-muted-foreground/60">—</span>
          }
          const rel = formatRelative(t.lastRunAt)
          return (
            <div className="flex flex-col">
              <span className="text-xs text-foreground">
                {rel ?? formatCalendarDateTime(new Date(t.lastRunAt))}
              </span>
              {t.lastStatus && (
                <span
                  className={cn(
                    "text-[10px]",
                    t.lastStatus === "success"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {t.lastStatus === "success" ? "成功" : "失败"}
                </span>
              )}
            </div>
          )
        },
        sortingFn: (a, b) => {
          const av = a.original.lastRunAt
            ? new Date(a.original.lastRunAt).getTime()
            : 0
          const bv = b.original.lastRunAt
            ? new Date(b.original.lastRunAt).getTime()
            : 0
          return av - bv
        },
      },
      {
        accessorKey: "createdAt",
        header: ({ column }) => (
          <SortHeader column={column}>创建时间</SortHeader>
        ),
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">
            {formatCalendarDateTime(new Date(row.original.createdAt))}
          </span>
        ),
        sortingFn: (a, b) =>
          new Date(a.original.createdAt).getTime() -
          new Date(b.original.createdAt).getTime(),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">操作</span>,
        cell: ({ row }) => (
          <ActionsCell task={row.original} onEdit={onEdit} />
        ),
        enableSorting: false,
      },
    ],
    [onEdit]
  )

  const table = useReactTable({
    data: tasks,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: {
      pagination: { pageSize: 10 },
    },
  })

  if (tasks.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 py-20 text-muted-foreground">
        <CalendarClock className="h-8 w-8 opacity-60" />
        <p className="text-sm">暂无任务</p>
        <p className="text-xs text-muted-foreground/70">
          点击右上角「新建任务」创建你的第一个任务
        </p>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex-1 overflow-auto rounded-2xl border bg-background shadow-sm">
        <Table>
          <TableHeader className="sticky top-0 z-10 bg-muted/40 backdrop-blur">
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id} className="border-b">
                {hg.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className="h-9 px-3 text-[11px] font-medium text-muted-foreground"
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext()
                        )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  className="cursor-pointer"
                  onClick={(e) => {
                    // Ignore clicks coming from the actions cell
                    const target = e.target as HTMLElement
                    if (target.closest("[data-row-actions]")) return
                    onSelect?.(row.original)
                  }}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id} className="px-3 py-2.5">
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext()
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="h-24 text-center text-xs text-muted-foreground"
                >
                  没有匹配的任务
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <Pagination
        pageIndex={table.getState().pagination.pageIndex}
        pageCount={table.getPageCount()}
        canPrev={table.getCanPreviousPage()}
        canNext={table.getCanNextPage()}
        totalRows={table.getFilteredRowModel().rows.length}
        onFirst={() => table.setPageIndex(0)}
        onPrev={() => table.previousPage()}
        onNext={() => table.nextPage()}
        onLast={() => table.setPageIndex(table.getPageCount() - 1)}
      />
    </div>
  )
}

function SortHeader({
  column,
  children,
}: {
  column: {
    toggleSorting: (desc?: boolean) => void
    getIsSorted: () => false | "asc" | "desc"
  }
  children: React.ReactNode
}) {
  const sorted = column.getIsSorted()
  return (
    <Button
      variant="ghost"
      className={cn(
        "h-7 px-1 text-[11px] font-medium text-muted-foreground hover:bg-muted/60",
        sorted && "text-foreground"
      )}
      onClick={() => column.toggleSorting(sorted === "asc")}
    >
      {children}
      <ArrowUpDown
        className={cn(
          "ml-1 h-3 w-3 transition-opacity",
          sorted ? "opacity-100" : "opacity-40"
        )}
      />
    </Button>
  )
}

function NameCell({ task }: { task: CronTask }) {
  const recurring = isRecurring(task.schedule)
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <div
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
          recurring
            ? "bg-violet-100 text-violet-600 dark:bg-violet-950/60 dark:text-violet-300"
            : "bg-sky-100 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300"
        )}
      >
        {recurring ? (
          <Repeat className="h-3.5 w-3.5" />
        ) : (
          <Timer className="h-3.5 w-3.5" />
        )}
      </div>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-xs font-medium text-foreground">
            {task.name}
          </span>
        </div>
        {task.description ? (
          <p className="truncate text-[11px] text-muted-foreground">
            {task.description}
          </p>
        ) : (
          <p className="truncate font-mono text-[10px] text-muted-foreground/60">
            {task.id}
          </p>
        )}
      </div>
    </div>
  )
}

function ActionsCell({
  task,
  onEdit,
}: {
  task: CronTask
  onEdit: (task: CronTask) => void
}) {
  const runNow = useTasksStore((s) => s.runNow)
  const pauseTask = useTasksStore((s) => s.pauseTask)
  const resumeTask = useTasksStore((s) => s.resumeTask)
  const deleteTask = useTasksStore((s) => s.deleteTask)
  const runningIds = useTasksStore((s) => s.runningIds)
  const isRunning = runningIds.has(task.id) || task.state === "running"

  const handleRunNow = async (e: React.MouseEvent) => {
    e.stopPropagation()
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
    <div
      data-row-actions
      className="flex items-center justify-end gap-1"
      onClick={(e) => e.stopPropagation()}
    >
      <Button
        size="sm"
        variant="outline"
        onClick={handleRunNow}
        disabled={isRunning}
        className="h-7 rounded-full px-2.5 text-[11px]"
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
            className="h-7 w-7 rounded-full data-[state=open]:bg-muted"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
            <span className="sr-only">更多</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40 rounded-xl">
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
  )
}

function Pagination({
  pageIndex,
  pageCount,
  canPrev,
  canNext,
  totalRows,
  onFirst,
  onPrev,
  onNext,
  onLast,
}: {
  pageIndex: number
  pageCount: number
  canPrev: boolean
  canNext: boolean
  totalRows: number
  onFirst: () => void
  onPrev: () => void
  onNext: () => void
  onLast: () => void
}) {
  return (
    <div className="flex items-center justify-between px-1 text-[11px] text-muted-foreground">
      <span>共 {totalRows} 条</span>
      <div className="flex items-center gap-2">
        <span className="font-medium">
          第 {pageIndex + 1} / {Math.max(pageCount, 1)} 页
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            className="hidden h-7 w-7 rounded-full p-0 lg:inline-flex"
            onClick={onFirst}
            disabled={!canPrev}
          >
            <span className="sr-only">第一页</span>
            <ChevronsLeft className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="outline"
            className="h-7 w-7 rounded-full p-0"
            onClick={onPrev}
            disabled={!canPrev}
          >
            <span className="sr-only">上一页</span>
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="outline"
            className="h-7 w-7 rounded-full p-0"
            onClick={onNext}
            disabled={!canNext}
          >
            <span className="sr-only">下一页</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="outline"
            className="hidden h-7 w-7 rounded-full p-0 lg:inline-flex"
            onClick={onLast}
            disabled={!canNext}
          >
            <span className="sr-only">最后一页</span>
            <ChevronsRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  )
}
