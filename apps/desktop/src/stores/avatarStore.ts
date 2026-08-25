import { invoke } from "@tauri-apps/api/core"
import { listen, type UnlistenFn } from "@tauri-apps/api/event"
import { create } from "zustand"

import type { AgentEvent, AgentStatus } from "@/types/chat"
import {
  AGENT_STATUS_EXPRESSION,
  DEFAULT_EMOTION_HOLD_MS,
  DEFAULT_TOUCH_ZONES,
  EMOTION_EXPRESSION_MAP,
  type ActiveEmotion,
  type AvatarChibiPreset,
  type AvatarModel,
  type AvatarTrackingMode,
  type ModEntry,
  type TouchZoneDef,
} from "@/types/avatar"

const DEFAULT_MODEL_URL = "/avatars/VRM1_Constraint_Twist_Sample.vrm"
const DEFAULT_IDLE_VRMA = "/avatars/animations/idle_loop.vrma"

export type AvatarCapability =
  | "tracking"
  | "handIK"
  | "drag"
  | "dance"
  | "zones"
  | "collider"

export interface AvatarState {
  // Mount state
  initialized: boolean
  windowRole: "main" | "pet"

  // Rendering
  paused: boolean
  dpr: number
  renderBackground: string

  // Model
  modelUrl: string
  activeModelId: string | null
  models: AvatarModel[]
  idleVrmaUrl: string

  // Agent-driven state
  agentStatus: AgentStatus
  emotion: ActiveEmotion | null

  // Mate-Engine features
  trackingMode: AvatarTrackingMode
  chibiPreset: AvatarChibiPreset
  interactionMode: boolean
  handIKEnabled: boolean
  dragSfxEnabled: boolean
  windowSpringEnabled: boolean
  danceSafetyZone: boolean
  zones: TouchZoneDef[]
  zonesEnabled: boolean

  // Dance
  currentDanceId: string | null
  mods: ModEntry[]

  // Capability lock (MenuActions 对位)
  inputLock: Set<AvatarCapability>

  // Pet window
  petWindowOpen: boolean

  // ─── Actions ───────────────────────────────────────────────
  setWindowRole: (role: "main" | "pet") => void
  setPaused: (paused: boolean) => void
  setDpr: (dpr: number) => void
  setBackground: (bg: string) => void

  setModel: (url: string, id?: string | null) => void
  refreshModels: () => Promise<void>
  importModels: (paths: string[]) => Promise<void>
  deleteModel: (id: string) => Promise<void>

  setStatus: (s: AgentStatus) => void
  setEmotion: (name: string, intensity: number, holdMs?: number) => void
  clearEmotion: () => void

  setTrackingMode: (m: AvatarTrackingMode) => void
  setChibiPreset: (p: AvatarChibiPreset) => void
  setInteractionMode: (v: boolean) => void
  setHandIKEnabled: (v: boolean) => void
  setDragSfxEnabled: (v: boolean) => void
  setWindowSpringEnabled: (v: boolean) => void
  setDanceSafetyZone: (v: boolean) => void
  setZonesEnabled: (v: boolean) => void
  setZones: (zones: TouchZoneDef[]) => void

  refreshMods: () => Promise<void>
  enableMod: (id: string, enabled: boolean) => Promise<void>
  installMod: (sourcePath: string) => Promise<void>
  deleteMod: (id: string) => Promise<void>
  playDance: (id: string | null) => void

  lockCapability: (c: AvatarCapability) => void
  unlockCapability: (c: AvatarCapability) => void
  isLocked: (c: AvatarCapability) => boolean

  setPetWindowOpen: (open: boolean) => void
  showPetWindow: () => Promise<void>
  hidePetWindow: () => Promise<void>

  initialize: (role?: "main" | "pet") => Promise<void>
  dispose: () => void
}

let listenPromise: Promise<UnlistenFn> | null = null
let emotionTimer: ReturnType<typeof setInterval> | null = null

