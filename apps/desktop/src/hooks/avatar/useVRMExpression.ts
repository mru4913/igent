import { useEffect, useRef } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { useFrame } from "@react-three/fiber"

import { useAvatarStore } from "@/stores/avatarStore"
import { EXPRESSION_VRM_TRACKS, type AvatarExpression } from "@/types/avatar"

// Channel state enables Mate UniversalBlendshapes-style hold & decay: each
// track (happy/sad/neutral/...) keeps a target, a current weight lerped toward
// it, and a time until which the target is locked. After holdUntil the target
// relaxes back to 0.
interface Channel {
  target: number
  current: number
  holdUntil: number
  decay: number
}

const CHANNELS = ["neutral", "happy", "sad", "angry", "surprised", "relaxed"] as const
type ChannelName = (typeof CHANNELS)[number]

function makeChannel(): Channel {
  return { target: 0, current: 0, holdUntil: 0, decay: 2.5 }
}

export function useVRMExpression(vrm: VRM | null) {
  const channelsRef = useRef<Record<ChannelName, Channel> | null>(null)
  const manualOverridesRef = useRef<Record<string, number>>({})

  useEffect(() => {
    if (!vrm) {
      channelsRef.current = null
      return
    }
    const map = {} as Record<ChannelName, Channel>
    for (const c of CHANNELS) map[c] = makeChannel()
    channelsRef.current = map
  }, [vrm])

  useFrame((_, delta) => {
    const expr = vrm?.expressionManager
    const channels = channelsRef.current
    if (!expr || !channels) return

    // Read the currently-active emotion and route its weights into channels.
    const emotion = useAvatarStore.getState().emotion
    const active = emotion?.expression as AvatarExpression | undefined
    const intensity = emotion?.intensity ?? 0

    for (const ch of CHANNELS) {
      const channel = channels[ch]
      let target = 0
      if (active) {
        const weights = EXPRESSION_VRM_TRACKS[active]
        target = (weights[ch] ?? 0) * intensity
      }

      // hold window: the target doesn't fall below the just-set value for a
      // short period to avoid stutter on rapid emotion changes.
      if (target > channel.target) {
        channel.target = target
        channel.holdUntil = performance.now() + 150
      } else if (performance.now() < channel.holdUntil) {
        target = channel.target
      } else {
        channel.target = target
      }

      // MoveTowards: converge without overshoot.
      const step = delta * channel.decay
      if (channel.current < target) {
        channel.current = Math.min(target, channel.current + step)
      } else {
        channel.current = Math.max(target, channel.current - step)
      }

      expr.setValue(ch, channel.current)
    }

    // Apply any manual overrides from the BlendshapeManager panel (these
    // bypass the emotion pipeline but still go through expressionManager so
    // aa/ih/... cross-fade remains stable).
    for (const [name, value] of Object.entries(manualOverridesRef.current)) {
      if ((CHANNELS as readonly string[]).includes(name)) continue
      expr.setValue(name, value)
    }

    expr.update()
  })

  return {
    setExpression(name: string, value: number) {
      manualOverridesRef.current[name] = Math.max(0, Math.min(1, value))
    },
    clearManual() {
      manualOverridesRef.current = {}
    },
  }
}
