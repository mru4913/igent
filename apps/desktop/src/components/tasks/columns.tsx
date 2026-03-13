"use client"

import { ColumnDef } from "@tanstack/react-table"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Task } from "@/types/task"
import { MoreHorizontal, ArrowUpDown, Pencil, Copy, Star, Trash2, CheckCircle2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useTasksStore } from "@/stores/tasksStore"

export const columns: ColumnDef<Task>[] = [
  {
    id: "select",
    header: ({ table }) => (
      <Checkbox
        checked={
          table.getIsAllPageRowsSelected() ||
          (table.getIsSomePageRowsSelected() && "indeterminate")
        }
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label="选择全部"
        className="translate-y-[2px]"
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label="选择行"
        className="translate-y-[2px]"
      />
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "id",
    header: ({ column }) => (
      <Button
        variant="ghost"
        className="justify-start pl-0"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      >
        任务 ID
        <ArrowUpDown className="ml-2 h-4 w-4" />
      </Button>
    ),
    cell: ({ row }) => <div className="font-medium text-xs">{row.getValue("id")}</div>,
  },
  {
    accessorKey: "title",
    header: ({ column }) => (
      <Button
        variant="ghost"
        className="justify-start pl-0"
        onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
      >
        任务内容
        <ArrowUpDown className="ml-2 h-4 w-4" />
      </Button>
    ),
    cell: ({ row }) => {
      return (
        <div className="font-medium text-xs truncate max-w-[250px]">
          {row.getValue("title")}
        </div>
      )
    },
  },
  {
    accessorKey: "status",
    header: "状态",
    cell: ({ row }) => {
      const status = row.getValue("status") as string
      return (
        <div className="flex w-[100px] items-center">
          {status === "done" && <Badge variant="secondary" className="rounded-full bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-900 dark:text-green-300 text-[10px] h-5 px-1.5">完成</Badge>}
          {status === "in_progress" && <Badge variant="secondary" className="rounded-full bg-blue-100 text-blue-800 hover:bg-blue-100 dark:bg-blue-900 dark:text-blue-300 text-[10px] h-5 px-1.5">进行中</Badge>}
          {status === "todo" && <Badge variant="secondary" className="rounded-full bg-gray-100 text-gray-800 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-300 text-[10px] h-5 px-1.5">待办</Badge>}
        </div>
      )
    },
    filterFn: (row, id, value) => {
      return value.includes(row.getValue(id))
    },
  },
  {
    accessorKey: "updatedAt",
    header: ({ column }) => {
      return (
        <Button
          variant="ghost"
          className="justify-start pl-0"
          onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
        >
          日期
          <ArrowUpDown className="ml-2 h-4 w-4" />
        </Button>
      )
    },
    cell: ({ row }) => {
      const date = new Date(row.getValue("updatedAt"))
      return <div className="text-xs text-muted-foreground">{date.toLocaleDateString()}</div>
    },
  },
  {
    id: "actions",
    cell: ({ row }) => {
      const deleteTask = useTasksStore((state) => state.deleteTask)
      const updateTask = useTasksStore((state) => state.updateTask)
      const task = row.original

      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-6 w-6 hover:bg-background/80 rounded-full data-[state=open]:bg-muted"
            >
              <MoreHorizontal className="h-3 w-3" />
              <span className="sr-only">打开菜单</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-[160px] rounded-xl">
            <DropdownMenuItem
              onClick={() => updateTask(task.id, { status: task.status === 'done' ? 'todo' : 'done' })}
            >
              <CheckCircle2 className="mr-2 h-3.5 w-3.5 text-muted-foreground/70" />
              {task.status === 'done' ? '标记为待办' : '标记为完成'}
            </DropdownMenuItem>
            <DropdownMenuItem>
              <Pencil className="mr-2 h-3.5 w-3.5 text-muted-foreground/70" />
              编辑
            </DropdownMenuItem>
            <DropdownMenuItem>
              <Copy className="mr-2 h-3.5 w-3.5 text-muted-foreground/70" />
              创建副本
            </DropdownMenuItem>
            <DropdownMenuItem>
              <Star className="mr-2 h-3.5 w-3.5 text-muted-foreground/70" />
              收藏
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-red-600 focus:text-red-600"
              onClick={() => deleteTask(row.original.id)}
            >
              <Trash2 className="mr-2 h-3.5 w-3.5" />
              删除
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )
    },
  },
]
