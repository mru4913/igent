import { useEffect, useRef } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { Vector3 } from "three"
import { useFrame } from "@react-three/fiber"

import { useAvatarStore } from "@/stores/avatarStore"

// Mate AvatarGravityController 对位：订阅 Tauri window onMoved，推算窗口位移
// Δ，归一化方向乘强度后叠加到 springBone 的 joint 的重力方向。Δ 来自 OS 窗
// 口事件，不会错过用户拖拽；同样可作用在 pet 窗口与主窗口。
//
// 注意：three-vrm v3 的 `VRMSpringBoneManager.joints` 是 Set，且 `vrm.update()`
// 会负责推进 spring 物理；本 hook 只改 gravity 设置，不要再手动 `mgr.update`。

interface SpringJoint {
  settings: {
    gravityDir?: Vector3
    gravityPower?: number
  }
}

interface SpringManager {
  joints: Iterable<SpringJoint>
}

export function useWindowMotionSpring(vrm: VRM | null) {
  const lastPosRef = useRef<{ x: number; y: number; t: number } | null>(null)
  const impulseRef = useRef<Vector3>(new Vector3())
  // 每个 joint 的原始 gravity，按引用存；VRM 变更时清空重建。
  const baseGravityRef = useRef<Map<
    SpringJoint,
    { dir: Vector3; power: number }
  > | null>(null)

  useEffect(() => {
    const mgr = vrm?.springBoneManager as unknown as SpringManager | undefined
    if (!mgr?.joints) {
      baseGravityRef.current = null
      return
    }
    const map = new Map<SpringJoint, { dir: Vector3; power: number }>()
    for (const joint of mgr.joints) {
      map.set(joint, {
        dir: joint.settings.gravityDir
          ? joint.settings.gravityDir.clone()
          : new Vector3(0, -1, 0),
        power: joint.settings.gravityPower ?? 0.5,
      })
    }
    baseGravityRef.current = map
    return () => {
      // 还原到原始 gravity，避免下一次模型加载前的残余状态污染。
      for (const [joint, base] of map) {
        joint.settings.gravityDir = base.dir.clone()
        joint.settings.gravityPower = base.power
      }
      baseGravityRef.current = null
    }
  }, [vrm])

  useEffect(() => {
    let cancelled = false
    let unlisten: (() => void) | null = null
    const win = getCurrentWindow()
    ;(async () => {
      try {
        unlisten = await win.onMoved(({ payload }) => {
          const now = performance.now()
          const prev = lastPosRef.current
          lastPosRef.current = { x: payload.x, y: payload.y, t: now }
          if (!prev) return
          const dt = Math.max(1, now - prev.t)
          const dx = payload.x - prev.x
          const dy = payload.y - prev.y
          // Convert pixels/ms into a mild world-space impulse. Direction is
          // inverted so "hair trails behind" the direction of motion.
          const speed = Math.min(4, Math.hypot(dx, dy) / dt)
          impulseRef.current.set(-dx / dt, -dy / dt, 0).normalize()
          impulseRef.current.multiplyScalar(speed)
        })
        if (cancelled) unlisten?.()
      } catch {
        /* Tauri API unavailable (e.g. running in pure web) */
      }
    })()
    return () => {
      cancelled = true
      unlisten?.()
    }
  }, [])

  useFrame((_, delta) => {
    const store = useAvatarStore.getState()
    const map = baseGravityRef.current
    if (!map || map.size === 0) return

    const imp = impulseRef.current
    // Decay the impulse exponentially — each frame cut magnitude by ~85%/s.
    imp.multiplyScalar(Math.max(0, 1 - delta * 6))

    const active =
      store.windowSpringEnabled && imp.lengthSq() > 1e-4
        ? { strength: imp.length(), dir: imp.clone().normalize() }
        : null

    for (const [joint, base] of map) {
      if (active) {
        joint.settings.gravityDir = base.dir
          .clone()
          .addScaledVector(active.dir, 0.9)
          .normalize()
        joint.settings.gravityPower = base.power + active.strength * 1.8
      } else {
        joint.settings.gravityDir = base.dir.clone()
        joint.settings.gravityPower = base.power
      }
    }
    // vrm.update(delta) inside VRMAvatar will advance the physics; do not
    // double-step by calling mgr.update here.
  })
}
