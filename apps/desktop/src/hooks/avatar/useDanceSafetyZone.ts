import { useEffect, useRef } from "react"
import type { VRM } from "@pixiv/three-vrm"
import { getCurrentWindow, PhysicalPosition } from "@tauri-apps/api/window"
import { Vector3 } from "three"
import { useFrame, useThree } from "@react-three/fiber"

import { useAvatarStore } from "@/stores/avatarStore"

// Mate AvatarDanceSafetyZone 对位：桌宠窗口模式下，每帧投影 hips 到屏幕，若
// 越界则 setPosition 把窗口拉回。首版保守：只在 currentDance 非空时生效，
// 避免 idle 时频繁移位。
//
// 为避免用户手动拖拽后坐标不同步，这里订阅 Tauri `onMoved` 事件实时更新
// lastPosRef；仅在必要时兜底调用一次 outerPosition()。
export function useDanceSafetyZone(vrm: VRM | null) {
  const { camera, size } = useThree()
  const lastPosRef = useRef<{ x: number; y: number } | null>(null)
  const cooldownRef = useRef(0)

  useEffect(() => {
    if (typeof window === "undefined") return
    let cancelled = false
    let unlisten: (() => void) | null = null
    const win = getCurrentWindow()
    ;(async () => {
      try {
        const pos = await win.outerPosition()
        lastPosRef.current = { x: pos.x, y: pos.y }
        unlisten = await win.onMoved(({ payload }) => {
          lastPosRef.current = { x: payload.x, y: payload.y }
        })
        if (cancelled) unlisten?.()
      } catch {
        /* not in Tauri */
      }
    })()
    return () => {
      cancelled = true
      unlisten?.()
    }
  }, [])

  useFrame((_, delta) => {
    const store = useAvatarStore.getState()
    if (store.windowRole !== "pet") return
    if (!store.danceSafetyZone) return
    if (!store.currentDanceId) return
    if (!vrm) return

    // 简单节流：每次 setPosition 后 120ms 内不再触发，避免与 OS 事件竞争。
    cooldownRef.current = Math.max(0, cooldownRef.current - delta * 1000)
    if (cooldownRef.current > 0) return

    const hips = vrm.humanoid?.getNormalizedBoneNode("hips")
    if (!hips) return

    const world = new Vector3()
    hips.getWorldPosition(world)
    const ndc = world.project(camera)
    const margin = 0.35
    const overX = Math.abs(ndc.x) - (1 - margin)
    const overY = Math.abs(ndc.y) - (1 - margin)
    if (overX <= 0 && overY <= 0) return

    const dxPx = overX > 0 ? Math.sign(ndc.x) * overX * size.width * 0.5 : 0
    const dyPx = overY > 0 ? -Math.sign(ndc.y) * overY * size.height * 0.5 : 0

    const last = lastPosRef.current
    if (!last) return
    const next = { x: last.x + dxPx, y: last.y + dyPx }
    lastPosRef.current = next
    cooldownRef.current = 120
    void getCurrentWindow()
      .setPosition(new PhysicalPosition(Math.round(next.x), Math.round(next.y)))
      .catch(() => {
        /* ignore */
      })
  })
}
