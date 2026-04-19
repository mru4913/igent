import { invoke } from "@tauri-apps/api/core"
import { listen, type UnlistenFn } from "@tauri-apps/api/event"
import { create } from "zustand"

import type {
  CronJobUpdatedEvent,
  CronOccurrencesResponse,
  CronTask,
  RepeatConfig,
  Schedule,
} from "@/types/task"

interface CreatePayload {
  name: string
  prompt: string
  schedule: Schedule
  description?: string | null
  repeat?: RepeatConfig | null
}

interface UpdatePayload {
  id: string
  name?: string
  prompt?: string
  description?: string | null
  schedule?: Schedule
  enabled?: boolean
  repeat?: RepeatConfig
}

interface TasksState {
  tasks: CronTask[]
  isLoading: boolean
  error: string | null
  /** Set of job ids the user is actively running via run-now. */
  runningIds: Set<string>

  initialize: () => Promise<void>
  dispose: () => void
  refresh: () => Promise<void>
  createTask: (payload: CreatePayload) => Promise<CronTask>
  updateTask: (payload: UpdatePayload) => Promise<CronTask>
  deleteTask: (id: string) => Promise<void>
  pauseTask: (id: string) => Promise<CronTask>
  resumeTask: (id: string) => Promise<CronTask>
  triggerTask: (id: string) => Promise<CronTask>
  runNow: (id: string) => Promise<string>
  previewOccurrences: (
    schedule: Schedule,
    untilDays?: number,
    limit?: number
  ) => Promise<string[]>
  occurrencesForJob: (
    id: string,
    untilIso: string,
    limit?: number
  ) => Promise<string[]>
}

// See chatStore.ts for why we track the Promise itself rather than the
// resolved unlisten handle: StrictMode can fire dispose() before listen()
// resolves, and an unconditional-reset guard leaks listeners.
let listenPromise: Promise<UnlistenFn> | null = null

export const useTasksStore = create<TasksState>((set, get) => ({
  tasks: [],
  isLoading: false,
  error: null,
  runningIds: new Set(),

  initialize: async () => {
    if (listenPromise) {
      await get().refresh()
      return
    }
    listenPromise = listen<CronJobUpdatedEvent>(
      "cron://job-updated",
      () => {
        // Always refresh the list on any job lifecycle event so the
        // UI stays in sync with `last_run_at`, `next_run_at`, and status.
        get()
          .refresh()
          .catch(() => void 0)
      }
    )
    try {
      await listenPromise
    } catch (err) {
      console.error("Failed to subscribe to cron events:", err)
      listenPromise = null
    }
    await get().refresh()
  },

  dispose: () => {
    if (!listenPromise) return
    const pending = listenPromise
    listenPromise = null
    pending.then((fn) => fn()).catch(() => {
      /* noop */
    })
  },

  refresh: async () => {
    set({ isLoading: true, error: null })
    try {
      const tasks = await invoke<CronTask[]>("cron_list_jobs")
      set({ tasks, isLoading: false })
    } catch (err) {
      set({ error: String(err), isLoading: false })
    }
  },

  createTask: async (payload) => {
    const task = await invoke<CronTask>("cron_create_job", { request: payload })
    await get().refresh()
    return task
  },

  updateTask: async ({ id, ...rest }) => {
    const updates: Record<string, unknown> = {}
    if (rest.name !== undefined) updates.name = rest.name
    if (rest.prompt !== undefined) updates.prompt = rest.prompt
    if (rest.description !== undefined) updates.description = rest.description
    if (rest.schedule !== undefined) updates.schedule = rest.schedule
    if (rest.enabled !== undefined) updates.enabled = rest.enabled
    if (rest.repeat !== undefined) updates.repeat = rest.repeat
    const task = await invoke<CronTask>("cron_update_job", {
      request: { id, updates },
    })
    await get().refresh()
    return task
  },

  deleteTask: async (id) => {
    await invoke("cron_delete_job", { id })
    await get().refresh()
  },

  pauseTask: async (id) => {
    const task = await invoke<CronTask>("cron_pause_job", { id })
    await get().refresh()
    return task
  },

  resumeTask: async (id) => {
    const task = await invoke<CronTask>("cron_resume_job", { id })
    await get().refresh()
    return task
  },

  triggerTask: async (id) => {
    const task = await invoke<CronTask>("cron_trigger_job", { id })
    await get().refresh()
    return task
  },

  runNow: async (id) => {
    set((state) => {
      const next = new Set(state.runningIds)
      next.add(id)
      return { runningIds: next }
    })
    try {
      const output = await invoke<string>("cron_run_now", { id })
      return output
    } finally {
      set((state) => {
        const next = new Set(state.runningIds)
        next.delete(id)
        return { runningIds: next }
      })
      await get().refresh()
    }
  },

  previewOccurrences: async (schedule, untilDays, limit) => {
    const res = await invoke<CronOccurrencesResponse>(
      "cron_preview_occurrences",
      { schedule, untilDays, limit }
    )
    return res.occurrences
  },

  occurrencesForJob: async (id, untilIso, limit) => {
    const res = await invoke<CronOccurrencesResponse>(
      "cron_occurrences_for_job",
      { id, untilIso, limit }
    )
    return res.occurrences
  },
}))
