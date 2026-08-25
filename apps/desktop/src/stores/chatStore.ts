import { invoke } from "@tauri-apps/api/core"
import { listen, type UnlistenFn } from "@tauri-apps/api/event"
import { create } from "zustand"

import {
  AgentActivity,
  AgentEvent,
  ChatSendResponse,
  Message,
  NewSessionResponse,
  Session,
} from "../types/chat"
import { toast } from "./toastStore"

interface BackendSession {
  id: string
  key?: string
  title?: string | null
  model?: string | null
  createdAt?: string | null
  updatedAt?: string | null
  endedAt?: string | null
  messageCount?: number
  inputTokens?: number
  outputTokens?: number
}

interface BackendMessage {
  id: string
  role: string
  content?: string | null
  model?: string | null
  finishReason?: string | null
  createdAt?: string | null
}

function isoToTimestamp(iso: string | null | undefined): number {
  if (!iso) return Date.now()
  const t = new Date(iso).getTime()
  return Number.isNaN(t) ? Date.now() : t
}

interface ChatState {
  sessions: Session[]
  currentSessionId: string | null
  isLoading: boolean
  input: string
  streamingMessageId: string | null
  workingDirectory: string

  createSession: (id: string, title?: string) => void
  selectSession: (sessionId: string) => Promise<void>
  deleteSession: (sessionId: string) => void
  updateSessionTitle: (sessionId: string, title: string) => void

  addMessage: (
    sessionId: string,
    message: Omit<Message, "id" | "timestamp"> & { id?: string }
  ) => void
  updateMessage: (
    sessionId: string,
    messageId: string,
    updates: Partial<Message>
  ) => void
  clearMessages: (sessionId: string) => void

  pushActivity: (
    sessionId: string,
    messageId: string,
    activity: AgentActivity
  ) => void
  respondToApproval: (callId: string, approved: boolean) => Promise<void>
  respondToClarify: (id: string, response: string) => Promise<void>

  newTopic: () => Promise<void>
  initialize: () => void
  dispose: () => void
  sendMessage: (content: string) => Promise<void>
  stopChat: () => Promise<void>
  setLoading: (loading: boolean) => void
  setInput: (input: string) => void
  setWorkingDirectory: (path: string) => void
}

// Track the in-flight `listen()` promise rather than the resolved handle.
// This survives React.StrictMode's setup→cleanup→setup double-invocation:
// if dispose() runs before listen() resolves, we still chain the unlisten
// on `.then(...)` so no listener ever leaks, and the next initialize()
// sees `listenPromise === null` only after we've committed the unlisten.
let listenPromise: Promise<UnlistenFn> | null = null

// TODO(backend-align): Replace with a dedicated `cancelled` event type or
// an `error.code` field so detection doesn't rely on fragile string matching.
const CANCEL_MARKERS = ["已取消", "cancelled", "Cancelled"] as const

function isCancelledError(payload: {
  message: string
  user_message: string
}): boolean {
  return CANCEL_MARKERS.some(
    (m) => payload.user_message === m || payload.message.includes(m)
  )
}

async function loadSessionMessages(sessionId: string): Promise<Message[]> {
  try {
    const raw = await invoke<BackendMessage[]>("get_history", {
      sessionId,
    })
    return raw.map((m) => ({
      id: m.id,
      role: m.role as Message["role"],
      content: m.content ?? "",
      timestamp: isoToTimestamp(m.createdAt),
      status: "success" as const,
      type: "message" as const,
      model: m.model ?? undefined,
      finishReason: m.finishReason ?? undefined,
    }))
  } catch {
    return []
  }
}

