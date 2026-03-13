export type TaskStatus = "in_progress" | "done" | "todo"

export interface Task {
  id: string
  title: string
  type: string
  status: TaskStatus
  priority: string
  label: string
  updatedAt: string
}
