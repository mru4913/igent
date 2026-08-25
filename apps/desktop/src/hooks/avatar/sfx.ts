import { useAvatarStore } from "@/stores/avatarStore"

let audioCtx: AudioContext | null = null
let masterGain: GainNode | null = null
const bufferCache = new Map<string, AudioBuffer | null>()

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null
  if (!audioCtx) {
    try {
      audioCtx = new (window.AudioContext ||
        (window as typeof window & { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext)()
      masterGain = audioCtx.createGain()
      masterGain.gain.value = 0.7
      masterGain.connect(audioCtx.destination)
    } catch {
      return null
    }
  }
  return audioCtx
}

async function loadBuffer(url: string): Promise<AudioBuffer | null> {
  if (bufferCache.has(url)) return bufferCache.get(url) ?? null
  const ctx = getCtx()
  if (!ctx) return null
  try {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`http ${res.status}`)
    const data = await res.arrayBuffer()
    const buffer = await ctx.decodeAudioData(data)
    bufferCache.set(url, buffer)
    return buffer
  } catch {
    bufferCache.set(url, null)
    return null
  }
}

export async function playSfx(
  url: string,
  options: { rate?: number; gain?: number } = {}
) {
  const ctx = getCtx()
  if (!ctx || !masterGain) return
  const buffer = await loadBuffer(url)
  if (!buffer) return
  try {
    await ctx.resume()
  } catch {
    /* noop */
  }
  const src = ctx.createBufferSource()
  src.buffer = buffer
  src.playbackRate.value = options.rate ?? 1
  const gain = ctx.createGain()
  gain.gain.value = options.gain ?? 1
  src.connect(gain).connect(masterGain)
  src.start()
}

export async function playRandomSfx(urls: string[]) {
  if (urls.length === 0) return
  const url = urls[Math.floor(Math.random() * urls.length)]
  const rate = 0.92 + Math.random() * 0.16
  await playSfx(url, { rate })
}

// Default zone → SFX mapping lives in voicepack mods; here we provide a
// lightweight lookup that consults the enabled voicepack mods in the store.
export function getZoneAudioPool(groupOrZone: string): string[] {
  const { mods } = useAvatarStore.getState()
  const pool: string[] = []
  for (const mod of mods) {
    if (!mod.enabled || mod.kind !== "voicepack" || !mod.voicepack) continue
    const list = mod.voicepack.zones[groupOrZone]
    if (list) pool.push(...list)
  }
  return pool
}

export async function playDrag(kind: "start" | "end") {
  // Use built-in asset fallbacks if no mod provides drag sfx.
  const file =
    kind === "start" ? "/sfx/drag_start.ogg" : "/sfx/drag_end.ogg"
  await playSfx(file, { rate: 0.9 + Math.random() * 0.2 })
}
