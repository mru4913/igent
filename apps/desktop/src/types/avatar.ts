import type { AgentStatus } from "./chat"

export type AvatarExpression =
  | "neutral"
  | "happy"
  | "sad"
  | "angry"
  | "surprised"
  | "think"
  | "relaxed"

export type AvatarTrackingMode = "mouse" | "camera" | "none"
export type AvatarChibiPreset = "normal" | "chibi" | "tall"

export const EXPRESSION_LIST: AvatarExpression[] = [
  "neutral",
  "happy",
  "sad",
  "angry",
  "surprised",
  "think",
  "relaxed",
]

// Map "emotion name" (arbitrary strings emitted by Rust Agent) to canonical
// AvatarExpression groups that drive VRM expressionManager. Values flow to
// three-vrm preset expression names (aa/ih/oh/... for mouth, happy/sad/...
// for mood), see EXPRESSION_VRM_TRACKS for the per-group weights.
export const EMOTION_EXPRESSION_MAP: Record<string, AvatarExpression> = {
  neutral: "neutral",
  calm: "neutral",
  happy: "happy",
  joy: "happy",
  smile: "happy",
  sad: "sad",
  sorrow: "sad",
  depressed: "sad",
  angry: "angry",
  mad: "angry",
  frustrated: "angry",
  surprised: "surprised",
  shocked: "surprised",
  think: "think",
  thinking: "think",
  confused: "think",
  relaxed: "relaxed",
}

// Per-emotion weight tables → VRM expressionManager preset names.
// three-vrm ships "happy"/"sad"/"angry"/"surprised"/"relaxed"/"neutral"
// plus mouth shapes aa/ih/ou/ee/oh.
export const EXPRESSION_VRM_TRACKS: Record<
  AvatarExpression,
  Record<string, number>
> = {
  neutral: { neutral: 1.0 },
  happy: { happy: 1.0 },
  sad: { sad: 1.0 },
  angry: { angry: 1.0 },
  surprised: { surprised: 1.0 },
  think: { sad: 0.25, neutral: 0.6 },
  relaxed: { relaxed: 1.0 },
}

export const AGENT_STATUS_EXPRESSION: Record<AgentStatus, AvatarExpression> = {
  idle: "neutral",
  listening: "neutral",
  thinking: "think",
  speaking: "happy",
}

// ── TouchZones (Mate PetVoiceReactionHandler 对位) ────────────────────
export interface TouchZoneDef {
  id: string
  label: string
  boneName: string
  offset: [number, number, number]
  radius: number
  expression?: AvatarExpression
  sfxGroup?: string
}

export const DEFAULT_TOUCH_ZONES: TouchZoneDef[] = [
  {
    id: "head",
    label: "头顶",
    boneName: "head",
    offset: [0, 0.05, 0],
    radius: 0.12,
    expression: "happy",
    sfxGroup: "head",
  },
  {
    id: "cheek",
    label: "脸颊",
    boneName: "head",
    offset: [0, -0.02, 0.08],
    radius: 0.08,
    expression: "surprised",
    sfxGroup: "cheek",
  },
  {
    id: "chest",
    label: "胸前",
    boneName: "chest",
    offset: [0, 0, 0.08],
    radius: 0.14,
    expression: "sad",
    sfxGroup: "chest",
  },
]

// ── Model entry ──────────────────────────────────────────────────
export interface AvatarModel {
  id: string
  name: string
  url: string
  thumbnail?: string
  source: "builtin" | "user"
}

// ── Dance / voicepack mod manifests (mirrors Rust) ────────────────
export interface DanceMeta {
  id: string
  name: string
  author?: string
  vrmaUrl: string
  audioUrl?: string
  duration?: number
}

export interface VoicepackMeta {
  id: string
  name: string
  zones: Record<string, string[]>
}

export interface ModEntry {
  id: string
  kind: "dance" | "voicepack"
  name: string
  enabled: boolean
  dance?: DanceMeta
  voicepack?: VoicepackMeta
}

// ── Emotion state ────────────────────────────────────────────────
export interface ActiveEmotion {
  name: string
  intensity: number
  expireAt: number
  expression: AvatarExpression
}

export const DEFAULT_EMOTION_HOLD_MS = 3000