export const useAvatarStore = create<AvatarState>()((set, get) => ({
  initialized: false,
  windowRole: "main",

  paused: false,
  dpr: Math.min(typeof window !== "undefined" ? window.devicePixelRatio : 1, 2),
  renderBackground: "transparent",

  modelUrl: DEFAULT_MODEL_URL,
  activeModelId: null,
  models: [],
  idleVrmaUrl: DEFAULT_IDLE_VRMA,

  agentStatus: "idle",
  emotion: null,

  trackingMode: "mouse",
  chibiPreset: "normal",
  interactionMode: false,
  handIKEnabled: true,
  dragSfxEnabled: true,
  windowSpringEnabled: true,
  danceSafetyZone: true,
  zones: DEFAULT_TOUCH_ZONES,
  zonesEnabled: true,

  currentDanceId: null,
  mods: [],

  inputLock: new Set(),

  petWindowOpen: false,

  setWindowRole: (role) => set({ windowRole: role }),
  setPaused: (paused) => set({ paused }),
  setDpr: (dpr) => set({ dpr }),
  setBackground: (bg) => set({ renderBackground: bg }),

  setModel: (url, id = null) => {
    set({ modelUrl: url, activeModelId: id })
    if (id) {
      void invoke("avatar_set_active", { id }).catch(() => {
        /* backend may not exist in some mode */
      })
    }
  },

  refreshModels: async () => {
    try {
      const models = await invoke<AvatarModel[]>("avatar_list_models")
      set({ models })
      const { activeModelId, modelUrl } = get()
      if (!activeModelId && models.length > 0) {
        const match =
          models.find((m) => modelUrl.endsWith(m.url) || m.url === modelUrl) ??
          models[0]
        set({ modelUrl: match.url, activeModelId: match.id })
      }
    } catch (e) {
      console.warn("avatar_list_models failed", e)
    }
  },

  importModels: async (paths) => {
    try {
      await invoke("avatar_import_models", { paths })
      await get().refreshModels()
    } catch (e) {
      console.error("avatar_import_models failed", e)
    }
  },

  deleteModel: async (id) => {
    try {
      await invoke("avatar_delete_model", { id })
      await get().refreshModels()
    } catch (e) {
      console.error("avatar_delete_model failed", e)
    }
  },

  setStatus: (s) => set({ agentStatus: s }),

  setEmotion: (name, intensity, holdMs = DEFAULT_EMOTION_HOLD_MS) => {
    const key = name.toLowerCase()
    const expression = EMOTION_EXPRESSION_MAP[key] ?? "neutral"
    set({
      emotion: {
        name: key,
        intensity: Math.max(0, Math.min(1, intensity)),
        expireAt: performance.now() + holdMs,
        expression,
      },
    })
  },

  clearEmotion: () => set({ emotion: null }),

  setTrackingMode: (m) => set({ trackingMode: m }),
  setChibiPreset: (p) => set({ chibiPreset: p }),
  setInteractionMode: (v) => set({ interactionMode: v }),
  setHandIKEnabled: (v) => set({ handIKEnabled: v }),
  setDragSfxEnabled: (v) => set({ dragSfxEnabled: v }),
  setWindowSpringEnabled: (v) => set({ windowSpringEnabled: v }),
  setDanceSafetyZone: (v) => set({ danceSafetyZone: v }),
  setZonesEnabled: (v) => set({ zonesEnabled: v }),
  setZones: (zones) => set({ zones }),

  refreshMods: async () => {
    try {
      const mods = await invoke<ModEntry[]>("avatar_list_mods")
      set({ mods })
    } catch (e) {
      console.warn("avatar_list_mods failed", e)
    }
  },

  enableMod: async (id, enabled) => {
    try {
      await invoke("avatar_enable_mod", { id, enabled })
      await get().refreshMods()
    } catch (e) {
      console.error("avatar_enable_mod failed", e)
    }
  },

  installMod: async (sourcePath) => {
    try {
      await invoke("avatar_install_mod", { sourcePath })
      await get().refreshMods()
    } catch (e) {
      console.error("avatar_install_mod failed", e)
      throw e
    }
  },

  deleteMod: async (id) => {
    try {
      await invoke("avatar_delete_mod", { id })
      await get().refreshMods()
    } catch (e) {
      console.error("avatar_delete_mod failed", e)
    }
  },

  playDance: (id) => set({ currentDanceId: id }),

  lockCapability: (c) => {
    set((state) => {
      const next = new Set(state.inputLock)
      next.add(c)
      return { inputLock: next }
    })
  },

  unlockCapability: (c) => {
    set((state) => {
      const next = new Set(state.inputLock)
      next.delete(c)
      return { inputLock: next }
    })
  },

  isLocked: (c) => get().inputLock.has(c),

  setPetWindowOpen: (open) => set({ petWindowOpen: open }),

  showPetWindow: async () => {
    try {
      await invoke("avatar_pet_window_show")
      set({ petWindowOpen: true })
    } catch (e) {
      console.error("avatar_pet_window_show failed", e)
    }
  },

  hidePetWindow: async () => {
    try {
      await invoke("avatar_pet_window_hide")
      set({ petWindowOpen: false })
    } catch (e) {
      console.error("avatar_pet_window_hide failed", e)
    }
  },

  initialize: async (role = "main") => {
    if (get().initialized) return
    set({ initialized: true, windowRole: role })

    // Subscribe to agent-event; each window gets its own subscription so pet
    // window stays reactive even if user is not on the avatar page.
    if (!listenPromise) {
      listenPromise = listen<AgentEvent>("agent-event", (event) => {
        const payload = event.payload
        switch (payload.type) {
          case "status_change":
            set({ agentStatus: payload.status })
            // Mirror status to an expression track unless an explicit emotion
            // is still active.
            if (!get().emotion) {
              const expr = AGENT_STATUS_EXPRESSION[payload.status]
              set({
                emotion: {
                  name: payload.status,
                  intensity: payload.status === "thinking" ? 0.45 : 0.3,
                  expireAt: performance.now() + 60_000,
                  expression: expr,
                },
              })
            }
            break
          case "emotion":
            get().setEmotion(payload.name, payload.intensity)
            break
          default:
            break
        }
      })
    }

    // Periodically expire emotions so the avatar returns to neutral without
    // needing React re-renders. Tied to initialize/dispose so test environments
    // (jsdom + vitest) don't leak timers across test boundaries.
    if (!emotionTimer && typeof window !== "undefined") {
      emotionTimer = setInterval(() => {
        const { emotion } = useAvatarStore.getState()
        if (emotion && emotion.expireAt < performance.now()) {
          useAvatarStore.setState({ emotion: null })
        }
      }, 500)
    }

    // Kick off metadata refresh; failures (e.g. commands missing in dev) are
    // swallowed by the helper.
    await Promise.all([get().refreshModels(), get().refreshMods()])
  },

  dispose: () => {
    if (emotionTimer) {
      clearInterval(emotionTimer)
      emotionTimer = null
    }
    if (!listenPromise) return
    const pending = listenPromise
    listenPromise = null
    pending.then((fn) => fn()).catch(() => {
      /* noop */
    })
    set({ initialized: false })
  },
}))
