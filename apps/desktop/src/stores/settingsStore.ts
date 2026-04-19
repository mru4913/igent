import { invoke } from "@tauri-apps/api/core"
import { create } from "zustand"

// ── Schema types (mirrors Rust settings_schema output) ───────────

export interface SchemaGroup {
  id: string
  title: string
  description?: string
  order: number
}

export interface SchemaItem {
  key: string
  type: "string" | "number" | "boolean" | "enum" | "directory"
  title: string
  description: string
  default: unknown
  group: string
  order: number
  placeholder?: string
  secret?: boolean
  min?: number
  max?: number
  step?: number
  enum?: string[]
  enumLabels?: string[]
}

export interface SettingsSchema {
  groups: SchemaGroup[]
  items: SchemaItem[]
}

// ── Dot-path helpers ─────────────────────────────────────────────

function getByPath(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".")
  let current: unknown = obj
  for (const part of parts) {
    if (current == null || typeof current !== "object") return undefined
    current = (current as Record<string, unknown>)[part]
  }
  return current
}

function setByPath(
  obj: Record<string, unknown>,
  path: string,
  value: unknown
): Record<string, unknown> {
  const clone = structuredClone(obj)
  const parts = path.split(".")
  let current: Record<string, unknown> = clone
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i]
    if (current[part] == null || typeof current[part] !== "object") {
      current[part] = {}
    }
    current = current[part] as Record<string, unknown>
  }
  current[parts[parts.length - 1]] = value
  return clone
}

// ── Store ────────────────────────────────────────────────────────

interface SettingsState {
  schema: SettingsSchema | null
  values: Record<string, unknown>
  theme: string

  initialize: () => Promise<void>
  getValue: (key: string) => unknown
  setValue: (key: string, value: unknown) => void
  openSettingsFile: () => Promise<void>
}

async function persistToBackend(values: Record<string, unknown>): Promise<void> {
  try {
    await invoke("settings_write", { settings: values })
    await invoke("settings_apply", { settings: values })
  } catch (error) {
    console.error("Failed to save/apply settings:", error)
  }
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  schema: null,
  values: {},
  theme: "system",

  initialize: async () => {
    try {
      const [schema, values] = await Promise.all([
        invoke<SettingsSchema>("settings_schema"),
        invoke<Record<string, unknown>>("settings_read"),
      ])

      const defaults: Record<string, unknown> = {}
      for (const item of schema.items) {
        if (item.key.startsWith("appearance.")) continue
        setByPath(defaults, item.key, item.default)
      }

      const merged = deepMerge(defaults, values ?? {})
      const savedTheme = (values as Record<string, Record<string, unknown>>)
        ?.appearance?.theme

      set({
        schema,
        values: merged,
        theme: typeof savedTheme === "string" ? savedTheme : "system",
      })
    } catch (error) {
      console.error("Failed to initialize settings:", error)
    }
  },

  getValue: (key: string) => {
    const { schema, values, theme } = get()
    if (key === "appearance.theme") return theme
    const val = getByPath(values, key)
    if (val !== undefined) return val
    const item = schema?.items.find((i) => i.key === key)
    return item?.default
  },

  setValue: (key: string, value: unknown) => {
    if (key === "appearance.theme") {
      set({ theme: value as string })
      return
    }

    const newValues = setByPath(get().values, key, value)
    set({ values: newValues })
    void persistToBackend(newValues)
  },

  openSettingsFile: async () => {
    try {
      const { open } = await import("@tauri-apps/plugin-shell")
      const filePath = await invoke<string>("settings_path_string")
      await open(filePath)
    } catch (error) {
      console.error("Failed to open settings file:", error)
    }
  },
}))

// ── Helpers ──────────────────────────────────────────────────────

function deepMerge(
  defaults: Record<string, unknown>,
  overrides: Record<string, unknown>
): Record<string, unknown> {
  const result = { ...defaults }
  for (const key of Object.keys(overrides)) {
    const dv = defaults[key]
    const ov = overrides[key]
    if (
      dv != null &&
      ov != null &&
      typeof dv === "object" &&
      typeof ov === "object" &&
      !Array.isArray(dv) &&
      !Array.isArray(ov)
    ) {
      result[key] = deepMerge(
        dv as Record<string, unknown>,
        ov as Record<string, unknown>
      )
    } else if (ov !== undefined) {
      result[key] = ov
    }
  }
  return result
}
