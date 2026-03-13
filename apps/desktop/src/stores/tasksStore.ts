import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Task } from '@/types/task';

interface TasksState {
  tasks: Task[];
  isLoading: boolean;

  // Actions
  addTask: (task: Omit<Task, 'id' | 'updatedAt'>) => void;
  updateTask: (id: string, updates: Partial<Task>) => void;
  deleteTask: (id: string) => void;
  setTasks: (tasks: Task[]) => void;
}

// Initial mock data to populate the store if empty
const initialTasks: Task[] = [
  {
    id: "TASK-8782",
    title: "You can't compress the program without quantifying the open-source SSD pixel!",
    type: "Documentation",
    status: "in_progress",
    priority: "high",
    label: "documentation",
    updatedAt: "2024-02-12T10:00:00Z",
  },
  {
    id: "TASK-7878",
    title: "Try to calculate the EXE feed, maybe it will index the multi-byte pixel!",
    type: "Documentation",
    status: "done",
    priority: "medium",
    label: "documentation",
    updatedAt: "2024-02-11T14:30:00Z",
  },
  {
    id: "TASK-7839",
    title: "We need to bypass the neural TCP card!",
    type: "Bug",
    status: "todo",
    priority: "high",
    label: "bug",
    updatedAt: "2024-02-10T09:15:00Z",
  },
  {
    id: "TASK-5562",
    title: "The SAS interface is down, bypass the open-source pixel so we can back up the PNG bandwidth!",
    type: "Feature",
    status: "done",
    priority: "medium",
    label: "feature",
    updatedAt: "2024-02-09T16:45:00Z",
  }
];

export const useTasksStore = create<TasksState>()(
  persist(
    (set) => ({
      tasks: initialTasks,
      isLoading: false,

      addTask: (task) =>
        set((state) => ({
          tasks: [
            {
              ...task,
              id: `TASK-${Math.floor(Math.random() * 10000)}`,
              updatedAt: new Date().toISOString(),
            },
            ...state.tasks,
          ],
        })),

      updateTask: (id, updates) =>
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.id === id ? { ...task, ...updates, updatedAt: new Date().toISOString() } : task
          ),
        })),

      deleteTask: (id) =>
        set((state) => ({
          tasks: state.tasks.filter((task) => task.id !== id),
        })),

      setTasks: (tasks) => set({ tasks }),
    }),
    {
      name: 'tasks-storage',
    }
  )
);
