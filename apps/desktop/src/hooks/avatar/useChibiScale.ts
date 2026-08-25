import { useEffect, useRef } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { Vector3 } from "three"

import { useAvatarStore } from "@/stores/avatarStore"
import type { AvatarChibiPreset } from "@/types/avatar"

const PRESETS: Record<
  AvatarChibiPreset,
  { scale: number; headScale: number }
> = {
  normal: { scale: 1.0, headScale: 1.0 },
  chibi: { scale: 0.9, headScale: 1.18 },
  tall: { scale: 1.08, headScale: 0.95 },
}

export function useChibiScale(vrm: VRM | null) {
  const preset = useAvatarStore((s) => s.chibiPreset)
  const restHeadScaleRef = useRef<Vector3 | null>(null)

  useEffect(() => {
    if (!vrm) return
    const head = vrm.humanoid?.getNormalizedBoneNode("head")
    if (head && !restHeadScaleRef.current) {
      restHeadScaleRef.current = head.scale.clone()
    }

    const { scale, headScale } = PRESETS[preset]
    vrm.scene.scale.setScalar(scale)
    if (head) {
      const rest = restHeadScaleRef.current ?? new Vector3(1, 1, 1)
      head.scale.copy(rest).multiplyScalar(headScale)
    }
  }, [vrm, preset])
}
