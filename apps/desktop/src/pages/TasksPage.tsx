import { columns } from "@/components/tasks/columns"
import { TasksTable } from "@/components/tasks/TasksTable"
import { useTasksStore } from "@/stores/tasksStore"

export default function TasksPage() {
  const tasks = useTasksStore((state) => state.tasks);

  return (
    <div className="h-full flex flex-col bg-background">
      <div className="p-4 pb-2">
        <h2 className="font-bold text-lg text-foreground px-2">任务</h2>
      </div>
      <div className="flex-1 overflow-hidden px-4 pb-6">
        <TasksTable data={tasks} columns={columns} />
      </div>
    </div>
  )
}
