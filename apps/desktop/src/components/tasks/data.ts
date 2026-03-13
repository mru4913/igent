export type TaskStatus = "in_progress" | "done" | "todo"

export interface Task {
  id: string
  title: string
  type: string
  status: TaskStatus
  target: number
  limit: number
  reviewer: {
    name: string
    avatar?: string
  }
  updatedAt: string
}

export const mockTasks: Task[] = [
  {
    id: "TASK-8782",
    title: "You can't compress the program without quantifying the open-source SSD pixel!",
    type: "Documentation",
    status: "in_progress",
    target: 80,
    limit: 100,
    reviewer: {
      name: "Sophia Anderson",
      avatar: "https://ui.shadcn.com/avatars/01.png",
    },
    updatedAt: "2024-02-12T10:00:00Z",
  },
  {
    id: "TASK-7878",
    title: "Try to calculate the EXE feed, maybe it will index the multi-byte pixel!",
    type: "Documentation",
    status: "done",
    target: 100,
    limit: 100,
    reviewer: {
      name: "William Howard",
      avatar: "https://ui.shadcn.com/avatars/02.png",
    },
    updatedAt: "2024-02-11T14:30:00Z",
  },
  {
    id: "TASK-7839",
    title: "We need to bypass the neural TCP card!",
    type: "Bug",
    status: "todo",
    target: 0,
    limit: 50,
    reviewer: {
      name: "Ethan Gonzalez",
      avatar: "https://ui.shadcn.com/avatars/03.png",
    },
    updatedAt: "2024-02-10T09:15:00Z",
  },
  {
    id: "TASK-5562",
    title: "The SAS interface is down, bypass the open-source pixel so we can back up the PNG bandwidth!",
    type: "Feature",
    status: "done",
    target: 100,
    limit: 100,
    reviewer: {
      name: "Isabella Nguyen",
      avatar: "https://ui.shadcn.com/avatars/04.png",
    },
    updatedAt: "2024-02-09T16:45:00Z",
  },
  {
    id: "TASK-8686",
    title: "I'll parse the wireless SSL protocol, that should driver the API panel!",
    type: "Feature",
    status: "in_progress",
    target: 45,
    limit: 100,
    reviewer: {
      name: "Caleb Brown",
      avatar: "https://ui.shadcn.com/avatars/05.png",
    },
    updatedAt: "2024-02-08T11:20:00Z",
  },
  // Adding more tasks to demonstrate pagination
  ...Array.from({ length: 20 }).map((_, i) => ({
    id: `TASK-${1000 + i}`,
    title: `Generated Task ${i + 1} for testing pagination functionality`,
    type: ["Bug", "Feature", "Documentation"][Math.floor(Math.random() * 3)],
    status: ["in_progress", "done", "todo"][Math.floor(Math.random() * 3)] as TaskStatus,
    target: Math.floor(Math.random() * 100),
    limit: 100,
    reviewer: {
      name: "Reviewer " + (i + 1),
    },
    updatedAt: new Date(Date.now() - i * 86400000).toISOString(),
  }))
]