export const useChatStore = create<ChatState>()((set, get) => ({
  sessions: [],
  currentSessionId: null,
  isLoading: false,
  input: "",
  streamingMessageId: null,
  workingDirectory: "",

  initialize: () => {
    if (listenPromise) return

    try {
      localStorage.removeItem("chat-storage")
    } catch {
      /* noop */
    }

    if (!get().workingDirectory) {
      invoke<Record<string, unknown>>("settings_read")
        .then((settings) => {
          const general = settings?.general as Record<string, unknown> | undefined
          const saved = typeof general?.workingDirectory === "string" ? general.workingDirectory : ""
          if (saved) {
            set({ workingDirectory: saved })
          } else {
            invoke<string>("get_default_cwd")
              .then((cwd) => set({ workingDirectory: cwd }))
              .catch(() => {})
          }
        })
        .catch(() => {
          invoke<string>("get_default_cwd")
            .then((cwd) => set({ workingDirectory: cwd }))
            .catch(() => {})
        })
    }

    invoke<BackendSession[]>("list_sessions")
      .then(async (backendSessions) => {
        if (backendSessions.length === 0) return

        const backendMapped: Session[] = backendSessions.map((bs) => ({
          id: bs.id,
          title: bs.title || "新对话",
          model: bs.model || "",
          createdAt: isoToTimestamp(bs.createdAt),
          updatedAt: isoToTimestamp(bs.updatedAt),
          messages: [],
        }))

        set((state) => {
          const existingById = new Map(state.sessions.map((s) => [s.id, s]))
          const merged = backendMapped.map((bs) => {
            const existing = existingById.get(bs.id)
            if (existing && existing.messages.length > 0) {
              return { ...bs, messages: existing.messages }
            }
            return bs
          })
          for (const s of state.sessions) {
            if (!backendMapped.some((bs) => bs.id === s.id)) {
              merged.push(s)
            }
          }

          const activeSession = backendSessions.find((s) => !s.endedAt)
          const newCurrentId =
            state.currentSessionId &&
            merged.some((s) => s.id === state.currentSessionId)
              ? state.currentSessionId
              : (activeSession?.id ?? merged[0]?.id ?? null)

          return { sessions: merged, currentSessionId: newCurrentId }
        })

        const currentId = get().currentSessionId
        if (currentId) {
          const session = get().sessions.find((s) => s.id === currentId)
          if (session && session.messages.length === 0) {
            const msgs = await loadSessionMessages(currentId)
            set((state) => ({
              sessions: state.sessions.map((s) =>
                s.id === currentId ? { ...s, messages: msgs } : s
              ),
            }))
          }
        }
      })
      .catch((err) => {
        console.error("Failed to sync sessions from backend:", err)
      })

    listenPromise = listen<AgentEvent>("agent-event", (event) => {
      const payload = event.payload

      switch (payload.type) {
        case "token": {
          const s = get()
          const sid = s.currentSessionId
          const msgId = s.streamingMessageId
          if (!sid || !msgId) break
          const prev =
            s.sessions
              .find((sess) => sess.id === sid)
              ?.messages.find((m) => m.id === msgId)?.content ?? ""
          s.updateMessage(sid, msgId, {
            content: prev + payload.content,
          })
          break
        }

        case "response": {
          const s = get()
          const sid = s.currentSessionId
          const msgId = s.streamingMessageId
          if (sid && msgId) {
            const msg = s.sessions
              .find((sess) => sess.id === sid)
              ?.messages.find((m) => m.id === msgId)
            const activities = (msg?.activities ?? []).map((a) =>
              a.type === "thinking" && !a.completedAt
                ? { ...a, completedAt: Date.now() }
                : a
            )
            s.updateMessage(sid, msgId, {
              content: payload.content,
              status: "success",
              activities,
            })
          }
          set({ streamingMessageId: null })
          break
        }

        case "status_change": {
          if (payload.status === "idle") {
            set({ isLoading: false })
          } else if (payload.status === "thinking") {
            set({ isLoading: true })
          }
          // Avatar status/emotion routing lives in avatarStore，它已独立订
          // 阅 agent-event，不在这里重复转发以免出现双倍触发。
          break
        }

        case "error": {
          const s = get()
          const sid = s.currentSessionId
          const msgId = s.streamingMessageId
          const cancelled = isCancelledError(payload)

          if (sid && msgId) {
            if (cancelled) {
              const msg = s.sessions
                .find((sess) => sess.id === sid)
                ?.messages.find((m) => m.id === msgId)
              s.updateMessage(sid, msgId, {
                content: msg?.content ?? "",
                status: "success",
              })
            } else {
              s.updateMessage(sid, msgId, {
                content: payload.user_message || payload.message,
                status: "error",
              })
              toast({
                title: "出错了",
                description: payload.user_message || payload.message,
                variant: "destructive",
              })
            }
          } else if (!cancelled) {
            toast({
              title: "出错了",
              description: payload.user_message || payload.message,
              variant: "destructive",
            })
          }
          set({ isLoading: false, streamingMessageId: null })
          break
        }

        case "session_title_changed": {
          get().updateSessionTitle(payload.session_id, payload.title)
          break
        }

        case "thought": {
          const s = get()
          const sid = s.currentSessionId
          const msgId = s.streamingMessageId
          if (!sid || !msgId) break
          const msg = s.sessions
            .find((sess) => sess.id === sid)
            ?.messages.find((m) => m.id === msgId)
          const activities = msg?.activities ?? []
          const lastThinking = [...activities]
            .reverse()
            .find((a) => a.type === "thinking")
          if (lastThinking && !lastThinking.completedAt) {
            s.updateMessage(sid, msgId, {
              activities: activities.map((a) =>
                a === lastThinking
                  ? { ...a, content: (a.content ?? "") + payload.content }
                  : a
              ),
            })
          } else {
            const thinkingCount = activities.filter(
              (a) => a.type === "thinking"
            ).length
            s.pushActivity(sid, msgId, {
              type: "thinking",
              id: `thinking-${thinkingCount}`,
              content: payload.content,
              startedAt: Date.now(),
            })
          }
          break
        }

        case "tool_call": {
          const s = get()
          const sid = s.currentSessionId
          const msgId = s.streamingMessageId
          if (!sid || !msgId) break
          const msg = s.sessions
            .find((sess) => sess.id === sid)
            ?.messages.find((m) => m.id === msgId)
          const existing = msg?.activities ?? []
          if (
            existing.some((a) => a.type === "tool_call" && a.id === payload.id)
          )
            break
          const now = Date.now()
          const closed = existing.map((a) =>
            a.type === "thinking" && !a.completedAt
              ? { ...a, completedAt: now }
              : a
          )
          closed.push({
            type: "tool_call" as const,
            id: payload.id,
            toolName: payload.name,
            toolArgs: payload.args,
            startedAt: now,
          })
          s.updateMessage(sid, msgId, { activities: closed })
          break
        }

        case "tool_result": {
          const s = get()
          const sid = s.currentSessionId
          const msgId = s.streamingMessageId
          if (!sid || !msgId) break
          const msg = s.sessions
            .find((sess) => sess.id === sid)
            ?.messages.find((m) => m.id === msgId)
          const existing = msg?.activities ?? []
          if (
            existing.some(
              (a) => a.type === "tool_result" && a.id === payload.id
            )
          )
            break
          const now = Date.now()
          const updated = existing.map((a) =>
            a.type === "tool_call" && a.id === payload.id
              ? { ...a, completedAt: now }
              : a
          )
          updated.push({
            type: "tool_result" as const,
            id: payload.id,
            result: payload.result,
          })
          s.updateMessage(sid, msgId, { activities: updated })
          break
        }

        case "approval_request": {
          const s = get()
          const sid = s.currentSessionId
          const msgId = s.streamingMessageId
          if (!sid || !msgId) break
          s.pushActivity(sid, msgId, {
            type: "approval",
            id: payload.tool_call.id,
            toolCall: payload.tool_call,
            toolName: payload.tool_call.name,
            toolArgs: payload.tool_call.arguments,
            status: "pending",
          })
          break
        }

        case "clarify_request": {
          const s = get()
          const sid = s.currentSessionId
          const msgId = s.streamingMessageId
          if (!sid || !msgId) break
          s.pushActivity(sid, msgId, {
            type: "clarify",
            id: payload.id,
            question: payload.question,
            choices: payload.choices ?? undefined,
            clarifyStatus: "pending",
          })
          break
        }

        default:
          break
      }
    })
  },

  dispose: () => {
    if (!listenPromise) return
    const pending = listenPromise
    listenPromise = null
    pending.then((fn) => fn()).catch(() => {
      /* noop — listen() rejected, nothing to unsubscribe */
    })
  },

  sendMessage: async (content: string) => {
    const state = get()
    let sid = state.currentSessionId

    if (sid) {
      state.addMessage(sid, {
        role: "user",
        content,
        status: "success",
      })
    }

    const streamMsgId = crypto.randomUUID()

    try {
      const resp = await invoke<ChatSendResponse>("chat_send", {
        request: {
          content,
          workingDirectory: get().workingDirectory || undefined,
        },
      })

      const backendSid = resp.sessionId

      if (!sid) {
        state.createSession(backendSid)
        sid = backendSid
        state.addMessage(sid, {
          role: "user",
          content,
          status: "success",
        })
      } else if (sid !== backendSid) {
        console.warn(
          `Session ID mismatch: frontend=${sid}, backend=${backendSid}`
        )
      }

      state.addMessage(sid, {
        id: streamMsgId,
        role: "assistant",
        content: "",
        status: "streaming",
      })

      set({ isLoading: true, streamingMessageId: streamMsgId })
    } catch (err: unknown) {
      const errMsg =
        typeof err === "string"
          ? err
          : err instanceof Error
            ? err.message
            : "发送失败"
      const currentSid = sid ?? get().currentSessionId
      if (currentSid) {
        state.updateMessage(currentSid, streamMsgId, {
          content: errMsg,
          status: "error",
        })
      }
      toast({
        title: "发送失败",
        description: errMsg,
        variant: "destructive",
      })
      set({ isLoading: false, streamingMessageId: null })
    }
  },

  stopChat: async () => {
    set({ isLoading: false, streamingMessageId: null })
    try {
      await invoke("chat_stop")
    } catch (err) {
      console.error("chat_stop failed:", err)
    }
  },

  newTopic: async () => {
    const { currentSessionId, sessions } = get()
    const currentSession = sessions.find((s) => s.id === currentSessionId)
    if (currentSession && currentSession.messages.length === 0) {
      return
    }

    try {
      await invoke("chat_stop").catch(() => {})
      set({ isLoading: false, streamingMessageId: null })

      const resp = await invoke<NewSessionResponse>("chat_new_session")
      const state = get()
      state.createSession(resp.sessionId)
    } catch (err) {
      console.error("chat_new_session failed:", err)
      toast({
        title: "新建对话失败",
        description: String(err),
        variant: "destructive",
      })
    }
  },

  setLoading: (loading) => set({ isLoading: loading }),
  setInput: (input) => set({ input }),
  setWorkingDirectory: (path) => set({ workingDirectory: path }),

  createSession: (id: string, title = "新对话") => {
    const exists = get().sessions.some((s) => s.id === id)
    if (exists) {
      set({ currentSessionId: id })
      return
    }
    const newSession: Session = {
      id,
      title,
      model: "",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    }
    set((state) => ({
      sessions: [newSession, ...state.sessions],
      currentSessionId: id,
    }))
  },

  selectSession: async (sessionId) => {
    set({ currentSessionId: sessionId })

    const session = get().sessions.find((s) => s.id === sessionId)
    if (session && session.messages.length === 0) {
      const msgs = await loadSessionMessages(sessionId)
      set((state) => ({
        sessions: state.sessions.map((s) =>
          s.id === sessionId ? { ...s, messages: msgs } : s
        ),
      }))
    }
  },

  deleteSession: (sessionId) => {
    set((state) => {
      const newSessions = state.sessions.filter((s) => s.id !== sessionId)
      return {
        sessions: newSessions,
        currentSessionId:
          state.currentSessionId === sessionId
            ? newSessions.length > 0
              ? newSessions[0].id
              : null
            : state.currentSessionId,
      }
    })
  },

  updateSessionTitle: (sessionId, title) => {
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.id === sessionId ? { ...s, title, updatedAt: Date.now() } : s
      ),
    }))
  },

  addMessage: (sessionId, message) => {
    const newMessage: Message = {
      ...message,
      id: message.id || crypto.randomUUID(),
      timestamp: Date.now(),
      type: message.type || "message",
    }
    set((state) => ({
      sessions: state.sessions.map((s) => {
        if (s.id === sessionId) {
          return {
            ...s,
            messages: [...s.messages, newMessage],
            updatedAt: Date.now(),
          }
        }
        return s
      }),
    }))
  },

  updateMessage: (sessionId, messageId, updates) => {
    set((state) => ({
      sessions: state.sessions.map((s) => {
        if (s.id === sessionId) {
          return {
            ...s,
            messages: s.messages.map((m) =>
              m.id === messageId ? { ...m, ...updates } : m
            ),
          }
        }
        return s
      }),
    }))
  },

  clearMessages: (sessionId) => {
    set((state) => ({
      sessions: state.sessions.map((s) =>
        s.id === sessionId ? { ...s, messages: [], updatedAt: Date.now() } : s
      ),
    }))
  },

  pushActivity: (sessionId, messageId, activity) => {
    set((state) => ({
      sessions: state.sessions.map((s) => {
        if (s.id !== sessionId) return s
        return {
          ...s,
          messages: s.messages.map((m) => {
            if (m.id !== messageId) return m
            return {
              ...m,
              activities: [...(m.activities ?? []), activity],
            }
          }),
        }
      }),
    }))
  },

  respondToApproval: async (callId, approved) => {
    try {
      await invoke("chat_approve", { callId, approved })
    } catch (err) {
      console.error("chat_approve failed:", err)
    }
    const sid = get().currentSessionId
    if (!sid) return
    const session = get().sessions.find((s) => s.id === sid)
    if (!session) return
    const targetMsg = session.messages.find((m) =>
      m.activities?.some((a) => a.type === "approval" && a.id === callId)
    )
    if (!targetMsg) return
    get().updateMessage(sid, targetMsg.id, {
      activities: (targetMsg.activities ?? []).map((a) =>
        a.type === "approval" && a.id === callId
          ? ({
              ...a,
              status: approved ? "approved" : "denied",
            } as AgentActivity)
          : a
      ),
    })
  },

  respondToClarify: async (id, response) => {
    try {
      await invoke("chat_clarify_respond", { id, response })
    } catch (err) {
      console.error("chat_clarify_respond failed:", err)
    }
    const sid = get().currentSessionId
    if (!sid) return
    const session = get().sessions.find((s) => s.id === sid)
    if (!session) return
    const targetMsg = session.messages.find((m) =>
      m.activities?.some((a) => a.type === "clarify" && a.id === id)
    )
    if (!targetMsg) return
    get().updateMessage(sid, targetMsg.id, {
      activities: (targetMsg.activities ?? []).map((a) =>
        a.type === "clarify" && a.id === id
          ? ({ ...a, response, clarifyStatus: "answered" } as AgentActivity)
          : a
      ),
    })
  },
}))
